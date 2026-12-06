package com.breakground.auth;

import com.breakground.common.api.ApiError;
import com.breakground.common.api.ErrorCode;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.access.AccessDeniedHandler;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;

/** 보안 필터에서 끝나는 요청(CSRF 실패 등)도 V2 오류 형식으로 응답한다. */
public final class JsonSecurityErrors {
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private JsonSecurityErrors() {}

    public static AccessDeniedHandler accessDenied() {
        // V2 경로는 URL 규칙으로 인가하지 않으므로 여기 도달하는 거절은 CSRF 검증 실패다.
        return (request, response, exception) -> write(response, ErrorCode.CSRF_INVALID);
    }

    public static AuthenticationEntryPoint authenticationRequired() {
        return (request, response, exception) -> write(response, ErrorCode.AUTHENTICATION_REQUIRED);
    }

    static void write(HttpServletResponse response, ErrorCode code) throws IOException {
        response.setStatus(code.status().value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        response.getWriter().write(JSON.writeValueAsString(ApiError.of(code)));
    }
}
