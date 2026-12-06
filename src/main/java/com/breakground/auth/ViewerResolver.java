package com.breakground.auth;

import com.breakground.member.Member;
import com.breakground.member.MemberRepository;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

import java.time.Instant;

@Component
public class ViewerResolver {
    private final MemberRepository members;
    private final GuestIdentity guests;

    public ViewerResolver(MemberRepository members, GuestIdentity guests) {
        this.members = members;
        this.guests = guests;
    }

    public Viewer resolve(HttpServletRequest request) {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        Member member = null;
        Instant authenticatedAt = null;
        if (authentication instanceof MemberAuthentication login) {
            // 탈퇴한 회원의 다른 기기 세션은 회원으로 인정하지 않는다.
            member = members.findById(login.memberId()).orElse(null);
            authenticatedAt = member == null ? null : login.authenticatedAt();
        }
        return new Viewer(member, authenticatedAt, guests.readHash(request));
    }
}
