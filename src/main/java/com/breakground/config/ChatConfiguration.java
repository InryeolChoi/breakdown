package com.breakground.config;

import com.breakground.chat.ChatProperties;
import com.breakground.common.ratelimit.RateLimitProperties;
import com.breakground.bubble.BubbleProperties;
import com.breakground.report.ReportProperties;
import com.breakground.travel.TravelProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import java.time.Clock;
import java.time.ZoneId;

@Configuration
@EnableScheduling
@EnableConfigurationProperties({ChatProperties.class, ReportProperties.class, RateLimitProperties.class,
        TravelProperties.class, BubbleProperties.class})
public class ChatConfiguration {
    @Bean
    public Clock applicationClock() {
        return Clock.system(ZoneId.of("Asia/Seoul"));
    }
}
