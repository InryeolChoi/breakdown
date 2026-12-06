-- Breakdoze V2 여행지 카탈로그. V1 room/message/report와 FK를 공유하지 않는다.
CREATE TABLE destination (
    id smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug varchar(40) NOT NULL,
    name varchar(60) NOT NULL CHECK (btrim(name) <> ''),
    airport_code varchar(8) NOT NULL CHECK (airport_code ~ '^[A-Z]{3,8}$'),
    scene_key varchar(40) NOT NULL CHECK (scene_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    type varchar(16) NOT NULL CHECK (type IN ('TRAVEL', 'STAY_HOME')),
    access_level varchar(16) NOT NULL CHECK (access_level IN ('PUBLIC', 'MEMBER')),
    dice_face smallint,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_destination_slug UNIQUE (slug),
    CONSTRAINT ck_destination_slug CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    -- 정상 여행지는 주사위 면 1-6, 결항 공간은 면이 없고 누구나 들어간다.
    CONSTRAINT ck_destination_type_rules CHECK (
        (type = 'TRAVEL' AND dice_face BETWEEN 1 AND 6)
        OR (type = 'STAY_HOME' AND dice_face IS NULL AND access_level = 'PUBLIC')
    )
);

-- 활성 정상 여행지끼리만 면이 겹치지 않는다. 비활성화한 뒤 같은 면에 새 여행지를 둘 수 있다.
CREATE UNIQUE INDEX uq_destination_active_dice_face ON destination (dice_face) WHERE active AND type = 'TRAVEL';
-- 활성 결항 공간은 최대 하나다.
CREATE UNIQUE INDEX uq_destination_active_stay_home ON destination (type) WHERE active AND type = 'STAY_HOME';

INSERT INTO destination (slug, name, airport_code, scene_key, type, access_level, dice_face) VALUES
    ('bangkok', '태국 방콕 도심 리조트', 'BKK', 'bangkok', 'TRAVEL', 'MEMBER', 1),
    ('quy-nhon', '베트남 꾸이년 해변', 'UIH', 'quy-nhon', 'TRAVEL', 'PUBLIC', 2),
    ('japan-onsen', '일본 산속의 눈 내리는 온천', 'JPN', 'japan-onsen', 'TRAVEL', 'MEMBER', 3),
    ('greek-island', '그리스 산토리니 절벽 마을', 'JTR', 'greek-island', 'TRAVEL', 'MEMBER', 4),
    ('hong-kong-park', '홍콩 놀이동산', 'HKG', 'hong-kong-park', 'TRAVEL', 'MEMBER', 5),
    ('morocco-desert', '모로코 사하라 사막 캠프', 'ERH', 'morocco-desert', 'TRAVEL', 'MEMBER', 6),
    ('stay-home', '꽝! 방콕', 'HOME', 'stay-home', 'STAY_HOME', 'PUBLIC', NULL);
