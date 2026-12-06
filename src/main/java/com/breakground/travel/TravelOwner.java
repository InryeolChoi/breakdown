package com.breakground.travel;

/** 여행 세션의 소유 주체. 회원 ID와 게스트 쿠키 해시 중 정확히 하나만 있다. */
public record TravelOwner(Long memberId, String guestHash) {
    public TravelOwner {
        if ((memberId == null) == (guestHash == null)) {
            throw new IllegalArgumentException("여행 주체는 회원 또는 게스트 중 하나여야 합니다.");
        }
    }

    public static TravelOwner member(long memberId) {
        return new TravelOwner(memberId, null);
    }

    public static TravelOwner guest(String guestHash) {
        return new TravelOwner(null, guestHash);
    }
}
