package com.breakground.member;

public enum AuthProvider {
    GOOGLE,
    APPLE,
    /** 로컬 개발·테스트 전용 로그인. 운영에서는 비활성화된다. */
    DEV
}
