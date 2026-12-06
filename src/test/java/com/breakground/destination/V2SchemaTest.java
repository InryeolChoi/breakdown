package com.breakground.destination;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** Flyway V12–V15가 만든 V2 스키마의 시드와 DB 불변 조건을 실제 PostgreSQL에서 확인한다. */
@SpringBootTest
@Transactional
class V2SchemaTest {
    @Autowired JdbcTemplate jdbc;

    @Test
    void seedMatchesFrontendCatalog() {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                select slug, name, airport_code, scene_key, type, access_level, dice_face, active
                from destination order by coalesce(dice_face, 99)""");
        assertEquals(List.of("bangkok", "quy-nhon", "japan-onsen", "greek-island", "hong-kong-park",
                "morocco-desert", "stay-home"), rows.stream().map(row -> row.get("slug")).toList());
        assertEquals(List.of("BKK", "UIH", "JPN", "JTR", "HKG", "ERH", "HOME"),
                rows.stream().map(row -> row.get("airport_code")).toList());
        assertEquals("일본 산속의 눈 내리는 온천", rows.get(2).get("name"));
        assertEquals("PUBLIC", rows.get(1).get("access_level"));
        assertEquals("PUBLIC", rows.get(6).get("access_level"));
        assertEquals(5L, rows.stream().filter(row -> "MEMBER".equals(row.get("access_level"))).count());
        assertEquals(0L, jdbc.queryForObject(
                "select count(*) from destination where slug in ('alps-train', 'china-teahouse')", Long.class));
        rows.forEach(row -> assertEquals(row.get("slug"), row.get("scene_key")));
    }

    @Test
    void activeDiceFacesAreUniqueButARetiredFaceCanBeReused() {
        rejected(() -> jdbc.update("""
                insert into destination (slug, name, airport_code, scene_key, type, access_level, dice_face)
                values ('alps-train', '알프스 열차', 'ALP', 'alps-train', 'TRAVEL', 'MEMBER', 4)"""));
    }

    @Test
    void retiringADestinationFreesItsFace() {
        jdbc.update("update destination set active = false where slug = 'greek-island'");
        jdbc.update("""
                insert into destination (slug, name, airport_code, scene_key, type, access_level, dice_face)
                values ('alps-train', '알프스 열차', 'ALP', 'alps-train', 'TRAVEL', 'MEMBER', 4)""");
    }

    @Test
    void stayHomeHasNoFaceAndIsPublic() {
        rejected(() ->
                jdbc.update("update destination set dice_face = 1 where slug = 'stay-home'"));
        rejected(() ->
                jdbc.update("update destination set access_level = 'MEMBER' where slug = 'stay-home'"));
    }

    @Test
    void travelSessionHasExactlyOneOwnerAndOneRowPerOwnerKey() {
        String guest = "a".repeat(64);
        UUID key = UUID.randomUUID();
        insertSession(guest, key);
        rejected(() -> insertSession(guest, key));
        insertSession("b".repeat(64), key);
        rejected(() -> jdbc.update("""
                insert into travel_session (id, destination_id, outcome, dice_face, idempotency_key, started_at)
                select ?, id, 'TRAVEL', 2, ?, now() from destination where slug = 'quy-nhon'""",
                UUID.randomUUID(), UUID.randomUUID()));
    }

    /** 위반 뒤에도 같은 테스트 트랜잭션을 계속 쓰도록 저장점으로 되돌린다. */
    private void rejected(Runnable statement) {
        jdbc.execute("SAVEPOINT expected_violation");
        assertThrows(DataIntegrityViolationException.class, statement::run);
        jdbc.execute("ROLLBACK TO SAVEPOINT expected_violation");
    }

    private void insertSession(String guest, UUID key) {
        jdbc.update("""
                insert into travel_session (id, guest_hash, destination_id, outcome, dice_face, idempotency_key, started_at)
                select ?, ?, id, 'TRAVEL', 2, ?, now() from destination where slug = 'quy-nhon'""",
                UUID.randomUUID(), guest, key);
    }
}
