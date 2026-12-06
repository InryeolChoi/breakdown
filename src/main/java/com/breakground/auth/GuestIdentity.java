package com.breakground.auth;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.regex.Pattern;

/**
 * 비회원 방문자를 구분하는 난수 쿠키. V1 익명 사용자와 같은 방식(원문은 쿠키, DB에는 SHA-256 해시)이지만
 * V1 테이블·닉네임·차단 정책과 분리한다. DB에 방문자 행을 만들지 않는다.
 */
@Component
public class GuestIdentity {
    public static final String COOKIE = "breakdoze_guest";
    private static final Pattern TOKEN = Pattern.compile("^[A-Za-z0-9_-]{43}$");
    private final SecureRandom random = new SecureRandom();
    private final AuthProperties properties;

    public GuestIdentity(AuthProperties properties) {
        this.properties = properties;
    }

    /** 쿠키가 있으면 해시를, 없거나 형식이 틀리면 null을 돌려준다. */
    public String readHash(HttpServletRequest request) {
        String token = readToken(request);
        return token == null ? null : hash(token);
    }

    /** 쿠키를 확인하고 없으면 새로 발급한다. 있으면 만료를 연장한다. */
    public String ensure(HttpServletRequest request, HttpServletResponse response) {
        String token = readToken(request);
        if (token == null) {
            byte[] bytes = new byte[32];
            random.nextBytes(bytes);
            token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        }
        ResponseCookie cookie = ResponseCookie.from(COOKIE, token).httpOnly(true).secure(request.isSecure())
                .sameSite("Lax").path("/").maxAge(properties.guestCookieMaxAge()).build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        return hash(token);
    }

    private String readToken(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return null;
        }
        for (Cookie cookie : cookies) {
            if (COOKIE.equals(cookie.getName()) && cookie.getValue() != null && TOKEN.matcher(cookie.getValue()).matches()) {
                return cookie.getValue();
            }
        }
        return null;
    }

    public static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256을 사용할 수 없습니다.", e);
        }
    }
}
