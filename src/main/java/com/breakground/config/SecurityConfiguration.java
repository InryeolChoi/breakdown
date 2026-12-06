package com.breakground.config;

import com.breakground.auth.AppleFormPostBridge;
import com.breakground.auth.AuthProperties;
import com.breakground.auth.JsonSecurityErrors;
import com.breakground.auth.OAuthClientRegistrations;
import com.breakground.auth.OAuthLoginHandlers;
import com.breakground.member.MemberService;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.oauth2.client.web.DefaultOAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizedClientRepository;
import org.springframework.security.oauth2.core.endpoint.OAuth2ParameterNames;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.logout.HttpStatusReturningLogoutSuccessHandler;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.savedrequest.NullRequestCache;

import java.time.Clock;

/**
 * 두 개의 필터 체인으로 V1과 V2를 분리한다.
 * <ul>
 *   <li>V2(인증·여행지·여행·비눗방울·OAuth): CSRF, 로그인 세션, 소셜 로그인을 적용한다. 인가는 URL이 아니라
 *       서비스가 현재 사용자와 여행지 정책으로 판단하고 계약된 오류 코드를 낸다.</li>
 *   <li>그 밖의 V1 경로(익명 채팅·신고·WebSocket): 보안 의존성 추가 전과 같게 모든 요청을 그대로 통과시킨다.</li>
 * </ul>
 * 경로는 Caddy와 개발 프록시가 /api를 제거한 뒤의 Spring 기준이다.
 */
@Configuration
@EnableConfigurationProperties(AuthProperties.class)
public class SecurityConfiguration {
    public static final String SESSION_COOKIE = "BREAKDOZE_SESSION";
    private static final String[] V2_PATHS = {
            "/auth/**", "/destinations", "/destinations/**", "/travel/**", "/bubbles/**",
            "/oauth2/**", "/login/oauth2/**"
    };

    @Bean
    public SecurityContextRepository securityContextRepository() {
        return new HttpSessionSecurityContextRepository();
    }

    @Bean
    public CookieCsrfTokenRepository csrfTokenRepository() {
        CookieCsrfTokenRepository repository = CookieCsrfTokenRepository.withHttpOnlyFalse();
        repository.setCookieCustomizer(cookie -> cookie.sameSite("Lax").path("/"));
        return repository;
    }

    @Bean
    @Order(1)
    public SecurityFilterChain v2Security(HttpSecurity http, AuthProperties properties,
                                          OAuthClientRegistrations registrations, MemberService members,
                                          SecurityContextRepository contexts, CookieCsrfTokenRepository csrfTokens,
                                          Clock clock) throws Exception {
        OAuthLoginHandlers loginHandlers = new OAuthLoginHandlers(members, contexts, clock, properties.publicUrl());
        DefaultOAuth2AuthorizationRequestResolver authorizationRequests =
                new DefaultOAuth2AuthorizationRequestResolver(registrations, "/oauth2/authorization");
        authorizationRequests.setAuthorizationRequestCustomizer(builder -> builder.attributes(attributes -> {
            if (OAuthClientRegistrations.APPLE.equals(attributes.get(OAuth2ParameterNames.REGISTRATION_ID))) {
                builder.additionalParameters(parameters -> parameters.put("response_mode", "form_post"));
            }
        }));
        http.securityMatcher(V2_PATHS)
                .authorizeHttpRequests(authorize -> authorize.anyRequest().permitAll())
                .csrf(csrf -> csrf.spa().csrfTokenRepository(csrfTokens))
                .securityContext(context -> context.securityContextRepository(contexts))
                .requestCache(cache -> cache.requestCache(new NullRequestCache()))
                .formLogin(form -> form.disable())
                .httpBasic(basic -> basic.disable())
                .oauth2Login(oauth -> oauth
                        .clientRegistrationRepository(registrations)
                        .authorizedClientRepository(noTokenStorage())
                        .authorizationEndpoint(endpoint -> endpoint.authorizationRequestResolver(authorizationRequests))
                        .successHandler(loginHandlers)
                        .failureHandler(loginHandlers))
                .addFilterBefore(new AppleFormPostBridge(properties), CsrfFilter.class)
                .logout(logout -> logout
                        .logoutUrl("/auth/logout")
                        .logoutSuccessHandler(new HttpStatusReturningLogoutSuccessHandler(HttpStatus.NO_CONTENT))
                        .deleteCookies(SESSION_COOKIE))
                .exceptionHandling(errors -> errors
                        .accessDeniedHandler(JsonSecurityErrors.accessDenied())
                        .authenticationEntryPoint(JsonSecurityErrors.authenticationRequired()));
        return http.build();
    }

    @Bean
    @Order(2)
    public SecurityFilterChain v1PassThrough(HttpSecurity http) throws Exception {
        http.authorizeHttpRequests(authorize -> authorize.anyRequest().permitAll())
                .csrf(csrf -> csrf.disable())
                .headers(headers -> headers.disable())
                .requestCache(cache -> cache.disable())
                .securityContext(context -> context.disable())
                .sessionManagement(session -> session.disable())
                .anonymous(anonymous -> anonymous.disable())
                .logout(logout -> logout.disable())
                .formLogin(form -> form.disable())
                .httpBasic(basic -> basic.disable());
        return http.build();
    }

    /** 로그인 뒤 제공자 API를 부르지 않으므로 액세스 토큰을 어디에도 저장하지 않는다(기본 메모리 저장소의 누적도 막는다). */
    private static OAuth2AuthorizedClientRepository noTokenStorage() {
        return new OAuth2AuthorizedClientRepository() {
            @Override
            public <T extends org.springframework.security.oauth2.client.OAuth2AuthorizedClient> T loadAuthorizedClient(
                    String registrationId, org.springframework.security.core.Authentication principal,
                    jakarta.servlet.http.HttpServletRequest request) {
                return null;
            }

            @Override
            public void saveAuthorizedClient(org.springframework.security.oauth2.client.OAuth2AuthorizedClient client,
                                             org.springframework.security.core.Authentication principal,
                                             jakarta.servlet.http.HttpServletRequest request,
                                             jakarta.servlet.http.HttpServletResponse response) {
            }

            @Override
            public void removeAuthorizedClient(String registrationId,
                                               org.springframework.security.core.Authentication principal,
                                               jakarta.servlet.http.HttpServletRequest request,
                                               jakarta.servlet.http.HttpServletResponse response) {
            }
        };
    }
}
