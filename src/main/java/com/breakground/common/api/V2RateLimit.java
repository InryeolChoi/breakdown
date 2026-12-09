package com.breakground.common.api;

import com.breakground.common.ratelimit.RateLimitProperties;
import com.breakground.common.ratelimit.RateLimiter;
import org.springframework.stereotype.Component;

import java.time.Duration;

/** 기존 단일 서버 토큰 버킷을 V2 오류 형식(429 RATE_LIMITED + Retry-After)으로 감싼다. */
@Component
public class V2RateLimit {
    private final RateLimiter limiter;

    public V2RateLimit(RateLimiter limiter) {
        this.limiter = limiter;
    }

    public void acquire(String scope, String key, RateLimitProperties.Rule rule) {
        if (!limiter.tryAcquire(scope, key, rule)) {
            // 토큰 하나가 다시 차는 시간.
            throw ApiException.rateLimited(Duration.ofMillis(Math.max(1000, rule.window().toMillis() / rule.capacity())));
        }
    }
}
