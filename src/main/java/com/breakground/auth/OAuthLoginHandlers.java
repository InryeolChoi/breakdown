package com.breakground.auth;

import com.breakground.member.AuthProvider;
import com.breakground.member.MemberService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.web.authentication.AuthenticationFailureHandler;
import org.springframework.security.web.authentication.AuthenticationSuccessHandler;
import org.springframework.security.web.context.SecurityContextRepository;

import java.io.IOException;
import java.time.Clock;
import java.time.temporal.ChronoUnit;

/**
 * 소셜 로그인이 끝나면 제공자 계정을 회원과 연결하고, 세션에는 제공자 토큰 대신 {@link MemberAuthentication}만 남긴다.
 * 세션 ID 교체와 CSRF 토큰 교체는 Spring Security가 성공 처리 전에 이미 수행한다.
 */
public class OAuthLoginHandlers implements AuthenticationSuccessHandler, AuthenticationFailureHandler {
    private static final Logger log = LoggerFactory.getLogger(OAuthLoginHandlers.class);
    private final MemberService members;
    private final SecurityContextRepository contexts;
    private final Clock clock;
    private final String publicUrl;

    public OAuthLoginHandlers(MemberService members, SecurityContextRepository contexts, Clock clock, String publicUrl) {
        this.members = members;
        this.contexts = contexts;
        this.clock = clock;
        this.publicUrl = publicUrl;
    }

    @Override
    public void onAuthenticationSuccess(HttpServletRequest request, HttpServletResponse response,
                                        Authentication authentication) throws IOException {
        if (!(authentication instanceof OAuth2AuthenticationToken token) || !(token.getPrincipal() instanceof OidcUser user)) {
            onAuthenticationFailure(request, response, null);
            return;
        }
        AuthProvider provider = switch (token.getAuthorizedClientRegistrationId()) {
            case OAuthClientRegistrations.GOOGLE -> AuthProvider.GOOGLE;
            case OAuthClientRegistrations.APPLE -> AuthProvider.APPLE;
            default -> throw new IllegalStateException("알 수 없는 로그인 제공자");
        };
        MemberService.LoginResult login = members.login(provider, user.getSubject());
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(new MemberAuthentication(login.member().getId(),
                clock.instant().truncatedTo(ChronoUnit.MICROS)));
        SecurityContextHolder.setContext(context);
        contexts.saveContext(context, request, response);
        response.sendRedirect(publicUrl + "/?login=success" + (login.newMember() ? "&newMember=true" : ""));
    }

    @Override
    public void onAuthenticationFailure(HttpServletRequest request, HttpServletResponse response,
                                        AuthenticationException exception) throws IOException {
        // 제공자 오류 코드만 남긴다. 토큰·code·state는 기록하지 않는다.
        log.info("Social login failed: {}", exception == null ? "unexpected principal" : exception.getClass().getSimpleName());
        response.sendRedirect(publicUrl + "/?login=failed");
    }
}
