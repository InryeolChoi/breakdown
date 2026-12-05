'use client';

import {useEffect, useRef, useState} from 'react';

// A meter swings back and forth; the player acts when the needle is in the golden band. Each
// destination supplies the words and turns the needle position into its own result (skips,
// bounces, a cup's fill, an arrow's ring). The 3D scene plays the action itself.
export type TimingRound = {
  title: string;
  hint: string;
  action: string;
  /** Status before the first try, e.g. '돌 세 개가 있어요.' */
  intro: string;
  tries: number;
  /** Centre of the golden band, 0–1. */
  sweet?: number;
  /** Needle period in ms; larger is slower. */
  pace?: number;
  /** Turns the needle position (0–1) into a score. */
  score: (power: number) => number;
  /** Status after a try. */
  after: (score: number, left: number) => string;
  /** Status after the last try. */
  done: (scores: number[]) => string;
};

export default function TimingGame({round, readTiming, onAct, onClose}: {
  round: TimingRound;
  readTiming?: () => number | undefined;
  onAct: (score: number, power: number) => void;
  onClose: () => void;
}) {
  const started = useRef(0);
  const needle = useRef<HTMLSpanElement>(null);
  const power = useRef(0);
  const [results, setResults] = useState<number[]>([]);
  const sweet = round.sweet ?? .67;
  useEffect(() => {
    started.current = performance.now();
    let frame = 0;
    function update(now: number) {
      power.current = readTiming
        ? readTiming() ?? 0
        : (1 - Math.cos((now - started.current) / (round.pace ?? 330))) / 2;
      if (needle.current) needle.current.style.left = `${power.current * 100}%`;
      frame = requestAnimationFrame(update);
    }
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [readTiming, round.pace]);

  function act() {
    const timing = readTiming ? readTiming() : power.current;
    if (timing === undefined) return;
    const score = round.score(timing);
    setResults(items => [...items, score]);
    started.current = performance.now();
    onAct(score, timing);
  }
  const done = results.length === round.tries;
  return <section className="stone-game" aria-label={`${round.title} 게임`}>
    <div className="travel-button-row"><h2>{round.title}</h2><button className="travel-control" onClick={onClose}>그만하기</button></div>
    <p>{round.hint}</p>
    <div className="stone-meter" aria-hidden="true" style={{'--sweet': `${sweet * 100}%`} as React.CSSProperties}><i/><span ref={needle}/></div>
    <p role="status">{done ? round.done(results) : results.length ? round.after(results.at(-1)!, round.tries - results.length) : round.intro}</p>
    <button className="travel-primary" onClick={done ? () => setResults([]) : act}>{done ? '다시 하기' : round.action}</button>
  </section>;
}
