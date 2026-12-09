-- 여행지별 비눗방울 메시지. 작성은 회원만, 노출 기한은 서버가 작성 시 확정한다.
CREATE TABLE bubble (
    id uuid PRIMARY KEY,
    destination_id smallint NOT NULL REFERENCES destination(id),
    member_id bigint NOT NULL REFERENCES member(id) ON DELETE CASCADE,
    content varchar(100) NOT NULL CHECK (btrim(content) <> '' AND position(chr(10) IN content) = 0),
    status varchar(16) NOT NULL CHECK (status IN ('VISIBLE', 'HIDDEN')),
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    CONSTRAINT ck_bubble_expiry CHECK (expires_at > created_at)
);

CREATE INDEX ix_bubble_visible_destination ON bubble (destination_id, created_at DESC, id DESC) WHERE status = 'VISIBLE';
CREATE INDEX ix_bubble_expires_at ON bubble (expires_at);
CREATE INDEX ix_bubble_member ON bubble (member_id);

-- 신고는 원문을 증거로 복사한다. 원본이 만료·삭제돼도 증거가 남도록 bubble FK를 두지 않는다.
CREATE TABLE bubble_report (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    bubble_id uuid NOT NULL,
    destination_id smallint NOT NULL REFERENCES destination(id),
    reporter_member_id bigint REFERENCES member(id) ON DELETE CASCADE,
    reporter_guest_hash varchar(64),
    -- 작성자가 탈퇴하면 연결만 끊고 증거는 보존 기한까지 남긴다.
    reported_member_id bigint REFERENCES member(id) ON DELETE SET NULL,
    reason varchar(500) NOT NULL CHECK (btrim(reason) <> ''),
    evidence_content varchar(100) NOT NULL,
    bubble_created_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL,
    evidence_expires_at timestamptz NOT NULL,
    CONSTRAINT ck_bubble_report_one_reporter CHECK ((reporter_member_id IS NULL) <> (reporter_guest_hash IS NULL)),
    CONSTRAINT ck_bubble_report_guest_hash CHECK (reporter_guest_hash IS NULL OR reporter_guest_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_bubble_report_not_self CHECK (reporter_member_id IS NULL OR reporter_member_id <> reported_member_id)
);

CREATE UNIQUE INDEX uq_bubble_report_member ON bubble_report (bubble_id, reporter_member_id) WHERE reporter_member_id IS NOT NULL;
CREATE UNIQUE INDEX uq_bubble_report_guest ON bubble_report (bubble_id, reporter_guest_hash) WHERE reporter_guest_hash IS NOT NULL;
CREATE INDEX ix_bubble_report_evidence_expires_at ON bubble_report (evidence_expires_at);
CREATE INDEX ix_bubble_report_reported_member ON bubble_report (reported_member_id);
