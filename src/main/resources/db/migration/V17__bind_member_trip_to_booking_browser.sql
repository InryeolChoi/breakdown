ALTER TABLE travel_session ADD COLUMN member_browser_hash varchar(64);
ALTER TABLE travel_session ADD CONSTRAINT ck_travel_session_member_browser_hash CHECK (
    member_browser_hash IS NULL OR (member_id IS NOT NULL AND member_browser_hash ~ '^[0-9a-f]{64}$')
);
