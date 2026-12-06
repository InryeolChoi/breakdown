package com.breakground.bubble;

import com.breakground.destination.Destination;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import lombok.Getter;

import java.time.Instant;
import java.util.UUID;

/** 여행지에 남긴 짧은 메시지. 노출 기한은 작성 시 서버가 확정한다. */
@Entity
@Table(name = "bubble")
@Getter
public class Bubble {
    @Id
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "destination_id", nullable = false, updatable = false)
    private Destination destination;

    @Column(name = "member_id", nullable = false, updatable = false)
    private Long memberId;

    @Column(name = "content", length = 100, nullable = false, updatable = false)
    private String content;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", length = 16, nullable = false)
    private BubbleStatus status;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "expires_at", nullable = false, updatable = false)
    private Instant expiresAt;

    protected Bubble() {}

    public Bubble(Destination destination, long memberId, String content, Instant createdAt, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.destination = destination;
        this.memberId = memberId;
        this.content = content;
        this.status = BubbleStatus.VISIBLE;
        this.createdAt = createdAt;
        this.expiresAt = expiresAt;
    }

    public boolean isVisibleAt(Instant now) {
        return status == BubbleStatus.VISIBLE && now.isBefore(expiresAt);
    }

    public void hide() {
        status = BubbleStatus.HIDDEN;
    }
}
