package com.breakground.auth;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** 실제 Tomcat에서 Caddy 뒤 HTTPS 운영 설정의 쿠키 속성을 확인한다. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "breakdoze.auth.public-url=https://breakdoze.com",
        "breakdoze.auth.dev-login-enabled=false",
        "server.forward-headers-strategy=framework",
        "breakdoze.auth.google.client-id=dummy", "breakdoze.auth.google.client-secret=dummy"})
class HttpsSessionCookieTest {
    @Value("${local.server.port}") int port;

    @Test
    void everyCookieIsSecureBehindTheHttpsProxyAndDevLoginIsClosed() throws Exception {
        HttpClient client = HttpClient.newHttpClient();
        HttpResponse<String> me = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/auth/me"))
                .header("X-Forwarded-Proto", "https").build(), HttpResponse.BodyHandlers.ofString());
        List<String> cookies = me.headers().allValues("Set-Cookie");
        assertEquals(2, cookies.size());
        cookies.forEach(cookie -> assertTrue(cookie.contains("Secure"), cookie));
        String xsrf = cookies.stream().filter(c -> c.startsWith("XSRF-TOKEN=")).findFirst().orElseThrow()
                .split(";")[0].substring("XSRF-TOKEN=".length());
        String guest = cookies.stream().filter(c -> c.startsWith("breakdoze_guest=")).findFirst().orElseThrow().split(";")[0];

        HttpResponse<String> devLogin = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/auth/dev-login"))
                .header("X-Forwarded-Proto", "https").header("Content-Type", "application/json")
                .header("Cookie", guest + "; XSRF-TOKEN=" + xsrf).header("X-XSRF-TOKEN", xsrf)
                .POST(HttpRequest.BodyPublishers.ofString("{\"subject\":\"test-https\"}")).build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(404, devLogin.statusCode(), "운영 설정에서는 개발 로그인이 없다");

        // 소셜 로그인 시작은 인가 요청을 세션에 저장한다. 그 로그인 세션 쿠키도 Secure여야 한다.
        HttpResponse<String> start = client.send(HttpRequest.newBuilder(
                        URI.create("http://127.0.0.1:" + port + "/oauth2/authorization/google"))
                .header("X-Forwarded-Proto", "https").build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(302, start.statusCode());
        String session = start.headers().allValues("Set-Cookie").stream()
                .filter(c -> c.startsWith("BREAKDOZE_SESSION=")).findFirst().orElseThrow();
        assertTrue(session.contains("Secure"), session);
        assertTrue(session.contains("HttpOnly"), session);
        assertTrue(session.contains("SameSite=Lax"), session);
        assertTrue(start.headers().firstValue("Location").orElseThrow()
                .contains("redirect_uri=https://breakdoze.com/api/login/oauth2/code/google"));
    }
}
