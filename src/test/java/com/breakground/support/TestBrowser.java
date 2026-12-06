package com.breakground.support;

import jakarta.servlet.http.Cookie;
import org.springframework.http.HttpMethod;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

/**
 * 쿠키와 서블릿 세션을 요청 사이에 유지하는 테스트용 브라우저.
 * 상태 변경 요청에는 실제 프런트처럼 XSRF-TOKEN 쿠키 값을 X-XSRF-TOKEN 헤더에 넣는다.
 */
public class TestBrowser {
    private final MockMvc mvc;
    private final Map<String, String> cookies = new LinkedHashMap<>();
    private MockHttpSession session;
    private boolean sendCsrfHeader = true;

    public TestBrowser(MockMvc mvc) {
        this.mvc = mvc;
    }

    /** GET /auth/me로 게스트·CSRF 쿠키를 받는다. */
    public TestBrowser boot() throws Exception {
        perform(get("/auth/me"));
        return this;
    }

    public TestBrowser withoutCsrfHeader() {
        sendCsrfHeader = false;
        return this;
    }

    public MvcResult perform(MockHttpServletRequestBuilder request) throws Exception {
        if (!cookies.isEmpty()) {
            request.cookie(cookies.entrySet().stream().map(e -> new Cookie(e.getKey(), e.getValue())).toArray(Cookie[]::new));
        }
        if (session != null) {
            request.session(session);
        }
        MvcResult result = mvc.perform(request.with(r -> {
            if (sendCsrfHeader && !HttpMethod.GET.matches(r.getMethod()) && cookies.containsKey("XSRF-TOKEN")) {
                r.addHeader("X-XSRF-TOKEN", cookies.get("XSRF-TOKEN"));
            }
            return r;
        })).andReturn();
        MockHttpServletResponse response = result.getResponse();
        for (Cookie cookie : response.getCookies()) {
            if (cookie.getMaxAge() == 0 || cookie.getValue() == null || cookie.getValue().isEmpty()) {
                cookies.remove(cookie.getName());
            } else {
                cookies.put(cookie.getName(), cookie.getValue());
            }
        }
        MockHttpSession current = (MockHttpSession) result.getRequest().getSession(false);
        session = current == null || current.isInvalid() ? null : current;
        return result;
    }

    public TestBrowser anotherTab() {
        TestBrowser tab = new TestBrowser(mvc);
        tab.cookies.putAll(cookies);
        tab.session = session;
        return tab;
    }

    public String cookie(String name) {
        return cookies.get(name);
    }

    public void setCookie(String name, String value) {
        cookies.put(name, value);
    }

    public void forgetCookie(String name) {
        cookies.remove(name);
    }

    public void dropSession() {
        session = null;
    }
}
