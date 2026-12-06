# V2 백엔드 API 계약 제안 (대체됨)

이 초안은 2026-12-06 [API 계약 확정판](API_CONTRACT.md)으로 대체되었다. 이전 내용은 Git 이력(`d36301a`)에서 볼 수 있다.

확정판에서 바뀐 주요 결정:

- 회원 인증은 이메일·비밀번호 대신 OAuth 2.0 소셜 로그인(Google, Apple)이다. 닉네임만 서비스에서 설정한다.
- `GET /api/destinations`는 비회원에게도 모든 활성 여행지를 반환하고 `accessible`로 사용자별 접근 가능 여부를 구분한다. `stay-home`도 포함한다.
- 여행지 응답에 항공권 코드 `code`를 포함한다.
- 세션 조회 오류를 `404 SESSION_NOT_FOUND`, `410 SESSION_ENDED`, `410 DESTINATION_UNAVAILABLE`, `403 DESTINATION_FORBIDDEN`, `401 AUTHENTICATION_REQUIRED`로 구분하고, 일시 오류(5xx·네트워크)를 세션 삭제로 해석하지 않는 규칙을 정했다.
- 종료 응답은 전체 세션 표현이다. 미종료 세션은 시작 12시간 후 만료되며, 같은 주체의 새 추첨이 이전 진행 세션을 대체한다.
- 비눗방울은 `stay-home`에서도 허용하고, 목록은 `limit`만 지원한다(커서 없음). 서로 다른 3명이 신고하면 숨긴다.
- CSRF는 `XSRF-TOKEN` 쿠키 → `X-XSRF-TOKEN` 헤더의 이중 제출 방식이다.
