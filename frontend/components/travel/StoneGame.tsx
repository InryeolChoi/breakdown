'use client';

import {useEffect, useRef, useState} from 'react';

export default function StoneGame({onThrow, onClose}: {onThrow: (count: number) => void; onClose: () => void}) {
  const started = useRef(0);
  const needle = useRef<HTMLSpanElement>(null);
  const power = useRef(0);
  const [results, setResults] = useState<number[]>([]);
  useEffect(() => {
    started.current = performance.now();
    let frame = 0;
    function update(now: number) {
      power.current = (1 - Math.cos((now - started.current) / 330)) / 2;
      if (needle.current) needle.current.style.left = `${power.current * 100}%`;
      frame = requestAnimationFrame(update);
    }
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, []);

  function toss() {
    const count = Math.max(1, 6 - Math.round(Math.abs(power.current - .67) * 10));
    setResults(items => [...items, count]);
    started.current = performance.now();
    onThrow(count);
  }
  const done = results.length === 3;
  return <section className="stone-game" aria-label="물수제비 게임">
    <div className="travel-button-row"><h2>물수제비</h2><button className="travel-control" onClick={onClose}>그만하기</button></div>
    <p>표시가 금빛 구간에 들어오면 돌을 던져보세요.</p>
    <div className="stone-meter" aria-hidden="true"><i/><span ref={needle}/></div>
    <p role="status">{done ? `세 번 던져 총 ${results.reduce((sum, n) => sum + n, 0)}번 튀었어요.` :
      results.length ? `${results.at(-1)}번 튀었어요. ${3 - results.length}번 더 던질 수 있어요.` : '돌 세 개가 있어요.'}</p>
    <button className="travel-primary" onClick={done ? () => setResults([]) : toss}>{done ? '다시 하기' : '돌 던지기'}</button>
  </section>;
}
