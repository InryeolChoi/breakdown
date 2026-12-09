-- Preserve the newest active trip for each owner and retain the older trips as history.
WITH active AS (
    SELECT id, row_number() OVER owner_trips AS position, max(started_at) OVER owner_trips AS newest_start
    FROM travel_session
    WHERE ended_at IS NULL
    WINDOW owner_trips AS (PARTITION BY member_id, guest_hash ORDER BY started_at DESC, id DESC)
)
UPDATE travel_session AS trip
SET ended_at = active.newest_start, end_reason = 'REPLACED'
FROM active
WHERE trip.id = active.id AND active.position > 1 AND trip.ended_at IS NULL;

CREATE UNIQUE INDEX uq_travel_session_member_open ON travel_session (member_id)
    WHERE ended_at IS NULL AND member_id IS NOT NULL;
CREATE UNIQUE INDEX uq_travel_session_guest_open ON travel_session (guest_hash)
    WHERE ended_at IS NULL AND guest_hash IS NOT NULL;

DROP INDEX ix_travel_session_member_open;
DROP INDEX ix_travel_session_guest_open;
