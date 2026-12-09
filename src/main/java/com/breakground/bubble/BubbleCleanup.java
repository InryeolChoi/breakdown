package com.breakground.bubble;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;

/** 노출이 끝난 비눗방울과 보존 기한이 지난 신고 증거를 지운다. 신고 증거는 원본과 독립적으로 남는다. */
@Component
public class BubbleCleanup {
    private final BubbleRepository bubbles;
    private final BubbleReportRepository reports;
    private final Clock clock;

    public BubbleCleanup(BubbleRepository bubbles, BubbleReportRepository reports, Clock clock) {
        this.bubbles = bubbles;
        this.reports = reports;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${breakdoze.bubble.cleanup-interval-ms:600000}",
            initialDelayString = "${breakdoze.bubble.cleanup-interval-ms:600000}")
    @Transactional
    public void run() {
        Instant now = clock.instant();
        bubbles.deleteExpired(now);
        reports.deleteExpiredEvidence(now);
    }
}
