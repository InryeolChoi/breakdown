package com.breakground.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.StringJoiner;

/**
 * Apple은 로그인 결과를 다른 사이트에서 POST(form_post)로 보낸다. SameSite=Lax 세션 쿠키는 이 요청에 실리지 않아
 * 저장해 둔 인가 요청(state)을 찾을 수 없다. code와 state만 같은 주소의 GET으로 303 리다이렉트하면 최상위 이동으로
 * 세션 쿠키가 실리고, 이후 검증은 표준 OAuth2 로그인 필터가 그대로 한다.
 */
public class AppleFormPostBridge extends OncePerRequestFilter {
    static final String CALLBACK_PATH = "/login/oauth2/code/" + OAuthClientRegistrations.APPLE;
    private final String publicCallbackUrl;

    public AppleFormPostBridge(AuthProperties properties) {
        this.publicCallbackUrl = properties.publicUrl() + "/api" + CALLBACK_PATH;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return !("POST".equals(request.getMethod()) && CALLBACK_PATH.equals(path));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        // 서블릿은 쿼리의 +를 공백으로 읽으므로 폼 인코딩(+는 %2B)으로 대칭을 맞춘다.
        StringJoiner query = new StringJoiner("&", publicCallbackUrl + "?", "");
        for (String name : new String[]{"code", "state", "error"}) {
            String value = request.getParameter(name);
            if (value != null) {
                query.add(name + "=" + URLEncoder.encode(value, StandardCharsets.UTF_8));
            }
        }
        response.setStatus(HttpStatus.SEE_OTHER.value());
        response.setHeader("Location", query.toString());
    }
}
