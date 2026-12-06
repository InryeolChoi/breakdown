package com.breakground.bubble;

import com.breakground.support.MutableClock;
import com.breakground.support.TestBrowser;
import com.breakground.support.V2TestSupport;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

import static com.breakground.support.Json.read;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

@SpringBootTest
@AutoConfigureMockMvc
class BubbleApiTest {
    @TestConfiguration
    static class TimeConfig {
        @Bean @Primary MutableClock testClock() {
            return new MutableClock(LocalDateTime.of(2026, 12, 6, 12, 0));
        }
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired MutableClock clock;
    @Autowired BubbleCleanup cleanup;
    private final LocalDateTime now = LocalDateTime.of(2026, 12, 6, 12, 0);
    private V2TestSupport v2;

    @BeforeEach
    void setUp() {
        clock.set(now);
        v2 = new V2TestSupport(mvc, jdbc);
    }

    @AfterEach
    void tearDown() {
        v2.cleanUp();
    }

    @Test
    void membersPostAndEveryoneWithAccessReadsNewestFirst() throws Exception {
        TestBrowser author = v2.member("author");
        MvcResult first = author.perform(postBubble("quy-nhon", "파도 소리 듣다가 한참 쉬고 가요."));
        assertEquals(201, first.getResponse().getStatus());
        assertEquals(true, read(first, "$.mine"));
        assertEquals("2026-12-06T03:00:00Z", read(first, "$.createdAt"));
        assertEquals("2026-12-07T03:00:00Z", read(first, "$.expiresAt"));
        clock.set(now.plusMinutes(1));
        author.perform(postBubble("quy-nhon", "두 번째"));
        author.perform(postBubble("stay-home", "이불 속도 꽤 괜찮은 여행지."));

        MvcResult guestView = v2.guest().perform(get("/destinations/quy-nhon/bubbles"));
        assertEquals(List.of("두 번째", "파도 소리 듣다가 한참 쉬고 가요."), read(guestView, "$.items[*].content"));
        assertEquals(List.of(false, false), read(guestView, "$.items[*].mine"));
        assertTrue(guestView.getResponse().getContentAsString().indexOf("memberId") < 0, "작성자 정보는 응답하지 않는다");
        assertEquals(List.of("두 번째"), read(author.perform(get("/destinations/quy-nhon/bubbles?limit=1")), "$.items[*].content"));
        assertEquals(List.of(true), read(author.perform(get("/destinations/quy-nhon/bubbles?limit=1")), "$.items[*].mine"));
        assertEquals(1, ((List<?>) read(v2.guest().perform(get("/destinations/stay-home/bubbles")), "$.items")).size());
    }

    @Test
    void guestsCannotPostAndCannotReadMemberOnlyPlaces() throws Exception {
        TestBrowser guest = v2.guest();
        MvcResult post = guest.perform(postBubble("quy-nhon", "안녕"));
        assertEquals(401, post.getResponse().getStatus());
        assertEquals("AUTHENTICATION_REQUIRED", read(post, "$.code"));
        MvcResult read = guest.perform(get("/destinations/bangkok/bubbles"));
        assertEquals(403, read.getResponse().getStatus());
        assertEquals("DESTINATION_FORBIDDEN", read(read, "$.code"));
        assertEquals("DESTINATION_NOT_FOUND", read(guest.perform(get("/destinations/alps-train/bubbles")), "$.code"));

        TestBrowser member = v2.member("bangkok");
        assertEquals(201, member.perform(postBubble("bangkok", "루프탑 최고")).getResponse().getStatus());
        jdbc.update("update destination set active = false where slug = 'bangkok'");
        assertEquals("DESTINATION_NOT_FOUND", read(member.perform(postBubble("bangkok", "또")), "$.code"));
    }

    @Test
    void contentIsValidatedByCodePointsAndStoredAsPlainText() throws Exception {
        TestBrowser member = v2.member("writer");
        for (String bad : new String[]{"", "   ", "가".repeat(101), "줄\n바꿈", "널\u0000문자", "​‍﻿"}) {
            MvcResult result = member.perform(postBubble("quy-nhon", bad));
            assertEquals(400, result.getResponse().getStatus(), "rejected: " + bad.length());
            assertEquals("INVALID_BUBBLE_CONTENT", read(result, "$.code"));
        }
        assertEquals(201, member.perform(postBubble("quy-nhon", "😀".repeat(100))).getResponse().getStatus(),
                "이모지 100개는 UTF-16으로 200자지만 100자로 센다");
        MvcResult html = member.perform(postBubble("quy-nhon", "  <img src=x onerror=alert(1)>  "));
        assertEquals("<img src=x onerror=alert(1)>", read(html, "$.content"), "서버는 원문을 저장하고 프런트가 평문으로 그린다");
        assertEquals(400, member.perform(post("/destinations/quy-nhon/bubbles").contentType("application/json")
                .content("not json")).getResponse().getStatus());
    }

    @Test
    void postingIsRateLimitedPerMember() throws Exception {
        TestBrowser member = v2.member("spammer");
        for (int i = 0; i < 5; i++) {
            assertEquals(201, member.perform(postBubble("quy-nhon", "도배 " + i)).getResponse().getStatus());
        }
        MvcResult limited = member.perform(postBubble("quy-nhon", "도배 6"));
        assertEquals(429, limited.getResponse().getStatus());
        assertEquals("RATE_LIMITED", read(limited, "$.code"));
        assertEquals("12", limited.getResponse().getHeader("Retry-After"));
        assertEquals(201, v2.member("other").perform(postBubble("quy-nhon", "다른 사람")).getResponse().getStatus());
    }

    @Test
    void bubblesDisappearFromTheListAfterTwentyFourHours() throws Exception {
        TestBrowser member = v2.member("ephemeral");
        String id = read(member.perform(postBubble("quy-nhon", "곧 사라짐")), "$.id");
        clock.set(now.plusHours(23).plusMinutes(59));
        assertEquals(List.of(id), read(member.perform(get("/destinations/quy-nhon/bubbles")), "$.items[?(@.id == '" + id + "')].id"));
        clock.set(now.plusHours(24));
        assertEquals(List.of(), read(member.perform(get("/destinations/quy-nhon/bubbles")), "$.items[?(@.id == '" + id + "')].id"));
        cleanup.run();
        assertEquals(0, jdbc.queryForObject("select count(*) from bubble where id = ?::uuid", Integer.class, id));
    }

    @Test
    void guestsAndMembersCanReportOnceAndEvidenceOutlivesTheOriginal() throws Exception {
        TestBrowser author = v2.member("reported");
        String id = read(author.perform(postBubble("quy-nhon", "원문 증거")), "$.id");
        TestBrowser guest = v2.guest();
        MvcResult report = guest.perform(reportBubble(id, "  불쾌한 표현\n두 줄 사유  "));
        assertEquals(201, report.getResponse().getStatus());
        String reportId = read(report, "$.reportId");
        assertEquals("ALREADY_REPORTED", read(guest.perform(reportBubble(id, "또")), "$.code"));
        assertEquals("CANNOT_REPORT_OWN_BUBBLE", read(author.perform(reportBubble(id, "내 글")), "$.code"));
        assertEquals("INVALID_REPORT_REASON", read(v2.guest().perform(reportBubble(id, " ")), "$.code"));
        assertEquals("BUBBLE_NOT_FOUND", read(guest.perform(reportBubble(UUID.randomUUID().toString(), "없음")), "$.code"));
        assertEquals("BUBBLE_NOT_FOUND", read(guest.perform(reportBubble("nope", "없음")), "$.code"));

        var saved = jdbc.queryForMap("select * from bubble_report where id = ?", Long.valueOf(reportId));
        assertEquals("원문 증거", saved.get("evidence_content"));
        assertEquals("불쾌한 표현\n두 줄 사유", saved.get("reason"));
        assertNull(saved.get("reporter_member_id"));
        assertNotNull(saved.get("reporter_guest_hash"));

        clock.set(now.plusHours(25));
        cleanup.run();
        assertEquals(1, jdbc.queryForObject("select count(*) from bubble_report where id = ?", Integer.class, Long.valueOf(reportId)));
        clock.set(now.plusDays(30));
        cleanup.run();
        assertEquals(0, jdbc.queryForObject("select count(*) from bubble_report where id = ?", Integer.class, Long.valueOf(reportId)));
    }

    @Test
    void threeDistinctReportersHideABubble() throws Exception {
        TestBrowser author = v2.member("hidden");
        String id = read(author.perform(postBubble("quy-nhon", "숨겨질 글")), "$.id");
        v2.guest().perform(reportBubble(id, "1"));
        v2.member("reporter").perform(reportBubble(id, "2"));
        assertEquals(1, ((List<?>) read(author.perform(get("/destinations/quy-nhon/bubbles")), "$.items[?(@.id == '" + id + "')]")).size());
        v2.guest().perform(reportBubble(id, "3"));
        assertEquals(0, ((List<?>) read(author.perform(get("/destinations/quy-nhon/bubbles")), "$.items[?(@.id == '" + id + "')]")).size());
        assertEquals("HIDDEN", jdbc.queryForObject("select status from bubble where id = ?::uuid", String.class, id));
        assertEquals("BUBBLE_NOT_FOUND", read(v2.guest().perform(reportBubble(id, "4")), "$.code"));
    }

    @Test
    void guestsCannotReportMemberOnlyBubbles() throws Exception {
        String id = read(v2.member("secret").perform(postBubble("japan-onsen", "온천 최고")), "$.id");
        MvcResult result = v2.guest().perform(reportBubble(id, "?"));
        assertEquals(403, result.getResponse().getStatus());
        assertEquals("DESTINATION_FORBIDDEN", read(result, "$.code"));
    }

    @Test
    void withdrawalRemovesTheMembersBubblesButKeepsOthersEvidence() throws Exception {
        TestBrowser author = v2.member("leaving");
        String id = read(author.perform(postBubble("quy-nhon", "탈퇴 전 글")), "$.id");
        String reportId = read(v2.guest().perform(reportBubble(id, "증거")), "$.reportId");
        String reporterOnly = read(v2.member("leaving-reporter").perform(postBubble("quy-nhon", "다른 글")), "$.id");
        author.perform(reportBubble(reporterOnly, "탈퇴자가 접수한 신고"));
        String memberId = jdbc.queryForObject("select member_id::text from bubble where id = ?::uuid", String.class, id);

        assertEquals(204, author.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete("/auth/me")
                        .header("X-Withdrawal-Member-Id", memberId))
                .getResponse().getStatus());
        assertEquals(0, jdbc.queryForObject("select count(*) from bubble where member_id = ?::bigint", Integer.class, memberId));
        assertEquals(0, jdbc.queryForObject("select count(*) from bubble_report where reporter_member_id = ?::bigint", Integer.class, memberId));
        var evidence = jdbc.queryForMap("select reported_member_id, evidence_content from bubble_report where id = ?", Long.valueOf(reportId));
        assertNull(evidence.get("reported_member_id"));
        assertEquals("탈퇴 전 글", evidence.get("evidence_content"));
        jdbc.update("delete from bubble_report where id = ?", Long.valueOf(reportId));
    }

    private static MockHttpServletRequestBuilder postBubble(String slug, String content) {
        return post("/destinations/" + slug + "/bubbles").contentType("application/json").content(json("content", content));
    }

    private static MockHttpServletRequestBuilder reportBubble(String id, String reason) {
        return post("/bubbles/" + id + "/reports").contentType("application/json").content(json("reason", reason));
    }

    private static String json(String field, String value) {
        StringBuilder out = new StringBuilder("{\"").append(field).append("\":\"");
        for (char c : value.toCharArray()) {
            if (c == '"' || c == '\\') out.append('\\').append(c);
            else if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
            else out.append(c);
        }
        return out.append("\"}").toString();
    }
}
