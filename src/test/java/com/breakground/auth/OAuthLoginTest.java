package com.breakground.auth;

import com.breakground.member.AuthProvider;
import com.breakground.member.MemberRepository;
import com.breakground.member.MemberService;
import com.nimbusds.jose.crypto.ECDSAVerifier;
import com.nimbusds.jwt.SignedJWT;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.util.UriComponents;
import org.springframework.web.util.UriComponentsBuilder;

import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static com.breakground.support.Json.read;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

@SpringBootTest
@AutoConfigureMockMvc
class OAuthLoginTest {
    private static final KeyPair APPLE_KEY = ecKey();

    @DynamicPropertySource
    static void providers(DynamicPropertyRegistry registry) {
        registry.add("breakdoze.auth.google.client-id", () -> "google-client");
        registry.add("breakdoze.auth.google.client-secret", () -> "google-secret");
        registry.add("breakdoze.auth.apple.client-id", () -> "com.breakdoze.web");
        registry.add("breakdoze.auth.apple.team-id", () -> "TEAM123456");
        registry.add("breakdoze.auth.apple.key-id", () -> "KEY1234567");
        registry.add("breakdoze.auth.apple.private-key", () -> "-----BEGIN PRIVATE KEY-----\\n"
                + Base64.getEncoder().encodeToString(APPLE_KEY.getPrivate().getEncoded()).replaceAll("(.{64})", "$1\\\\n")
                + "\\n-----END PRIVATE KEY-----");
    }

    @Autowired MockMvc mvc;
    @Autowired OAuthClientRegistrations registrations;
    @Autowired MemberService members;
    @Autowired MemberRepository memberRepository;
    @Autowired Clock clock;
    @Autowired JdbcTemplate jdbc;

    @AfterEach
    void removeTestMembers() {
        jdbc.update("delete from member where provider_subject like 'test-%'");
    }

    @Test
    void meListsConfiguredProviders() throws Exception {
        List<String> providers = read(mvc.perform(get("/auth/me")).andReturn(), "$.loginProviders");
        assertEquals(List.of("google", "apple"), providers);
    }

    @Test
    void googleLoginRequestsOnlyOpenidWithPkceAndThePublicRedirectUri() throws Exception {
        MvcResult result = mvc.perform(get("/oauth2/authorization/google")).andReturn();
        assertEquals(302, result.getResponse().getStatus());
        UriComponents location = UriComponentsBuilder.fromUriString(result.getResponse().getRedirectedUrl()).build();
        assertEquals("accounts.google.com", location.getHost());
        var query = location.getQueryParams();
        assertEquals("openid", query.getFirst("scope"));
        assertEquals("http://127.0.0.1:13000/api/login/oauth2/code/google",
                java.net.URLDecoder.decode(query.getFirst("redirect_uri"), java.nio.charset.StandardCharsets.UTF_8));
        assertNotNull(query.getFirst("state"));
        assertNotNull(query.getFirst("nonce"));
        assertNotNull(query.getFirst("code_challenge"));
        assertNotNull(result.getRequest().getSession(false), "state를 검증하려면 인가 요청을 세션에 둔다");
    }

    @Test
    void appleLoginUsesFormPostAndNoPkce() throws Exception {
        MvcResult result = mvc.perform(get("/oauth2/authorization/apple")).andReturn();
        UriComponents location = UriComponentsBuilder.fromUriString(result.getResponse().getRedirectedUrl()).build();
        assertEquals("appleid.apple.com", location.getHost());
        assertEquals("form_post", location.getQueryParams().getFirst("response_mode"));
        assertEquals("openid", location.getQueryParams().getFirst("scope"));
        assertNull(location.getQueryParams().getFirst("code_challenge"));
    }

    @Test
    void appleClientSecretIsAnEs256JwtSignedWithTheP8Key() throws Exception {
        String secret = registrations.findByRegistrationId("apple").getClientSecret();
        SignedJWT jwt = SignedJWT.parse(secret);
        assertTrue(jwt.verify(new ECDSAVerifier((ECPublicKey) APPLE_KEY.getPublic())));
        assertEquals("ES256", jwt.getHeader().getAlgorithm().getName());
        assertEquals("KEY1234567", jwt.getHeader().getKeyID());
        assertEquals("TEAM123456", jwt.getJWTClaimsSet().getIssuer());
        assertEquals("com.breakdoze.web", jwt.getJWTClaimsSet().getSubject());
        assertEquals(List.of("https://appleid.apple.com"), jwt.getJWTClaimsSet().getAudience());
        Duration lifetime = Duration.between(jwt.getJWTClaimsSet().getIssueTime().toInstant(),
                jwt.getJWTClaimsSet().getExpirationTime().toInstant());
        assertTrue(lifetime.compareTo(Duration.ofDays(180)) < 0, "Apple 허용 최대 6개월 미만");
    }

    @Test
    void unknownProviderDoesNotRedirectAnywhere() throws Exception {
        MvcResult result = mvc.perform(get("/oauth2/authorization/facebook")).andReturn();
        assertNull(result.getResponse().getRedirectedUrl());
        assertNotEquals(302, result.getResponse().getStatus());
    }

    @Test
    void successfulProviderLoginProvisionsOneMemberAndStoresOnlyOurAuthentication() throws Exception {
        String subject = "test-001234.sub-" + System.nanoTime();
        OAuthLoginHandlers handlers = new OAuthLoginHandlers(members, new HttpSessionSecurityContextRepository(),
                clock, "http://127.0.0.1:13000");

        MockHttpServletResponse first = login(handlers, "google", subject);
        assertEquals("http://127.0.0.1:13000/?login=success&newMember=true", first.getRedirectedUrl());
        var member = memberRepository.findByProviderAndProviderSubject(AuthProvider.GOOGLE, subject).orElseThrow();

        MockHttpServletRequest request = new MockHttpServletRequest();
        MockHttpServletResponse second = new MockHttpServletResponse();
        handlers.onAuthenticationSuccess(request, second, token("google", subject));
        assertEquals("http://127.0.0.1:13000/?login=success", second.getRedirectedUrl());
        Object stored = request.getSession().getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        var authentication = ((org.springframework.security.core.context.SecurityContext) stored).getAuthentication();
        assertInstanceOf(MemberAuthentication.class, authentication, "세션에 제공자 토큰을 남기지 않는다");
        assertEquals(member.getId(), ((MemberAuthentication) authentication).memberId());

        // 같은 sub라도 제공자가 다르면 다른 회원이다.
        login(handlers, "apple", subject);
        assertTrue(memberRepository.findByProviderAndProviderSubject(AuthProvider.APPLE, subject).isPresent());
    }

    @Test
    void failedProviderLoginReturnsToTheAirport() throws Exception {
        OAuthLoginHandlers handlers = new OAuthLoginHandlers(members, new HttpSessionSecurityContextRepository(),
                clock, "http://127.0.0.1:13000");
        MockHttpServletResponse response = new MockHttpServletResponse();
        handlers.onAuthenticationFailure(new MockHttpServletRequest(), response,
                new org.springframework.security.oauth2.core.OAuth2AuthenticationException("access_denied"));
        assertEquals("http://127.0.0.1:13000/?login=failed", response.getRedirectedUrl());
    }

    private MockHttpServletResponse login(OAuthLoginHandlers handlers, String provider, String subject) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        handlers.onAuthenticationSuccess(new MockHttpServletRequest(), response, token(provider, subject));
        return response;
    }

    private static OAuth2AuthenticationToken token(String provider, String subject) {
        Instant now = Instant.now();
        OidcIdToken idToken = new OidcIdToken("token", now, now.plusSeconds(60), Map.of("sub", subject, "iss", "issuer"));
        DefaultOidcUser user = new DefaultOidcUser(AuthorityUtils.createAuthorityList("OIDC_USER"), idToken);
        return new OAuth2AuthenticationToken(user, user.getAuthorities(), provider);
    }

    private static KeyPair ecKey() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
            generator.initialize(new ECGenParameterSpec("secp256r1"));
            return generator.generateKeyPair();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
