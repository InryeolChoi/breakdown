package com.breakground.travel;

import com.breakground.common.ratelimit.RateLimitProperties;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

/**
 * @param cancellationOneIn 결항 확률의 분모. 7이면 1/7(잠정값).
 * @param sessionMaxDuration 종료되지 않은 여행이 만료되는 시간.
 * @param sessionRetention 여행 세션 행을 보관하는 기간(시작 시각 기준).
 * @param guestRollIpLimit 쿠키 없이 매번 새 게스트로 추첨하는 반복 요청을 IP로 제한한다.
 */
@ConfigurationProperties(prefix = "breakdoze.travel")
public record TravelProperties(int cancellationOneIn, Duration sessionMaxDuration, Duration sessionRetention,
                               RateLimitProperties.Rule rollLimit, RateLimitProperties.Rule guestRollIpLimit) {
    public TravelProperties {
        if (cancellationOneIn < 2) {
            throw new IllegalArgumentException("결항 확률 분모는 2 이상이어야 합니다.");
        }
        if (sessionMaxDuration == null || sessionRetention == null || rollLimit == null
                || guestRollIpLimit == null || sessionRetention.compareTo(sessionMaxDuration) <= 0) {
            throw new IllegalArgumentException("여행 세션 기간 설정을 확인해 주세요.");
        }
    }
}
