package com.breakground.auth;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.ECDSASigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;

import java.security.KeyFactory;
import java.security.interfaces.ECPrivateKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;

/**
 * Sign in with Apple의 client_secret. Apple은 고정 비밀 대신 .p8 키로 서명한 ES256 JWT를 요구한다.
 * https://developer.apple.com/documentation/accountorganizationaldatasharing/creating-a-client-secret
 */
public final class AppleClientSecret {
    static final String AUDIENCE = "https://appleid.apple.com";
    private final AuthProperties.Apple apple;
    private final ECPrivateKey key;

    public AppleClientSecret(AuthProperties.Apple apple) {
        this.apple = apple;
        this.key = parse(apple.privateKey());
    }

    public String create(Instant now, Duration lifetime) {
        JWTClaimsSet claims = new JWTClaimsSet.Builder()
                .issuer(apple.teamId())
                .issueTime(Date.from(now))
                .expirationTime(Date.from(now.plus(lifetime)))
                .audience(AUDIENCE)
                .subject(apple.clientId())
                .build();
        SignedJWT jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.ES256).keyID(apple.keyId()).build(), claims);
        try {
            jwt.sign(new ECDSASigner(key));
        } catch (JOSEException e) {
            throw new IllegalStateException("Apple client secret을 서명할 수 없습니다.", e);
        }
        return jwt.serialize();
    }

    static ECPrivateKey parse(String pem) {
        String body = pem.replace("\\n", "\n")
                .replaceAll("-----(BEGIN|END) PRIVATE KEY-----", "")
                .replaceAll("\\s", "");
        try {
            return (ECPrivateKey) KeyFactory.getInstance("EC")
                    .generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(body)));
        } catch (Exception e) {
            throw new IllegalStateException("Apple 개인 키(.p8 PEM)를 읽을 수 없습니다.", e);
        }
    }
}
