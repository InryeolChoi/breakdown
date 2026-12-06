package com.breakground.auth;

import com.breakground.common.api.ApiException;
import com.breakground.common.api.ErrorCode;
import com.breakground.config.SecurityConfiguration;
import com.breakground.member.AuthProvider;
import com.breakground.member.Member;
import com.breakground.member.MemberService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;

@RestController
@RequestMapping("/auth")
public class AuthController {
    private final ViewerResolver viewers;
    private final GuestIdentity guests;
    private final MemberService members;
    private final OAuthClientRegistrations registrations;
    private final SecurityContextRepository contexts;
    private final AuthProperties properties;
    private final CookieCsrfTokenRepository csrfTokens;
    private final Clock clock;

    public AuthController(ViewerResolver viewers, GuestIdentity guests, MemberService members,
                          OAuthClientRegistrations registrations, SecurityContextRepository contexts,
                          AuthProperties properties, CookieCsrfTokenRepository csrfTokens, Clock clock) {
        this.viewers = viewers;
        this.guests = guests;
        this.members = members;
        this.registrations = registrations;
        this.contexts = contexts;
        this.properties = properties;
        this.csrfTokens = csrfTokens;
        this.clock = clock;
    }

    public record MemberView(String id, String nickname, AuthProvider provider) {
        static MemberView of(Member member) {
            return new MemberView(member.getId().toString(), member.getNickname(), member.getProvider());
        }
    }

    public record MeResponse(boolean authenticated, MemberView member, List<String> loginProviders, String rollSubject) {}

    public record MemberResponse(MemberView member) {}

    public record NicknameRequest(String nickname) {}

    public record DevLoginRequest(String subject, String nickname) {}

    public record DevLoginResponse(MemberView member, boolean newMember) {}

    /** 앱 시작 시 호출한다. 게스트 쿠키와 CSRF 쿠키(XSRF-TOKEN)를 발급·갱신한다. */
    @GetMapping("/me")
    public MeResponse me(HttpServletRequest request, HttpServletResponse response, CsrfToken csrf) {
        csrf.getToken(); // 지연 생성되는 토큰을 읽어 이 응답에 쿠키가 실리게 한다.
        String guestHash = guests.ensure(request, response);
        Viewer viewer = viewers.resolve(request).withGuestHash(guestHash);
        return new MeResponse(viewer.isMember(), viewer.isMember() ? MemberView.of(viewer.member()) : null,
                registrations.configuredProviders(), viewer.rollSubject());
    }

    @PatchMapping("/me")
    public MemberResponse changeNickname(@RequestBody NicknameRequest body, HttpServletRequest request) {
        Viewer viewer = requireMember(request);
        String nickname = body == null ? null : body.nickname();
        return new MemberResponse(MemberView.of(members.changeNickname(viewer.memberId(), nickname)));
    }

    @DeleteMapping("/me")
    public ResponseEntity<Void> withdraw(
            @RequestHeader(value = "X-Withdrawal-Member-Id", required = false) String targetMemberId,
            HttpServletRequest request, HttpServletResponse response) {
        Viewer viewer = requireMember(request);
        if (targetMemberId == null || targetMemberId.isBlank()) {
            throw new ApiException(ErrorCode.INVALID_REQUEST);
        }
        if (!viewer.memberId().toString().equals(targetMemberId)) {
            throw new ApiException(ErrorCode.WITHDRAWAL_ACCOUNT_CHANGED);
        }
        Instant now = clock.instant();
        if (viewer.authenticatedAt() == null
                || viewer.authenticatedAt().plus(properties.reauthenticationWindow()).isBefore(now)) {
            throw new ApiException(ErrorCode.REAUTHENTICATION_REQUIRED);
        }
        members.withdraw(viewer.memberId());
        csrfTokens.saveToken(null, request, response);
        SecurityContextHolder.clearContext();
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        ResponseCookie expired = ResponseCookie.from(SecurityConfiguration.SESSION_COOKIE, "").path("/")
                .httpOnly(true).secure(request.isSecure()).sameSite("Lax").maxAge(0).build();
        response.addHeader(HttpHeaders.SET_COOKIE, expired.toString());
        return ResponseEntity.noContent().build();
    }

    /** 로컬 개발·테스트 전용. 설정으로 켜지 않으면 존재하지 않는 경로처럼 응답한다. */
    @PostMapping("/dev-login")
    public DevLoginResponse devLogin(@RequestBody DevLoginRequest body, HttpServletRequest request,
                                     HttpServletResponse response) {
        if (!properties.devLoginEnabled()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        if (body == null || body.subject() == null || body.subject().isBlank() || body.subject().length() > 100) {
            throw new ApiException(ErrorCode.INVALID_REQUEST);
        }
        MemberService.LoginResult login = members.login(AuthProvider.DEV, body.subject().strip());
        Member member = body.nickname() == null ? login.member()
                : members.changeNickname(login.member().getId(), body.nickname());
        if (request.getSession(false) != null) {
            request.changeSessionId();
        }
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(new MemberAuthentication(member.getId(), clock.instant().truncatedTo(ChronoUnit.MICROS)));
        SecurityContextHolder.setContext(context);
        contexts.saveContext(context, request, response);
        return new DevLoginResponse(MemberView.of(member), login.newMember());
    }

    private Viewer requireMember(HttpServletRequest request) {
        Viewer viewer = viewers.resolve(request);
        if (!viewer.isMember()) {
            throw new ApiException(ErrorCode.AUTHENTICATION_REQUIRED);
        }
        return viewer;
    }
}
