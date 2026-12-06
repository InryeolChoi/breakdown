package com.breakground.travel;

public enum EndReason {
    /** 사용자가 종료 API를 호출했다. */
    USER,
    /** 같은 주체가 새로 추첨해 이전 진행 세션이 대체됐다. */
    REPLACED,
    /** 시작 후 최대 진행 시간이 지나 서버가 종료했다. */
    EXPIRED
}
