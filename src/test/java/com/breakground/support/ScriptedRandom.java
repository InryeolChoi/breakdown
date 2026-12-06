package com.breakground.support;

import com.breakground.travel.TravelRandom;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;

/** 미리 정한 값을 차례로 돌려주고 요청된 범위(bound)를 기록한다. 값이 없으면 0. */
public class ScriptedRandom extends TravelRandom {
    private final Deque<Integer> values = new ArrayDeque<>();
    private final List<Integer> bounds = new ArrayList<>();

    public synchronized void script(Integer... next) {
        values.clear();
        bounds.clear();
        values.addAll(List.of(next));
    }

    public synchronized List<Integer> bounds() {
        return List.copyOf(bounds);
    }

    @Override
    public synchronized int nextInt(int bound) {
        bounds.add(bound);
        Integer value = values.poll();
        int result = value == null ? 0 : value;
        if (result < 0 || result >= bound) {
            throw new IllegalStateException("scripted " + result + " outside bound " + bound);
        }
        return result;
    }
}
