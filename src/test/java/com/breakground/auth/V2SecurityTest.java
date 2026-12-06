package com.breakground.auth;

import com.breakground.member.MemberRepository;
import com.breakground.support.MutableClock;
import com.breakground.support.TestBrowser;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.time.LocalDateTime;

import static com.breakground.support.Json.read;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@SpringBootTest
@AutoConfigureMockMvc
class V2SecurityTest {
    @TestConfiguration
    static class TimeConfig {
        @Bean @Primary MutableClock testClock() {
            return new MutableClock(LocalDateTime.of(2026, 12, 6, 12, 0));
        }
    }

    @Autowired MockMvc mvc;
    @Autowired MutableClock clock;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate jdbc;
    private final LocalDateTime now = LocalDateTime.of(2026, 12, 6, 12, 0);

    @BeforeEach
    void resetClock() {
        clock.set(now);
    }

    @AfterEach
    void removeTestMembers() {
        jdbc.update("delete from member where provider = 'DEV' and provider_subject like 'test-%'");
    }

    @Test
    void v1RoutesStillWorkWithoutCsrfOrSecurityHeaders() throws Exception {
        MvcResult result = mvc.perform(post("/anonymoususer").contentType(MediaType.APPLICATION_JSON).content("{}")).andReturn();
        assertEquals(200, result.getResponse().getStatus());
        assertNull(result.getResponse().getCookie("XSRF-TOKEN"));
        assertNull(result.getResponse().getHeader("X-Frame-Options"));
        assertEquals(200, mvc.perform(get("/rooms")).andReturn().getResponse().getStatus());
    }

    @Test
    void meIssuesGuestAndCsrfCookiesWithoutCreatingALoginSession() throws Exception {
        MvcResult result = mvc.perform(get("/auth/me")).andReturn();
        assertEquals(200, result.getResponse().getStatus());
        assertEquals(false, read(result, "$.authenticated"));
        assertNull(read(result, "$.member"));
        var guest = result.getResponse().getCookie(GuestIdentity.COOKIE);
        assertNotNull(guest);
        assertTrue(guest.isHttpOnly());
        assertEquals(43, guest.getValue().length());
        var csrf = result.getResponse().getCookie("XSRF-TOKEN");
        assertNotNull(csrf);
        assertFalse(csrf.isHttpOnly(), "SPA가 읽어 헤더로 보내야 한다");
        assertNull(result.getRequest().getSession(false), "비회원은 서블릿 세션을 만들지 않는다");
        assertTrue(result.getResponse().getHeader("Cache-Control").contains("no-store"));
    }

    @Test
    void stateChangingRequestsWithoutMatchingCsrfHeaderAreRejected() throws Exception {
        TestBrowser browser = new TestBrowser(mvc).boot().withoutCsrfHeader();
        MvcResult missing = browser.perform(devLogin("alice"));
        assertEquals(403, missing.getResponse().getStatus());
        assertEquals("CSRF_INVALID", read(missing, "$.code"));

        MvcResult forged = browser.perform(devLogin("alice").header("X-XSRF-TOKEN", "forged"));
        assertEquals(403, forged.getResponse().getStatus());
        assertEquals("CSRF_INVALID", read(forged, "$.code"));
        assertNull(forged.getRequest().getSession(false), "거절된 로그인은 세션을 만들지 않는다");
    }

    @Test
    void devLoginCreatesASessionThatMeRecognisesAndLogoutEnds() throws Exception {
        TestBrowser browser = new TestBrowser(mvc).boot();
        String guestBefore = browser.cookie(GuestIdentity.COOKIE);
        MvcResult login = browser.perform(devLogin("test-bob-" + System.nanoTime()));
        assertEquals(200, login.getResponse().getStatus());
        assertEquals(true, read(login, "$.newMember"));
        String nickname = read(login, "$.member.nickname");
        assertFalse(nickname.isBlank());

        MvcResult me = browser.perform(get("/auth/me"));
        assertEquals(true, read(me, "$.authenticated"));
        assertEquals("DEV", read(me, "$.member.provider"));
        assertEquals(guestBefore, browser.cookie(GuestIdentity.COOKIE), "로그인해도 게스트 쿠키는 유지된다");

        assertEquals(204, browser.perform(post("/auth/logout")).getResponse().getStatus());
        browser.boot();
        assertEquals(false, read(browser.perform(get("/auth/me")), "$.authenticated"));
    }

    @Test
    void sameProviderAccountLogsIntoTheSameMember() throws Exception {
        String subject = "test-carol-" + System.nanoTime();
        TestBrowser first = new TestBrowser(mvc).boot();
        String id = read(first.perform(devLogin(subject)), "$.member.id");
        TestBrowser second = new TestBrowser(mvc).boot();
        MvcResult again = second.perform(devLogin(subject));
        assertEquals(id, read(again, "$.member.id"));
        assertEquals(false, read(again, "$.newMember"));
    }

    @Test
    void nicknameRulesAreEnforcedOnTheServer() throws Exception {
        TestBrowser browser = new TestBrowser(mvc).boot();
        assertEquals(401, browser.perform(nickname("새이름")).getResponse().getStatus());
        browser.perform(devLogin("test-dave-" + System.nanoTime()));
        assertEquals("INVALID_NICKNAME", read(browser.perform(nickname("   ")), "$.code"));
        assertEquals("INVALID_NICKNAME", read(browser.perform(nickname("가".repeat(21))), "$.code"));
        assertEquals("INVALID_NICKNAME", read(browser.perform(nickname("줄\n바꿈")), "$.code"));
        assertEquals("INVALID_NICKNAME", read(browser.perform(nickname("​​")), "$.code"));
        MvcResult ok = browser.perform(nickname("  🌊".repeat(1) + "바다 보는 사람  "));
        assertEquals(200, ok.getResponse().getStatus());
        assertEquals("🌊바다 보는 사람", read(ok, "$.member.nickname"));
        assertEquals(200, browser.perform(nickname("😀".repeat(20))).getResponse().getStatus(), "이모지도 1자로 센다");
    }

    @Test
    void withdrawalNeedsARecentLoginAndRemovesTheMember() throws Exception {
        TestBrowser browser = new TestBrowser(mvc).boot();
        String id = read(browser.perform(devLogin("test-erin-" + System.nanoTime())), "$.member.id");
        clock.set(now.plusMinutes(11));
        MvcResult stale = browser.perform(delete("/auth/me").header("X-Withdrawal-Member-Id", id));
        assertEquals(401, stale.getResponse().getStatus());
        assertEquals("REAUTHENTICATION_REQUIRED", read(stale, "$.code"));
        assertTrue(members.existsById(Long.valueOf(id)));

        browser.perform(devLogin("test-erin-again-" + System.nanoTime()));
        TestBrowser fresh = new TestBrowser(mvc).boot();
        String freshId = read(fresh.perform(devLogin("test-frank-" + System.nanoTime())), "$.member.id");
        String oldCsrf = fresh.cookie("XSRF-TOKEN");
        assertNotNull(oldCsrf);
        assertEquals(204, fresh.perform(delete("/auth/me").header("X-Withdrawal-Member-Id", freshId)).getResponse().getStatus());
        assertNull(fresh.cookie("XSRF-TOKEN"));
        assertFalse(members.existsById(Long.valueOf(freshId)));
        assertEquals(false, read(fresh.perform(get("/auth/me")), "$.authenticated"));
        assertNotNull(fresh.cookie("XSRF-TOKEN"));
        assertNotEquals(oldCsrf, fresh.cookie("XSRF-TOKEN"));
    }

    @Test
    void anotherTabsLoginCannotRetargetAWithdrawal() throws Exception {
        TestBrowser originalTab = new TestBrowser(mvc).boot();
        String firstSubject = "test-withdraw-first-" + System.nanoTime();
        String firstId = read(originalTab.perform(devLogin(firstSubject)), "$.member.id");
        clock.set(now.plusMinutes(11));
        assertEquals("REAUTHENTICATION_REQUIRED", read(originalTab.perform(
                delete("/auth/me").header("X-Withdrawal-Member-Id", firstId)), "$.code"));

        TestBrowser otherTab = originalTab.anotherTab();
        String secondId = read(otherTab.perform(devLogin("test-withdraw-second-" + System.nanoTime())), "$.member.id");
        assertNotEquals(firstId, secondId);
        MvcResult mismatch = originalTab.perform(delete("/auth/me").header("X-Withdrawal-Member-Id", firstId));
        assertEquals(409, mismatch.getResponse().getStatus());
        assertEquals("WITHDRAWAL_ACCOUNT_CHANGED", read(mismatch, "$.code"));
        assertTrue(members.existsById(Long.valueOf(firstId)));
        assertTrue(members.existsById(Long.valueOf(secondId)));

        originalTab.perform(devLogin(firstSubject));
        assertEquals(204, originalTab.perform(delete("/auth/me")
                .header("X-Withdrawal-Member-Id", firstId)).getResponse().getStatus());
        assertFalse(members.existsById(Long.valueOf(firstId)));
        assertTrue(members.existsById(Long.valueOf(secondId)));
    }

    @Test
    void aDeletedMembersOtherDeviceSessionFallsBackToGuest() throws Exception {
        TestBrowser browser = new TestBrowser(mvc).boot();
        String id = read(browser.perform(devLogin("test-gina-" + System.nanoTime())), "$.member.id");
        members.deleteById(Long.valueOf(id));
        assertEquals(false, read(browser.perform(get("/auth/me")), "$.authenticated"));
        assertEquals("AUTHENTICATION_REQUIRED", read(browser.perform(nickname("유령")), "$.code"));
    }

    @Test
    void appleFormPostIsBridgedToASameSiteGetWithoutCsrf() throws Exception {
        MvcResult result = mvc.perform(post("/login/oauth2/code/apple")
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("code", "c.0de/+=").param("state", "st ate").param("user", "{\"email\":\"x\"}")).andReturn();
        assertEquals(303, result.getResponse().getStatus());
        assertEquals("http://127.0.0.1:13000/api/login/oauth2/code/apple?code=c.0de%2F%2B%3D&state=st+ate",
                result.getResponse().getHeader("Location"));
    }

    private static org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder devLogin(String subject) {
        return post("/auth/dev-login").contentType(MediaType.APPLICATION_JSON).content("{\"subject\":\"" + subject + "\"}");
    }

    private static org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder nickname(String value) {
        String escaped = value.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n");
        return patch("/auth/me").contentType(MediaType.APPLICATION_JSON).content("{\"nickname\":\"" + escaped + "\"}");
    }
}
