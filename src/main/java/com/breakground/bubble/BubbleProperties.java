package com.breakground.bubble;

import com.breakground.common.ratelimit.RateLimitProperties;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

/**
 * @param visibleDuration 작성 후 공개 목록에 보이는 시간(잠정 24시간).
 * @param hideAfterReports 서로 다른 신고자가 이만큼 신고하면 숨긴다.
 * @param evidenceRetention 신고 증거 보존 기간.
 */
@ConfigurationProperties(prefix = "breakdoze.bubble")
public record BubbleProperties(Duration visibleDuration, int hideAfterReports, Duration evidenceRetention,
                               RateLimitProperties.Rule postLimit, RateLimitProperties.Rule reportLimit,
                               RateLimitProperties.Rule guestReportIpLimit) {
    public BubbleProperties {
        if (visibleDuration == null || evidenceRetention == null || hideAfterReports < 1
                || postLimit == null || reportLimit == null || guestReportIpLimit == null) {
            throw new IllegalArgumentException("비눗방울 설정을 모두 지정해야 합니다.");
        }
    }
}
