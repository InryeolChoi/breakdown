package com.breakground.support;

import com.breakground.auth.GuestIdentity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

import java.util.ArrayList;
import java.util.List;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * V2 통합 테스트 도우미. 테스트가 만든 회원·게스트의 행만 지워 공유 개발 DB의 다른 데이터는 건드리지 않는다.
 */
public class V2TestSupport {
    public static final String SUBJECT_PREFIX = "test-";
    private final MockMvc mvc;
    private final JdbcTemplate jdbc;
    private final List<TestBrowser> browsers = new ArrayList<>();

    public V2TestSupport(MockMvc mvc, JdbcTemplate jdbc) {
        this.mvc = mvc;
        this.jdbc = jdbc;
    }

    public TestBrowser guest() throws Exception {
        TestBrowser browser = new TestBrowser(mvc).boot();
        browsers.add(browser);
        return browser;
    }

    public TestBrowser member(String name) throws Exception {
        TestBrowser browser = guest();
        login(browser, name);
        return browser;
    }

    public void login(TestBrowser browser, String name) throws Exception {
        browser.perform(post("/auth/dev-login").contentType("application/json")
                .content("{\"subject\":\"" + SUBJECT_PREFIX + name + "-" + System.nanoTime() + "\"}"));
    }

    public void cleanUp() {
        for (TestBrowser browser : browsers) {
            String token = browser.cookie(GuestIdentity.COOKIE);
            if (token != null) {
                String hash = GuestIdentity.hash(token);
                jdbc.update("delete from travel_session where guest_hash = ?", hash);
                jdbc.update("delete from bubble_report where reporter_guest_hash = ?", hash);
            }
        }
        jdbc.update("delete from member where provider = 'DEV' and provider_subject like ?", SUBJECT_PREFIX + "%");
        jdbc.update("""
                update destination set active = true,
                  access_level = case when slug in ('quy-nhon', 'stay-home') then 'PUBLIC' else 'MEMBER' end""");
    }
}
