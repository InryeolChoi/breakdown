package com.breakground.common.api;

/** V2 오류 본문. */
public record ApiError(String code, String message) {
    public static ApiError of(ErrorCode code) {
        return new ApiError(code.name(), code.defaultMessage());
    }
}
