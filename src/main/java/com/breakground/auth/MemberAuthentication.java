package com.breakground.auth;

import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;

import java.io.Serial;
import java.time.Instant;

/**
 * 로그인 세션에 저장하는 인증 정보. 소셜 제공자의 토큰은 보관하지 않고 회원 ID와 로그인 시각만 둔다.
 * 요청마다 회원 행을 다시 읽으므로 탈퇴한 회원의 남은 세션은 비회원으로 처리된다.
 */
public class MemberAuthentication extends AbstractAuthenticationToken {
    @Serial
    private static final long serialVersionUID = 1L;
    private final long memberId;
    private final Instant authenticatedAt;

    public MemberAuthentication(long memberId, Instant authenticatedAt) {
        super(AuthorityUtils.createAuthorityList("ROLE_MEMBER"));
        this.memberId = memberId;
        this.authenticatedAt = authenticatedAt;
        setAuthenticated(true);
    }

    public long memberId() {
        return memberId;
    }

    public Instant authenticatedAt() {
        return authenticatedAt;
    }

    @Override
    public Object getCredentials() {
        return "";
    }

    @Override
    public Object getPrincipal() {
        return memberId;
    }
}
