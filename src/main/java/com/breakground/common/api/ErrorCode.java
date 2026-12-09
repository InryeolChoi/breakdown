package com.breakground.common.api;

import org.springframework.http.HttpStatus;

/** V2 API의 안정된 오류 코드. 프런트는 HTTP 상태가 아니라 이 코드로 분기한다. 목록은 docs/v2/API_CONTRACT.md와 같다. */
public enum ErrorCode {
    INVALID_REQUEST(HttpStatus.BAD_REQUEST, "요청 형식을 확인해 주세요."),
    IDEMPOTENCY_KEY_REQUIRED(HttpStatus.BAD_REQUEST, "Idempotency-Key 헤더에 UUID를 넣어 주세요."),
    INVALID_NICKNAME(HttpStatus.BAD_REQUEST, "닉네임은 1~20자로 입력해 주세요."),
    INVALID_BUBBLE_CONTENT(HttpStatus.BAD_REQUEST, "메시지를 한 줄로 1~100자 입력해 주세요."),
    INVALID_REPORT_REASON(HttpStatus.BAD_REQUEST, "신고 사유를 1~500자로 입력해 주세요."),
    CANNOT_REPORT_OWN_BUBBLE(HttpStatus.BAD_REQUEST, "내가 남긴 메시지는 신고할 수 없어요."),
    AUTHENTICATION_REQUIRED(HttpStatus.UNAUTHORIZED, "로그인이 필요해요."),
    REAUTHENTICATION_REQUIRED(HttpStatus.UNAUTHORIZED, "안전을 위해 다시 로그인해 주세요."),
    CSRF_INVALID(HttpStatus.FORBIDDEN, "요청을 확인할 수 없어요. 새로고침 후 다시 시도해 주세요."),
    DESTINATION_FORBIDDEN(HttpStatus.FORBIDDEN, "회원만 갈 수 있는 여행지예요."),
    DESTINATION_NOT_FOUND(HttpStatus.NOT_FOUND, "여행지를 찾을 수 없어요."),
    SESSION_NOT_FOUND(HttpStatus.NOT_FOUND, "항공권을 찾을 수 없어요."),
    BUBBLE_NOT_FOUND(HttpStatus.NOT_FOUND, "메시지를 찾을 수 없어요."),
    NOT_FOUND(HttpStatus.NOT_FOUND, "찾을 수 없어요."),
    ROLL_SUBJECT_CHANGED(HttpStatus.CONFLICT, "여행 주체가 바뀌었어요. 주사위를 다시 던져 주세요."),
    WITHDRAWAL_ACCOUNT_CHANGED(HttpStatus.CONFLICT, "계정이 바뀌었어요. 탈퇴하려는 계정을 다시 확인해 주세요."),
    ALREADY_REPORTED(HttpStatus.CONFLICT, "이미 신고한 메시지예요."),
    SESSION_ENDED(HttpStatus.GONE, "이미 끝난 여행이에요."),
    DESTINATION_UNAVAILABLE(HttpStatus.GONE, "이 여행지는 더 이상 운항하지 않아요."),
    RATE_LIMITED(HttpStatus.TOO_MANY_REQUESTS, "요청이 너무 많아요. 잠시 후 다시 시도해 주세요."),
    NO_DESTINATION_AVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, "지금 출발할 수 있는 여행지가 없어요."),
    INTERNAL_ERROR(HttpStatus.INTERNAL_SERVER_ERROR, "잠시 문제가 생겼어요. 다시 시도해 주세요.");

    private final HttpStatus status;
    private final String defaultMessage;

    ErrorCode(HttpStatus status, String defaultMessage) {
        this.status = status;
        this.defaultMessage = defaultMessage;
    }

    public HttpStatus status() {
        return status;
    }

    public String defaultMessage() {
        return defaultMessage;
    }
}
