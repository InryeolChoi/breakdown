package com.breakground.bubble;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;

import java.time.Instant;
import java.util.UUID;

/** 비눗방울 신고. 원본이 사라져도 증거가 남도록 원문을 복사하고 Bubble FK를 두지 않는다. */
@Entity
@Table(name = "bubble_report")
@Getter
public class BubbleReport {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "bubble_id", nullable = false, updatable = false)
    private UUID bubbleId;

    @Column(name = "destination_id", nullable = false, updatable = false)
    private Short destinationId;

    @Column(name = "reporter_member_id", updatable = false)
    private Long reporterMemberId;

    @Column(name = "reporter_guest_hash", length = 64, updatable = false)
    private String reporterGuestHash;

    @Column(name = "reported_member_id")
    private Long reportedMemberId;

    @Column(name = "reason", length = 500, nullable = false, updatable = false)
    private String reason;

    @Column(name = "evidence_content", length = 100, nullable = false, updatable = false)
    private String evidenceContent;

    @Column(name = "bubble_created_at", nullable = false, updatable = false)
    private Instant bubbleCreatedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "evidence_expires_at", nullable = false, updatable = false)
    private Instant evidenceExpiresAt;

    protected BubbleReport() {}

    public BubbleReport(Bubble original, Long reporterMemberId, String reporterGuestHash, String reason,
                        Instant createdAt, Instant evidenceExpiresAt) {
        this.bubbleId = original.getId();
        this.destinationId = original.getDestination().getId();
        this.reporterMemberId = reporterMemberId;
        this.reporterGuestHash = reporterGuestHash;
        this.reportedMemberId = original.getMemberId();
        this.reason = reason;
        this.evidenceContent = original.getContent();
        this.bubbleCreatedAt = original.getCreatedAt();
        this.createdAt = createdAt;
        this.evidenceExpiresAt = evidenceExpiresAt;
    }
}
