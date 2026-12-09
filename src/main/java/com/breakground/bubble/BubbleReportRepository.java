package com.breakground.bubble;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.UUID;

public interface BubbleReportRepository extends JpaRepository<BubbleReport, Long> {
    boolean existsByBubbleIdAndReporterMemberId(UUID bubbleId, Long reporterMemberId);

    boolean existsByBubbleIdAndReporterGuestHash(UUID bubbleId, String reporterGuestHash);

    long countByBubbleId(UUID bubbleId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from BubbleReport r where r.evidenceExpiresAt <= :now")
    int deleteExpiredEvidence(@Param("now") Instant now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from BubbleReport r where r.reporterMemberId = :memberId")
    int deleteFiledBy(@Param("memberId") Long memberId);
}
