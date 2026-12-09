package com.breakground.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

/**
 * V2 인증 설정. 비밀값은 환경 변수로만 주입한다.
 *
 * @param publicUrl 브라우저가 보는 사이트 주소. OAuth 리다이렉트 URI와 로그인 후 복귀 주소를 만든다.
 * @param devLoginEnabled 개발 전용 로그인. HTTPS 공개 주소에서는 켤 수 없다.
 * @param reauthenticationWindow 탈퇴처럼 민감한 작업이 허용되는 로그인 후 시간.
 */
@ConfigurationProperties(prefix = "breakdoze.auth")
public record AuthProperties(String publicUrl, boolean devLoginEnabled, Duration reauthenticationWindow,
                             Duration guestCookieMaxAge, Google google, Apple apple) {
    public AuthProperties {
        if (publicUrl == null || publicUrl.isBlank() || publicUrl.endsWith("/")) {
            throw new IllegalArgumentException("breakdoze.auth.public-url은 끝에 /가 없는 주소여야 합니다.");
        }
        if (devLoginEnabled && publicUrl.startsWith("https://")) {
            throw new IllegalStateException("HTTPS 공개 주소에서는 개발 로그인을 켤 수 없습니다.");
        }
        if (reauthenticationWindow == null) {
            reauthenticationWindow = Duration.ofMinutes(10);
        }
        if (guestCookieMaxAge == null) {
            guestCookieMaxAge = Duration.ofDays(180);
        }
        if (google == null) {
            google = new Google(null, null);
        }
        if (apple == null) {
            apple = new Apple(null, null, null, null);
        }
    }

    public String redirectUriTemplate() {
        return publicUrl + "/api/login/oauth2/code/{registrationId}";
    }

    public record Google(String clientId, String clientSecret) {
        public boolean configured() {
            return clientId != null && !clientId.isBlank() && clientSecret != null && !clientSecret.isBlank();
        }
    }

    /** @param clientId Apple Services ID, @param privateKey App Store Connect에서 받은 .p8 PEM 본문 */
    public record Apple(String clientId, String teamId, String keyId, String privateKey) {
        public boolean configured() {
            return clientId != null && !clientId.isBlank() && teamId != null && !teamId.isBlank()
                    && keyId != null && !keyId.isBlank() && privateKey != null && !privateKey.isBlank();
        }
    }
}
