package com.breakground.common.api;

import com.breakground.common.ratelimit.RateLimitProperties;
import com.breakground.common.ratelimit.RateLimiter;
import com.breakground.support.MutableClock;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.*;

class V2RateLimitTest {
    @Test
    void exceedingARuleIsA429WithRetryAfterForOneToken() {
        MutableClock clock = new MutableClock(LocalDateTime.of(2026, 12, 6, 12, 0));
        V2RateLimit limit = new V2RateLimit(new RateLimiter(clock));
        RateLimitProperties.Rule rule = new RateLimitProperties.Rule(2, Duration.ofMinutes(1));
        limit.acquire("roll-ip", "203.0.113.9", rule);
        limit.acquire("roll-ip", "203.0.113.9", rule);
        ApiException limited = assertThrows(ApiException.class, () -> limit.acquire("roll-ip", "203.0.113.9", rule));
        assertEquals(ErrorCode.RATE_LIMITED, limited.code());
        assertEquals(Duration.ofSeconds(30), limited.retryAfter());
        assertDoesNotThrow(() -> limit.acquire("roll-ip", "198.51.100.1", rule), "다른 IP는 별도 버킷");
        clock.set(LocalDateTime.of(2026, 12, 6, 12, 0, 30));
        assertDoesNotThrow(() -> limit.acquire("roll-ip", "203.0.113.9", rule));
    }
}
