package com.breakground.auth;

import com.breakground.member.Member;
import com.breakground.travel.TravelOwner;

import java.time.Instant;

/**
 * 요청을 보낸 사람. 로그인 회원(없을 수 있음)과 이 브라우저의 게스트 쿠키 해시(없을 수 있음)를 함께 가진다.
 * 권한 판단은 항상 서버가 확인한 이 값으로 하며 요청 본문의 값을 믿지 않는다.
 */
public record Viewer(Member member, Instant authenticatedAt, String guestHash) {
    public boolean isMember() {
        return member != null;
    }

    public Long memberId() {
        return member == null ? null : member.getId();
    }

    /** 새 여행·신고의 주체. 회원이 우선이다. 게스트는 쿠키가 확인된 뒤에만 부를 수 있다. */
    public TravelOwner actingOwner() {
        if (member != null) {
            return TravelOwner.member(member.getId());
        }
        if (guestHash == null) {
            throw new IllegalStateException("게스트 쿠키를 먼저 확인해야 합니다.");
        }
        return TravelOwner.guest(guestHash);
    }

    /** Browser continuity hint only. It never grants travel ownership. */
    public String rollSubject() {
        return isMember() ? "member:" + memberId() : "guest:" + GuestIdentity.hash("roll-subject:" + guestHash);
    }

    public Viewer withGuestHash(String hash) {
        return new Viewer(member, authenticatedAt, hash);
    }
}
