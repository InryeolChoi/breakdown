-- 운영은 deploy/limit-db-roles.sql로 앱 역할을 최소 권한으로 분리한다.
-- 이 역할이 있는 DB에서만 V2 테이블 권한을 준다. 개발·CI DB에는 역할이 없어 아무것도 하지 않는다.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'breakground_app') THEN
        GRANT SELECT ON destination TO breakground_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON member, travel_session, bubble TO breakground_app;
        GRANT SELECT, INSERT, DELETE ON bubble_report TO breakground_app;
        GRANT USAGE ON SEQUENCE member_id_seq, bubble_report_id_seq TO breakground_app;
    END IF;
END
$$;
