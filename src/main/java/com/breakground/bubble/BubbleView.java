package com.breakground.bubble;

import java.time.Instant;
import java.util.UUID;

/** 공개 응답. 작성자 ID·닉네임은 넣지 않고 본인 글 여부만 알려 준다. */
public record BubbleView(UUID id, String content, Instant createdAt, Instant expiresAt, boolean mine) {
    public static BubbleView of(Bubble bubble, Long viewerMemberId) {
        return new BubbleView(bubble.getId(), bubble.getContent(), bubble.getCreatedAt(), bubble.getExpiresAt(),
                viewerMemberId != null && viewerMemberId.equals(bubble.getMemberId()));
    }
}
