# Breakdoze V2 여행 API 계약 초안

> 2026-12-07: 이 초안은 `v2/backend`의 확정 계약 `docs/v2/API_CONTRACT.md`(`51abe52`)로 대체됐다. 프런트는 `frontend/components/travel/http-api.ts`로 그 계약을 따른다. 아래는 Phase 1 Mock의 기록이다.

Phase 1의 `frontend/components/travel/mock-api.ts`는 아래 작업을 클라이언트 메서드로 제공한다. Mock 호출은 HTTP 요청을 보내지 않는다. 닉네임, 여행 세션, 비눗방울과 신고 상태는 브라우저 저장소에 둔다. 실제 백엔드 연동 전에 요청·응답 및 권한을 양쪽에서 합의한다.

## 요청과 응답

성공 응답은 JSON을 사용한다. 본문이 없으면 `204 No Content`를 반환한다. ID는 불투명 문자열, 날짜는 UTC ISO 8601 문자열이다. 목록은 JSON 배열이다. 경로의 `slug`는 제품 명세의 여행지 식별자를 사용한다. 공항은 목록과 무작위 선택에서 제외한다.

| 요청 | 본문 | 성공 응답 |
| --- | --- | --- |
| `GET /api/auth/me` | 없음 | `200`, `{id, nickname}` 또는 `null` |
| `POST /api/auth/signup` | Mock은 `{nickname}`. 실제 회원가입 입력은 협의 | `201`, `{id, nickname}` |
| `POST /api/auth/login` | Mock은 `{nickname}`. 실제 로그인 입력은 협의 | `200`, `{id, nickname}` |
| `POST /api/auth/logout` | 없음 | `204` |
| `GET /api/destinations` | 없음 | `200`, `Destination[]` |
| `GET /api/destinations/{slug}` | 없음 | `200`, `Destination` |
| `POST /api/travel/roll` | 없음 | `201`, `TravelSession` |
| `GET /api/travel/sessions/{id}` | 없음 | `200`, `TravelSession` |
| `POST /api/travel/sessions/{id}/end` | 없음 | `200`, 종료 시각을 채운 `TravelSession` |
| `GET /api/destinations/{slug}/bubbles` | 없음 | `200`, 최신 `Bubble[]`. 오래된 순으로 반환 |
| `POST /api/destinations/{slug}/bubbles` | `{text}` | `201`, `Bubble` |
| `POST /api/bubbles/{id}/reports` | `{reason}` | `204` |

`Destination`은 `slug`, `name`, `sceneKey`, `code`를 포함한다. 실제 전광판에는 필요시 서버가 `access` 상태를 제공한다. 지원하지 않는 `sceneKey`가 판매 또는 추첨 대상이 되지 않도록 출시 일정을 맞춘다.

`TravelSession`은 `sessionId`, `outcome`, `diceFace`, `destination`, `endedAt`을 포함한다. `TRAVEL`에는 1~6의 면이 필요하다. `STAY_HOME`의 면은 `null`, 목적지는 `stay-home`이다. 활성 세션의 `endedAt`은 `null`이다. 세션 종료를 재호출하면 최초 종료 시각을 유지한다.

```json
{
  "sessionId": "c3e68793-f94d-4633-b358-08235e624f8a",
  "outcome": "TRAVEL",
  "diceFace": 2,
  "destination": {
    "slug": "quy-nhon",
    "name": "베트남 꾸이년 해변",
    "sceneKey": "quy-nhon",
    "code": "UIH"
  },
  "endedAt": null
}
```

`Bubble`은 `{id, text, createdAt}`이다. Mock의 `text`는 공백 제거 후 1~100 UTF-16 코드 단위, 신고 사유는 1~500 코드 단위다. API의 길이 단위는 이모지 경계 사례를 포함해 합의한다. 신고 API는 메시지 ID와 사유를 받는다. 서버는 원문과 증거를 관리한다.

오류 본문은 `{code, message}`를 제안한다. 프런트는 `code`로 처리하고 안내 문구를 표시한다.

| 상태 | 코드 예시와 조건 |
| --- | --- |
| `400` | `INVALID_MESSAGE`, `INVALID_REASON`, `INVALID_NICKNAME` |
| `401` | `MEMBER_REQUIRED`. 비회원의 비눗방울 작성 |
| `403` | `DESTINATION_FORBIDDEN`. 여행지 접근 권한 없음 |
| `404` | `DESTINATION_NOT_FOUND`, `SESSION_NOT_FOUND`, `BUBBLE_NOT_FOUND`, `PROFILE_NOT_FOUND` |
| `409` | `ALREADY_REPORTED`, `NO_DESTINATION`, `NICKNAME_IN_USE` |
| `429` | `RATE_LIMITED`. 재시도 시각은 `Retry-After`로 전달 |
| `5xx` | 실패 안내와 재시도. 진행 중인 세션의 복구 기준은 협의 |

## 연동 전에 합의할 사항

- 회원가입 정보와 인증 방식, 익명 방문자 식별과 쿠키 발급, 만료·CSRF 정책을 정한다.
- 비회원 무료 여행지, 회원 여행지 접근, 결항 확률과 주사위 매핑을 서버에서 결정한다. Phase 1에서는 정상 운항 대상이 한 곳이므로 결과가 항상 2면이다. 개발 모드의 `previewTrip`은 서버 입력이 되지 않는다.
- 세션 소유권과 조회·종료 권한, 만료 시간, 중복 추첨 요청 처리, 탭·새로고침·연결 종료 시 복구 규칙을 정한다.
- 출국 전광판에 서버가 보내는 접근 상태와 신규 장소 출시 순서를 정한다.
- 비눗방울 노출 대상, 조회 한도, 저장 기간, 작성·신고 제한, 차단·증거 보존 정책을 정한다. 비회원 신고에는 안정적인 익명 식별이 필요하다. 생산 환경의 신고는 브라우저별 숨김과 서버 조치를 구분한다.
- 현재 로컬 게이트웨이는 `/api/` 접두사를 제거해 Spring으로 전달한다. 실제 HTTP API 경로는 프록시 규칙과 함께 확정한다.
