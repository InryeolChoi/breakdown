package com.breakground.config;

import com.breakground.auth.AuthProperties;
import org.springframework.boot.web.servlet.ServletContextInitializer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Caddy 뒤의 Tomcat은 HTTP로 요청을 받으므로 세션 쿠키의 Secure를 원 요청으로 판단하지 못한다.
 * 공개 주소가 HTTPS이면 로그인 세션 쿠키를 항상 Secure로 둔다. 로컬 HTTP 개발에서는 그대로 둔다.
 */
@Configuration
public class SessionCookieConfiguration {
    @Bean
    public ServletContextInitializer secureSessionCookie(AuthProperties properties) {
        return servletContext -> {
            if (properties.publicUrl().startsWith("https://")) {
                servletContext.getSessionCookieConfig().setSecure(true);
            }
        };
    }
}
