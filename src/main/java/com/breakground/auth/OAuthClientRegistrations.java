package com.breakground.auth;

import org.springframework.security.config.oauth2.client.CommonOAuth2Provider;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.ClientAuthenticationMethod;
import org.springframework.security.oauth2.core.oidc.IdTokenClaimNames;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * 자격 증명이 설정된 소셜 로그인 제공자만 등록한다. 둘 다 없어도(개발·테스트) 앱은 뜨고 로그인 시작 경로만 없다.
 * 두 제공자 모두 OpenID Connect의 openid 범위만 요청해 제공자 계정 식별자(sub)만 받는다.
 */
@Component
public class OAuthClientRegistrations implements ClientRegistrationRepository {
    public static final String GOOGLE = "google";
    public static final String APPLE = "apple";
    private static final Duration APPLE_SECRET_LIFETIME = Duration.ofDays(1);
    private static final Duration APPLE_SECRET_REFRESH = Duration.ofHours(12);

    private final ClientRegistration google;
    private final ClientRegistration.Builder appleTemplate;
    private final AppleClientSecret appleSecret;
    private final Clock clock;
    private volatile ClientRegistration apple;
    private volatile Instant appleSecretIssuedAt = Instant.MIN;

    public OAuthClientRegistrations(AuthProperties properties, Clock clock) {
        this.clock = clock;
        AuthProperties.Google googleConfig = properties.google();
        this.google = googleConfig.configured() ? CommonOAuth2Provider.GOOGLE.getBuilder(GOOGLE)
                .clientId(googleConfig.clientId())
                .clientSecret(googleConfig.clientSecret())
                .scope("openid")
                .redirectUri(properties.redirectUriTemplate())
                .clientSettings(ClientRegistration.ClientSettings.builder().requireProofKey(true).build())
                .build() : null;
        AuthProperties.Apple appleConfig = properties.apple();
        if (appleConfig.configured()) {
            this.appleSecret = new AppleClientSecret(appleConfig);
            this.appleTemplate = ClientRegistration.withRegistrationId(APPLE)
                    .clientId(appleConfig.clientId())
                    .clientName("Apple")
                    .clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_POST)
                    .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                    .redirectUri(properties.redirectUriTemplate())
                    .scope("openid")
                    .authorizationUri("https://appleid.apple.com/auth/authorize")
                    .tokenUri("https://appleid.apple.com/auth/token")
                    .jwkSetUri("https://appleid.apple.com/auth/keys")
                    .issuerUri("https://appleid.apple.com")
                    .userNameAttributeName(IdTokenClaimNames.SUB)
                    // Apple은 PKCE 지원을 문서화하지 않았다. state와 nonce로 요청을 묶는다.
                    .clientSettings(ClientRegistration.ClientSettings.builder().requireProofKey(false).build());
        } else {
            this.appleSecret = null;
            this.appleTemplate = null;
        }
    }

    @Override
    public ClientRegistration findByRegistrationId(String registrationId) {
        if (GOOGLE.equals(registrationId)) {
            return google;
        }
        if (APPLE.equals(registrationId) && appleTemplate != null) {
            return currentApple();
        }
        return null;
    }

    /** 로그인 화면에 보여 줄 수 있는 제공자. */
    public List<String> configuredProviders() {
        List<String> providers = new ArrayList<>();
        if (google != null) {
            providers.add(GOOGLE);
        }
        if (appleTemplate != null) {
            providers.add(APPLE);
        }
        return providers;
    }

    private synchronized ClientRegistration currentApple() {
        Instant now = clock.instant();
        if (apple == null || appleSecretIssuedAt.plus(APPLE_SECRET_REFRESH).isBefore(now)) {
            apple = appleTemplate.clientSecret(appleSecret.create(now, APPLE_SECRET_LIFETIME)).build();
            appleSecretIssuedAt = now;
        }
        return apple;
    }
}
