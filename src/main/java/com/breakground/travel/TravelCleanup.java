package com.breakground.travel;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

/** 탭 종료·연결 끊김으로 남은 여행을 만료 처리하고, 보관 기간이 지난 행을 지운다. */
@Component
public class TravelCleanup {
    private final TravelSessionRepository sessions;
    private final TravelProperties properties;
    private final Clock clock;

    public TravelCleanup(TravelSessionRepository sessions, TravelProperties properties, Clock clock) {
        this.sessions = sessions;
        this.properties = properties;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${breakdoze.travel.cleanup-interval-ms:600000}",
            initialDelayString = "${breakdoze.travel.cleanup-interval-ms:600000}")
    @Transactional
    public void run() {
        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        sessions.expireStartedBefore(now.minus(properties.sessionMaxDuration()), now);
        sessions.deleteStartedBefore(now.minus(properties.sessionRetention()));
    }
}
