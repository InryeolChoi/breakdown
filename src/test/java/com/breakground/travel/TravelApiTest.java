package com.breakground.travel;

import com.breakground.support.MutableClock;
import com.breakground.support.ScriptedRandom;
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

import java.time.LocalDateTime;
import java.util.concurrent.TimeUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static com.breakground.support.Json.read;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

@SpringBootTest
@AutoConfigureMockMvc
class TravelApiTest {
    @TestConfiguration
    static class Fixtures {
        @Bean @Primary MutableClock testClock() {
            return new MutableClock(LocalDateTime.of(2026, 12, 6, 12, 0));
        }

        @Bean @Primary ScriptedRandom scriptedRandom() {
            return new ScriptedRandom();
        }
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired MutableClock clock;
    @Autowired ScriptedRandom random;
    @Autowired TravelCleanup cleanup;
    private final LocalDateTime now = LocalDateTime.of(2026, 12, 6, 12, 0);
    private V2TestSupport v2;

    @BeforeEach
    void setUp() {
        clock.set(now);
        random.script();
        v2 = new V2TestSupport(mvc, jdbc);
    }

    @AfterEach
    void tearDown() {
        v2.cleanUp();
    }

    @Test
    void guestsSeeTheWholeCatalogButCanUseOnlyQuyNhonAndStayHome() throws Exception {
        MvcResult guest = v2.guest().perform(get("/destinations"));
        assertEquals(List.of("bangkok", "quy-nhon", "japan-onsen", "greek-island", "hong-kong-park", "morocco-desert",
                "stay-home"), read(guest, "$.items[*].slug"));
        assertEquals(List.of(false, true, false, false, false, false, true), read(guest, "$.items[*].accessible"));
        assertEquals(List.of(1, 2, 3, 4, 5, 6), read(guest, "$.items[0:6].diceFace"));
        assertNull(read(guest, "$.items[6].diceFace"));
        assertEquals("STAY_HOME", read(guest, "$.items[6].type"));
        assertEquals("JTR", read(guest, "$.items[3].code"));

        MvcResult member = v2.member("catalog").perform(get("/destinations"));
        assertEquals(List.of(true, true, true, true, true, true, true), read(member, "$.items[*].accessible"));
    }

    @Test
    void destinationDetailIsPublicMetadata() throws Exception {
        TestBrowser guest = v2.guest();
        MvcResult bangkok = guest.perform(get("/destinations/bangkok"));
        assertEquals(200, bangkok.getResponse().getStatus());
        assertEquals(false, read(bangkok, "$.accessible"));
        assertEquals("DESTINATION_NOT_FOUND", read(guest.perform(get("/destinations/alps-train")), "$.code"));
        jdbc.update("update destination set active = false where slug = 'hong-kong-park'");
        assertEquals(404, guest.perform(get("/destinations/hong-kong-park")).getResponse().getStatus());
    }

    @Test
    void rollNeedsAnIdempotencyKeyAndCsrf() throws Exception {
        TestBrowser guest = v2.guest();
        MvcResult missing = guest.perform(post("/travel/roll"));
        assertEquals(400, missing.getResponse().getStatus());
        assertEquals("IDEMPOTENCY_KEY_REQUIRED", read(missing, "$.code"));
        assertEquals("IDEMPOTENCY_KEY_REQUIRED", read(guest.perform(post("/travel/roll").header("Idempotency-Key", "abc")), "$.code"));
        MvcResult noCsrf = guest.withoutCsrfHeader().perform(roll(UUID.randomUUID()));
        assertEquals("CSRF_INVALID", read(noCsrf, "$.code"));
    }

    @Test
    void aRetrySubjectFromBeforeChangingAccountCannotCreateATrip() throws Exception {
        TestBrowser browser = v2.guest();
        String guestSubject = read(browser.perform(get("/auth/me")), "$.rollSubject");
        v2.login(browser, "changed-roll");
        UUID key = UUID.randomUUID();
        MvcResult changed = browser.perform(roll(key).header("X-Roll-Subject", guestSubject));
        assertEquals(409, changed.getResponse().getStatus());
        assertEquals("ROLL_SUBJECT_CHANGED", read(changed, "$.code"));
        assertEquals(0, countSessionsWithKey(key));
        String memberSubject = read(browser.perform(get("/auth/me")), "$.rollSubject");
        assertEquals(201, browser.perform(roll(key).header("X-Roll-Subject", memberSubject)).getResponse().getStatus());
    }

    @Test
    void guestsOnlyEverDrawQuyNhonWhateverTheClientSends() throws Exception {
        random.script(3, 0);
        MvcResult result = v2.guest().perform(roll(UUID.randomUUID())
                .contentType("application/json").content("{\"destination\":\"bangkok\",\"diceFace\":1,\"member\":true}")
                .header("X-Member-Id", "1"));
        assertEquals(201, result.getResponse().getStatus());
        assertEquals("TRAVEL", read(result, "$.outcome"));
        assertEquals(2, (int) read(result, "$.diceFace"));
        assertEquals("quy-nhon", read(result, "$.destination.slug"));
        assertEquals("UIH", read(result, "$.destination.code"));
        assertEquals("2026-12-06T03:00:00Z", read(result, "$.startedAt"));
        assertNull(read(result, "$.endedAt"));
        assertEquals(List.of(7, 1), random.bounds(), "결항 1/7 다음 비회원 후보는 꾸이년 한 곳");
    }

    @Test
    void membersDrawAmongAllSixAndCancellationGoesHome() throws Exception {
        TestBrowser member = v2.member("draw");
        random.script(1, 5);
        MvcResult travel = member.perform(roll(UUID.randomUUID()));
        assertEquals("morocco-desert", read(travel, "$.destination.slug"));
        assertEquals(6, (int) read(travel, "$.diceFace"));
        assertEquals(List.of(7, 6), random.bounds());

        random.script(0);
        MvcResult home = member.perform(roll(UUID.randomUUID()));
        assertEquals("STAY_HOME", read(home, "$.outcome"));
        assertNull(read(home, "$.diceFace"));
        assertEquals("stay-home", read(home, "$.destination.slug"));
        assertEquals("HOME", read(home, "$.destination.code"));
    }

    @Test
    void retryingWithTheSameKeyReturnsTheFirstResultWithoutANewSession() throws Exception {
        TestBrowser guest = v2.guest();
        UUID key = UUID.randomUUID();
        random.script(3, 0);
        MvcResult first = guest.perform(roll(key));
        random.script(0);
        MvcResult retry = guest.perform(roll(key));
        assertEquals(201, first.getResponse().getStatus());
        assertEquals(200, retry.getResponse().getStatus());
        assertEquals((String) read(first, "$.sessionId"), read(retry, "$.sessionId"));
        assertEquals("TRAVEL", read(retry, "$.outcome"), "재시도는 다시 추첨하지 않는다");
        assertEquals(1, countSessionsWithKey(key));

        // 키는 주체별이다. 다른 방문자가 같은 키를 써도 별개의 여행이다.
        MvcResult other = v2.guest().perform(roll(key));
        assertEquals(201, other.getResponse().getStatus());
        assertEquals(2, countSessionsWithKey(key));
    }

    @Test
    void concurrentRetriesWithOneKeyCreateExactlyOneSession() throws Exception {
        TestBrowser guest = v2.guest();
        UUID key = UUID.randomUUID();
        int threads = 12;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<MvcResult>> futures = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            TestBrowser copy = new TestBrowser(mvc);
            copy.setCookie("breakdoze_guest", guest.cookie("breakdoze_guest"));
            copy.setCookie("XSRF-TOKEN", guest.cookie("XSRF-TOKEN"));
            Callable<MvcResult> call = () -> {
                start.await();
                return copy.perform(roll(key));
            };
            futures.add(pool.submit(call));
        }
        start.countDown();
        Set<String> ids = new HashSet<>();
        int created = 0;
        for (Future<MvcResult> future : futures) {
            MvcResult result = future.get();
            int status = result.getResponse().getStatus();
            assertTrue(status == 200 || status == 201, "status " + status);
            created += status == 201 ? 1 : 0;
            ids.add(read(result, "$.sessionId"));
        }
        pool.shutdown();
        assertEquals(1, ids.size());
        assertEquals(1, created);
        assertEquals(1, countSessionsWithKey(key));
    }

    @Test
    void concurrentDistinctMemberRollsLeaveOneActiveTrip() throws Exception {
        assertConcurrentDistinctRolls(v2.member("concurrent"));
    }

    @Test
    void concurrentDistinctGuestRollsLeaveOneActiveTrip() throws Exception {
        assertConcurrentDistinctRolls(v2.guest());
    }

    private void assertConcurrentDistinctRolls(TestBrowser owner) throws Exception {
        String original = read(owner.perform(roll(UUID.randomUUID())), "$.sessionId");
        UUID firstKey = UUID.randomUUID();
        UUID secondKey = UUID.randomUUID();
        TestBrowser firstTab = owner.anotherTab();
        TestBrowser secondTab = owner.anotherTab();
        try (ExecutorService pool = Executors.newFixedThreadPool(2);
             var connection = jdbc.getDataSource().getConnection()) {
            connection.setAutoCommit(false);
            try (var lock = connection.prepareStatement("select id from travel_session where id = ?::uuid for update")) {
                lock.setString(1, original);
                lock.executeQuery().close();
            }
            Future<MvcResult> first = pool.submit(() -> firstTab.perform(roll(firstKey)));
            Future<MvcResult> second = pool.submit(() -> secondTab.perform(roll(secondKey)));
            try {
                int waiting = 0;
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
                while (waiting < 2 && System.nanoTime() < deadline) {
                    waiting = jdbc.queryForObject("""
                            select count(*) from pg_stat_activity
                            where datname = current_database() and wait_event_type = 'Lock'
                              and (query ilike '%travel_session%' or query ilike '%pg_advisory_xact_lock%')
                            """, Integer.class);
                    if (waiting < 2) Thread.sleep(20);
                }
                assertEquals(2, waiting, "Both requests must reach their transaction lock");
            } finally {
                connection.rollback();
            }
            assertEquals(201, first.get(10, TimeUnit.SECONDS).getResponse().getStatus());
            assertEquals(201, second.get(10, TimeUnit.SECONDS).getResponse().getStatus());
        }
        assertEquals(1, jdbc.queryForObject("""
                select count(*) from travel_session
                where idempotency_key in (?, ?) and ended_at is null
                """, Integer.class, firstKey, secondKey));
        assertEquals(2, jdbc.queryForObject("""
                select count(*) from travel_session
                where (id = ?::uuid or idempotency_key in (?, ?))
                  and end_reason = 'REPLACED' and ended_at >= started_at
                """, Integer.class, original, firstKey, secondKey));
    }

    @Test
    void aNewRollReplacesTheOwnersPreviousOpenTrip() throws Exception {
        TestBrowser guest = v2.guest();
        String first = read(guest.perform(roll(UUID.randomUUID())), "$.sessionId");
        String second = read(guest.perform(roll(UUID.randomUUID())), "$.sessionId");
        MvcResult old = guest.perform(get("/travel/sessions/" + first));
        assertEquals(410, old.getResponse().getStatus());
        assertEquals("SESSION_ENDED", read(old, "$.code"));
        assertEquals("REPLACED", jdbc.queryForObject("select end_reason from travel_session where id = ?::uuid", String.class, first));
        assertEquals(200, guest.perform(get("/travel/sessions/" + second)).getResponse().getStatus());
    }

    @Test
    void onlyTheOwnerCanSeeOrEndATrip() throws Exception {
        TestBrowser owner = v2.guest();
        String id = read(owner.perform(roll(UUID.randomUUID())), "$.sessionId");
        assertEquals(200, owner.perform(get("/travel/sessions/" + id)).getResponse().getStatus());

        TestBrowser stranger = v2.guest();
        assertEquals("SESSION_NOT_FOUND", read(stranger.perform(get("/travel/sessions/" + id)), "$.code"));
        assertEquals("SESSION_NOT_FOUND", read(stranger.perform(post("/travel/sessions/" + id + "/end")), "$.code"));
        assertEquals("SESSION_NOT_FOUND", read(v2.member("stranger").perform(get("/travel/sessions/" + id)), "$.code"));
        assertEquals("SESSION_NOT_FOUND", read(owner.perform(get("/travel/sessions/not-a-uuid")), "$.code"));
        assertEquals("SESSION_NOT_FOUND", read(owner.perform(get("/travel/sessions/" + UUID.randomUUID())), "$.code"));
        assertNull(jdbc.queryForObject("select ended_at from travel_session where id = ?::uuid", Object.class, id));

        // 쿠키를 잃은 게스트는 소유권도 잃는다.
        owner.forgetCookie("breakdoze_guest");
        assertEquals(404, owner.perform(get("/travel/sessions/" + id)).getResponse().getStatus());
    }

    @Test
    void memberTripsNeedTheSameMemberAndAskLoggedOutOwnersToSignIn() throws Exception {
        TestBrowser member = v2.member("owner");
        String id = read(member.perform(roll(UUID.randomUUID())), "$.sessionId");
        member.dropSession(); // 서버 재시작 등으로 로그인 세션이 사라짐
        MvcResult loggedOut = member.perform(get("/travel/sessions/" + id));
        assertEquals(401, loggedOut.getResponse().getStatus());
        assertEquals("AUTHENTICATION_REQUIRED", read(loggedOut, "$.code"));
        assertEquals(401, member.perform(post("/travel/sessions/" + id + "/end")).getResponse().getStatus());
    }

    @Test
    void aForeignGuestCannotDistinguishAMemberTripFromAMissingTrip() throws Exception {
        TestBrowser member = v2.member("private-trip");
        String id = read(member.perform(roll(UUID.randomUUID())), "$.sessionId");
        TestBrowser stranger = v2.guest();
        for (String candidate : List.of(id, UUID.randomUUID().toString())) {
            MvcResult getResult = stranger.perform(get("/travel/sessions/" + candidate));
            MvcResult endResult = stranger.perform(post("/travel/sessions/" + candidate + "/end"));
            assertEquals(404, getResult.getResponse().getStatus());
            assertEquals(404, endResult.getResponse().getStatus());
            assertEquals("SESSION_NOT_FOUND", read(getResult, "$.code"));
            assertEquals("SESSION_NOT_FOUND", read(endResult, "$.code"));
        }
    }

    @Test
    void aGuestTripSurvivesSigningIn() throws Exception {
        TestBrowser browser = v2.guest();
        String id = read(browser.perform(roll(UUID.randomUUID())), "$.sessionId");
        v2.login(browser, "after-trip");
        assertEquals(200, browser.perform(get("/travel/sessions/" + id)).getResponse().getStatus());
        assertEquals(200, browser.perform(post("/travel/sessions/" + id + "/end")).getResponse().getStatus());
    }

    @Test
    void endingIsIdempotentAndEndedTripsCannotBeResumed() throws Exception {
        TestBrowser guest = v2.guest();
        String id = read(guest.perform(roll(UUID.randomUUID())), "$.sessionId");
        clock.set(now.plusMinutes(5));
        MvcResult first = guest.perform(post("/travel/sessions/" + id + "/end"));
        assertEquals(200, first.getResponse().getStatus());
        assertEquals("2026-12-06T03:05:00Z", read(first, "$.endedAt"));
        clock.set(now.plusMinutes(9));
        MvcResult again = guest.perform(post("/travel/sessions/" + id + "/end"));
        assertEquals(200, again.getResponse().getStatus());
        assertEquals("2026-12-06T03:05:00Z", read(again, "$.endedAt"));
        assertEquals("SESSION_ENDED", read(guest.perform(get("/travel/sessions/" + id)), "$.code"));
    }

    @Test
    void aReplacementNeverEndsAnExistingTripBeforeItsStart() throws Exception {
        TestBrowser guest = v2.guest();
        String first = read(guest.perform(roll(UUID.randomUUID())), "$.sessionId");
        clock.set(now.minusMinutes(1));
        assertEquals(201, guest.perform(roll(UUID.randomUUID())).getResponse().getStatus());
        assertEquals(1, jdbc.queryForObject("""
                select count(*) from travel_session where id = ?::uuid and ended_at = started_at and end_reason = 'REPLACED'
                """, Integer.class, first));
    }

    @Test
    void manualEndDoesNotOverwriteAConcurrentReplacement() throws Exception {
        assertEndPreservesConcurrentClosure("REPLACED", "2026-12-06T03:05:00Z");
    }

    @Test
    void manualEndDoesNotOverwriteAConcurrentExpiry() throws Exception {
        assertEndPreservesConcurrentClosure("EXPIRED", "2026-12-06T15:00:00Z");
    }

    private void assertEndPreservesConcurrentClosure(String reason, String firstEnd) throws Exception {
        TestBrowser guest = v2.guest();
        String id = read(guest.perform(roll(UUID.randomUUID())), "$.sessionId");
        clock.set(now.plusHours(12).plusMinutes(10));
        try (ExecutorService pool = Executors.newSingleThreadExecutor();
             var connection = jdbc.getDataSource().getConnection()) {
            connection.setAutoCommit(false);
            try (var replacement = connection.prepareStatement("""
                    update travel_session set ended_at = ?::timestamptz, end_reason = ?
                    where id = ?::uuid
                    """)) {
                replacement.setString(1, firstEnd);
                replacement.setString(2, reason);
                replacement.setString(3, id);
                assertEquals(1, replacement.executeUpdate());
            }
            Future<MvcResult> end = pool.submit(() -> guest.perform(post("/travel/sessions/" + id + "/end")));
            try {
                int waiting = 0;
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
                while (waiting == 0 && System.nanoTime() < deadline) {
                    waiting = jdbc.queryForObject("""
                            select count(*) from pg_stat_activity
                            where datname = current_database() and wait_event_type = 'Lock'
                              and query ilike '%travel_session%'
                            """, Integer.class);
                    if (waiting == 0) Thread.sleep(20);
                }
                assertEquals(1, waiting, "End must reach the row that another transaction is closing");
            } finally {
                connection.commit();
            }
            MvcResult result = end.get(10, TimeUnit.SECONDS);
            assertEquals(200, result.getResponse().getStatus());
            assertEquals(firstEnd, read(result, "$.endedAt"));
        }
        assertEquals(reason, jdbc.queryForObject("select end_reason from travel_session where id = ?::uuid", String.class, id));
    }

    @Test
    void retiredDestinationTripsCannotResumeButCanEnd() throws Exception {
        TestBrowser member = v2.member("retired");
        random.script(1, 0);
        String id = read(member.perform(roll(UUID.randomUUID())), "$.sessionId");
        jdbc.update("update destination set active = false where slug = 'bangkok'");
        MvcResult resume = member.perform(get("/travel/sessions/" + id));
        assertEquals(410, resume.getResponse().getStatus());
        assertEquals("DESTINATION_UNAVAILABLE", read(resume, "$.code"));
        MvcResult end = member.perform(post("/travel/sessions/" + id + "/end"));
        assertEquals(200, end.getResponse().getStatus());
        assertEquals("bangkok", read(end, "$.destination.slug"));
        assertNotNull(read(end, "$.endedAt"));
    }

    @Test
    void revokedAccessBlocksResumeButNotEnd() throws Exception {
        TestBrowser guest = v2.guest();
        random.script(3, 0);
        String id = read(guest.perform(roll(UUID.randomUUID())), "$.sessionId");
        jdbc.update("update destination set access_level = 'MEMBER' where slug = 'quy-nhon'");
        MvcResult resume = guest.perform(get("/travel/sessions/" + id));
        assertEquals(403, resume.getResponse().getStatus());
        assertEquals("DESTINATION_FORBIDDEN", read(resume, "$.code"));
        assertEquals(200, guest.perform(post("/travel/sessions/" + id + "/end")).getResponse().getStatus());

        // 비회원이 이용할 정상 여행지가 하나도 없으면 결항만 뽑지 않고 추첨을 멈춘다.
        MvcResult none = guest.perform(roll(UUID.randomUUID()));
        assertEquals(503, none.getResponse().getStatus());
        assertEquals("NO_DESTINATION_AVAILABLE", read(none, "$.code"));
    }

    @Test
    void unfinishedTripsExpireAfterTwelveHoursAndOldRowsArePurged() throws Exception {
        TestBrowser guest = v2.guest();
        String id = read(guest.perform(roll(UUID.randomUUID())), "$.sessionId");
        clock.set(now.plusHours(11).plusMinutes(59));
        assertEquals(200, guest.perform(get("/travel/sessions/" + id)).getResponse().getStatus());
        clock.set(now.plusHours(12));
        assertEquals("SESSION_ENDED", read(guest.perform(get("/travel/sessions/" + id)), "$.code"));
        MvcResult end = guest.perform(post("/travel/sessions/" + id + "/end"));
        assertEquals("2026-12-06T15:00:00Z", read(end, "$.endedAt"), "만료 시점 기록을 유지한다");
        assertEquals("EXPIRED", jdbc.queryForObject("select end_reason from travel_session where id = ?::uuid", String.class, id));

        String abandoned = read(guest.perform(roll(UUID.randomUUID())), "$.sessionId");
        clock.set(now.plusHours(25));
        cleanup.run();
        assertEquals("EXPIRED", jdbc.queryForObject("select end_reason from travel_session where id = ?::uuid", String.class, abandoned));
        clock.set(now.plusDays(91));
        cleanup.run();
        assertEquals(0, jdbc.queryForObject("select count(*) from travel_session where id in (?::uuid, ?::uuid)",
                Integer.class, id, abandoned));
    }

    private int countSessionsWithKey(UUID key) {
        return jdbc.queryForObject("select count(*) from travel_session where idempotency_key = ?", Integer.class, key);
    }

    private static org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder roll(UUID key) {
        return post("/travel/roll").header("Idempotency-Key", key.toString());
    }
}
