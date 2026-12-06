-- 소셜 로그인 회원. 제공자 계정 식별자(sub)만 저장하고 이메일·이름은 받지 않는다.
CREATE TABLE member (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    provider varchar(16) NOT NULL CHECK (provider IN ('GOOGLE', 'APPLE', 'DEV')),
    provider_subject varchar(255) NOT NULL CHECK (btrim(provider_subject) <> ''),
    nickname varchar(20) NOT NULL CHECK (btrim(nickname) <> ''),
    created_at timestamptz NOT NULL,
    last_login_at timestamptz NOT NULL,
    CONSTRAINT uq_member_provider_subject UNIQUE (provider, provider_subject)
);

-- 여행 한 번. 회원 또는 게스트(쿠키 해시) 중 정확히 하나가 소유한다.
CREATE TABLE travel_session (
    id uuid PRIMARY KEY,
    member_id bigint REFERENCES member(id) ON DELETE CASCADE,
    guest_hash varchar(64),
    destination_id smallint NOT NULL REFERENCES destination(id),
    outcome varchar(16) NOT NULL CHECK (outcome IN ('TRAVEL', 'STAY_HOME')),
    dice_face smallint CHECK (dice_face BETWEEN 1 AND 6),
    idempotency_key uuid NOT NULL,
    started_at timestamptz NOT NULL,
    ended_at timestamptz,
    end_reason varchar(16) CHECK (end_reason IN ('USER', 'REPLACED', 'EXPIRED')),
    CONSTRAINT ck_travel_session_one_owner CHECK ((member_id IS NULL) <> (guest_hash IS NULL)),
    CONSTRAINT ck_travel_session_guest_hash CHECK (guest_hash IS NULL OR guest_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_travel_session_outcome_face CHECK (
        (outcome = 'TRAVEL' AND dice_face IS NOT NULL) OR (outcome = 'STAY_HOME' AND dice_face IS NULL)
    ),
    CONSTRAINT ck_travel_session_end CHECK (
        (ended_at IS NULL AND end_reason IS NULL)
        OR (ended_at IS NOT NULL AND end_reason IS NOT NULL AND ended_at >= started_at)
    )
);

-- 같은 주체가 같은 Idempotency-Key로 보낸 추첨은 한 행으로 수렴한다.
CREATE UNIQUE INDEX uq_travel_session_member_key ON travel_session (member_id, idempotency_key) WHERE member_id IS NOT NULL;
CREATE UNIQUE INDEX uq_travel_session_guest_key ON travel_session (guest_hash, idempotency_key) WHERE guest_hash IS NOT NULL;
-- 진행 중 세션 대체와 만료 처리용.
CREATE INDEX ix_travel_session_member_open ON travel_session (member_id) WHERE ended_at IS NULL AND member_id IS NOT NULL;
CREATE INDEX ix_travel_session_guest_open ON travel_session (guest_hash) WHERE ended_at IS NULL AND guest_hash IS NOT NULL;
CREATE INDEX ix_travel_session_open_started ON travel_session (started_at) WHERE ended_at IS NULL;
CREATE INDEX ix_travel_session_started ON travel_session (started_at);
