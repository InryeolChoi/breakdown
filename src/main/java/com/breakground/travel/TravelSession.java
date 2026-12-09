package com.breakground.travel;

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

/** 주사위 한 번으로 시작한 여행. 회원 ID 또는 게스트 쿠키 해시 중 하나가 소유한다. */
@Entity
@Table(name = "travel_session")
@Getter
public class TravelSession {
    @Id
    private UUID id;

    @Column(name = "member_id", updatable = false)
    private Long memberId;

    @Column(name = "guest_hash", length = 64, updatable = false)
    private String guestHash;

    @Column(name = "member_browser_hash", length = 64, updatable = false)
    private String memberBrowserHash;

    @ManyToOne(fetch = FetchType.EAGER, optional = false)
    @JoinColumn(name = "destination_id", nullable = false, updatable = false)
    private Destination destination;

    @Enumerated(EnumType.STRING)
    @Column(name = "outcome", length = 16, nullable = false, updatable = false)
    private TravelOutcome outcome;

    @Column(name = "dice_face", updatable = false)
    private Short diceFace;

    @Column(name = "idempotency_key", nullable = false, updatable = false)
    private UUID idempotencyKey;

    @Column(name = "started_at", nullable = false, updatable = false)
    private Instant startedAt;

    @Column(name = "ended_at")
    private Instant endedAt;

    @Enumerated(EnumType.STRING)
    @Column(name = "end_reason", length = 16)
    private EndReason endReason;

    protected TravelSession() {}

    public TravelSession(TravelOwner owner, Destination destination, UUID idempotencyKey, Instant startedAt, String browserHash) {
        this.id = UUID.randomUUID();
        this.memberId = owner.memberId();
        this.guestHash = owner.guestHash();
        this.memberBrowserHash = owner.memberId() == null ? null : browserHash;
        this.destination = destination;
        this.outcome = destination.isStayHome() ? TravelOutcome.STAY_HOME : TravelOutcome.TRAVEL;
        this.diceFace = destination.getDiceFace();
        this.idempotencyKey = idempotencyKey;
        this.startedAt = startedAt;
    }

    public boolean isEnded() {
        return endedAt != null;
    }

    /** 이미 끝난 세션은 처음 기록을 유지한다. */
    public void end(Instant now, EndReason reason) {
        if (endedAt == null) {
            endedAt = now.isBefore(startedAt) ? startedAt : now;
            endReason = reason;
        }
    }
}
