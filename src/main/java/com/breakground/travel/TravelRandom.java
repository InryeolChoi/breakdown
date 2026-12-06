package com.breakground.travel;

import org.springframework.stereotype.Component;

import java.security.SecureRandom;

/** 추첨 난수 경계. 테스트에서 결정적인 값으로 바꿔 결항·정상 분기를 검증한다. */
@Component
public class TravelRandom {
    private final SecureRandom random = new SecureRandom();

    /** 0 이상 bound 미만. */
    public int nextInt(int bound) {
        return random.nextInt(bound);
    }
}
