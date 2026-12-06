package com.breakground.bubble;

import com.breakground.auth.Viewer;
import com.breakground.common.api.ApiException;
import com.breakground.common.api.ErrorCode;
import com.breakground.common.api.TextRules;
import com.breakground.common.api.V2RateLimit;
import com.breakground.destination.Destination;
import com.breakground.destination.DestinationService;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

@Service
public class BubbleService {
    public static final int MAX_CONTENT_LENGTH = 100;
    public static final int MAX_REASON_LENGTH = 500;
    static final int DEFAULT_PAGE = 20;
    static final int MAX_PAGE = 50;
    private final BubbleRepository bubbles;
    private final BubbleReportRepository reports;
    private final DestinationService destinations;
    private final BubbleProperties properties;
    private final V2RateLimit rateLimit;
    private final Clock clock;

    public BubbleService(BubbleRepository bubbles, BubbleReportRepository reports, DestinationService destinations,
                         BubbleProperties properties, V2RateLimit rateLimit, Clock clock) {
        this.bubbles = bubbles;
        this.reports = reports;
        this.destinations = destinations;
        this.properties = properties;
        this.rateLimit = rateLimit;
        this.clock = clock;
    }

    /** 노출 중인 비눗방울을 최신순으로. 여행지를 이용할 수 있는 사람만 볼 수 있다. */
    @Transactional(readOnly = true)
    public List<BubbleView> list(String slug, Viewer viewer, Integer limit) {
        Destination destination = destinations.requireAccessible(slug, viewer.isMember());
        int size = limit == null ? DEFAULT_PAGE : Math.clamp(limit, 1, MAX_PAGE);
        return bubbles.findVisible(destination.getId(), now(), Limit.of(size)).stream()
                .map(bubble -> BubbleView.of(bubble, viewer.memberId())).toList();
    }

    @Transactional
    public BubbleView post(String slug, Viewer viewer, String rawContent) {
        if (!viewer.isMember()) {
            throw new ApiException(ErrorCode.AUTHENTICATION_REQUIRED);
        }
        Destination destination = destinations.requireAccessible(slug, true);
        String content = TextRules.clean(rawContent, MAX_CONTENT_LENGTH, false);
        if (content == null) {
            throw new ApiException(ErrorCode.INVALID_BUBBLE_CONTENT);
        }
        rateLimit.acquire("v2-bubble", viewer.memberId().toString(), properties.postLimit());
        Instant now = now();
        Bubble bubble = bubbles.save(new Bubble(destination, viewer.memberId(), content, now,
                now.plus(properties.visibleDuration())));
        return BubbleView.of(bubble, viewer.memberId());
    }

    /**
     * 노출 중인 원본을 잠그고 증거를 복사한다. 같은 신고자의 중복은 409, 서로 다른 신고가 기준에 닿으면 숨긴다.
     * 원본 행 잠금으로 같은 비눗방울에 대한 신고 접수와 숨김이 순서대로 처리된다.
     */
    @Transactional
    public BubbleReport report(String rawId, Viewer viewer, String clientIp, String rawReason) {
        UUID id = parse(rawId);
        String reason = TextRules.clean(rawReason, MAX_REASON_LENGTH, true);
        if (reason == null) {
            throw new ApiException(ErrorCode.INVALID_REPORT_REASON);
        }
        Long reporterMember = viewer.memberId();
        String reporterGuest = reporterMember == null ? viewer.guestHash() : null;
        rateLimit.acquire("v2-bubble-report", reporterMember != null ? "m" + reporterMember : "g" + reporterGuest,
                properties.reportLimit());
        if (reporterMember == null) {
            // 쿠키를 지우고 다시 받는 반복 신고를 IP 기준으로 한 번 더 제한한다.
            rateLimit.acquire("v2-bubble-report-ip", clientIp, properties.guestReportIpLimit());
        }
        Instant now = now();
        Bubble bubble = bubbles.findForUpdate(id).filter(b -> b.isVisibleAt(now) && b.getDestination().isActive())
                .orElseThrow(() -> new ApiException(ErrorCode.BUBBLE_NOT_FOUND));
        if (!bubble.getDestination().isAccessibleTo(viewer.isMember())) {
            throw new ApiException(ErrorCode.DESTINATION_FORBIDDEN);
        }
        if (reporterMember != null && reporterMember.equals(bubble.getMemberId())) {
            throw new ApiException(ErrorCode.CANNOT_REPORT_OWN_BUBBLE);
        }
        boolean duplicate = reporterMember != null
                ? reports.existsByBubbleIdAndReporterMemberId(id, reporterMember)
                : reports.existsByBubbleIdAndReporterGuestHash(id, reporterGuest);
        if (duplicate) {
            throw new ApiException(ErrorCode.ALREADY_REPORTED);
        }
        BubbleReport report;
        try {
            report = reports.saveAndFlush(new BubbleReport(bubble, reporterMember, reporterGuest, reason, now,
                    now.plus(properties.evidenceRetention())));
        } catch (DataIntegrityViolationException e) {
            throw new ApiException(ErrorCode.ALREADY_REPORTED);
        }
        if (reports.countByBubbleId(id) >= properties.hideAfterReports()) {
            bubble.hide();
        }
        return report;
    }

    private static UUID parse(String raw) {
        try {
            return UUID.fromString(raw);
        } catch (IllegalArgumentException e) {
            throw new ApiException(ErrorCode.BUBBLE_NOT_FOUND);
        }
    }

    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
