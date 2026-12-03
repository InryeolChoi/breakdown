import type {SceneKey} from './catalog';
import type {WorldSound} from './scenes/model';

export type Ambience = (() => void) & {
  update(position: [number, number, number], forward: [number, number, number], waterDepth: number): void;
  play(kind: WorldSound, position: [number, number, number]): void;
};

export function startAmbience(scene: SceneKey): Ambience {
  const context = new AudioContext();
  const master = context.createGain(); master.gain.value = .18; master.connect(context.destination);
  const sources = new Set<AudioScheduledSourceNode>();
  const recordingLoad = new AbortController();
  let stopped = false;
  let splashRecording: AudioBuffer | undefined;
  async function loadRecording(path: string) {
    const response = await fetch(path, {signal: recordingLoad.signal});
    if (!response.ok) throw new Error('Ambience recording unavailable');
    return context.decodeAudioData(await response.arrayBuffer());
  }
  function track(source: AudioScheduledSourceNode, nodes: AudioNode[] = []) {
    sources.add(source);
    source.addEventListener('ended', () => {
      sources.delete(source);
      source.disconnect();
      nodes.forEach(node => node.disconnect());
    }, {once: true});
  }
  const listener = context.listener;
  const setPoint = (node: PannerNode, x: number, y: number, z: number) => {
    if (node.positionX) { node.positionX.value = x; node.positionY.value = y; node.positionZ.value = z; }
    else node.setPosition(x, y, z);
  };
  function noise(seconds: number, brown = false) {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
    const data = buffer.getChannelData(0); let smooth = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      smooth = smooth * (brown ? .985 : .78) + white * (brown ? .09 : .42);
      data[i] = brown ? smooth : white;
    }
    const source = context.createBufferSource(); source.buffer = buffer; source.loop = true; return source;
  }
  function ambientNoise(kind: 'wind' | 'waves' | 'leaves', point: [number, number, number], maxDistance: number,
    filterType: BiquadFilterType, frequency: number, gainValue: number, recording?: string) {
    const panner = context.createPanner(); panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse';
    panner.refDistance = 3; panner.maxDistance = maxDistance; panner.rolloffFactor = 1.35; setPoint(panner, ...point);
    const filter = context.createBiquadFilter(); filter.type = filterType; filter.frequency.value = frequency;
    const gain = context.createGain(); gain.gain.value = gainValue;
    const source = noise(5, kind !== 'wind');
    const fallback = context.createGain();
    source.connect(fallback).connect(filter).connect(gain);
    if (kind === 'wind') gain.connect(master);
    else gain.connect(panner).connect(master);
    track(source, [fallback]);
    source.start();
    if (recording) {
      void loadRecording(recording).then(buffer => {
        if (stopped) return;
        const loop = context.createBufferSource();
        const crossfade = context.createGain();
        const now = context.currentTime;
        crossfade.gain.setValueAtTime(0, now);
        crossfade.gain.linearRampToValueAtTime(1, now + .8);
        fallback.gain.linearRampToValueAtTime(0, now + .8);
        loop.buffer = buffer;
        loop.loop = true;
        loop.connect(crossfade).connect(filter);
        track(loop, [crossfade]);
        loop.start();
        source.stop(now + .85);
      }).catch(() => { /* Keep the lightweight synthesized loop when playback is unavailable. */ });
    }
    return {gain, panner};
  }
  if (scene === 'airport' || scene === 'stay-home') ambientNoise('wind', [0, 2, 0], 85, 'lowpass', scene === 'airport' ? 260 : 2600, .07);
  // Synthesized beds for the newer places, each with a few spatial sources around the map.
  // [kind, point, reach, filter, frequency, level]
  const beds: Partial<Record<SceneKey, Parameters<typeof ambientNoise>[]>> = {
    bangkok: [['wind', [0, 2, 0], 85, 'lowpass', 320, .11], ['waves', [-2, 0, -8], 16, 'bandpass', 1500, .07], ['leaves', [0, -30, -80], 200, 'lowpass', 220, .1]],
    'japan-onsen': [['wind', [0, 2, 0], 85, 'lowpass', 900, .085], ['waves', [10, 0, -3], 14, 'bandpass', 2600, .09], ['waves', [13.4, .6, -3.4], 6, 'highpass', 3800, .05]],
    'alps-train': [['wind', [0, 2, 0], 85, 'lowpass', 140, .3], ['wind', [0, 2, 0], 85, 'bandpass', 900, .035], ['waves', [0, 0, 15], 10, 'lowpass', 1800, .08]],
    'hong-kong-park': [['wind', [0, 2, 0], 85, 'lowpass', 1800, .05], ['leaves', [0, 0, 2], 40, 'bandpass', 650, .07], ['waves', [0, -1, -24], 30, 'lowpass', 900, .1]],
    'china-teahouse': [['wind', [0, 2, 0], 85, 'lowpass', 2200, .05], ['leaves', [-19, 3, 0], 22, 'highpass', 2800, .05], ['waves', [3, 0, 3], 12, 'bandpass', 2100, .06]],
  };
  for (const bed of beds[scene] ?? []) ambientNoise(...bed);
  let ocean: ReturnType<typeof ambientNoise> | undefined;
  let rain: ReturnType<typeof ambientNoise> | undefined;
  if (scene === 'quy-nhon') {
    ocean = ambientNoise('waves', [0, -1, -5], 34, 'lowpass', 4100, .16, '/travel/quy-nhon/surf.m4a');
    void loadRecording('/travel/quy-nhon/splash.m4a').then(buffer => {
      if (!stopped) splashRecording = buffer;
    }).catch(() => { /* The synthesized impact remains available. */ });
  } else if (scene === 'stay-home') {
    rain = ambientNoise('wind', [0, 1, 0], 18, 'lowpass', 2100, .08);
  }
  let birdTimer: ReturnType<typeof setInterval> | undefined;
  const timers: ReturnType<typeof setInterval>[] = [];
  function tone(point: [number, number, number], type: OscillatorType, from: number, to: number, level: number, duration: number, reach = 30) {
    const oscillator = context.createOscillator(); const gain = context.createGain(); const panner = context.createPanner();
    panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse'; panner.refDistance = 2; panner.maxDistance = reach; setPoint(panner, ...point);
    const start = context.currentTime; oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start); oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
    gain.gain.setValueAtTime(.0001, start); gain.gain.linearRampToValueAtTime(level, start + .012); gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    oscillator.connect(gain).connect(panner).connect(master);
    track(oscillator, [gain, panner]);
    oscillator.start(start); oscillator.stop(start + duration + .02);
  }
  const every = (ms: number, run: () => void) => timers.push(setInterval(() => { if (!stopped && context.state !== 'closed') run(); }, ms));
  // Occasional voices of each place: birds over the city or garden, the onsen's bamboo knocker,
  // the park's ride bells.
  if (scene === 'bangkok' || scene === 'china-teahouse') every(scene === 'bangkok' ? 9700 : 6300, () => {
    const at: [number, number, number] = [-12 + Math.random() * 24, 5, -14 + Math.random() * 20];
    tone(at, 'sine', 2100 + Math.random() * 500, 3000, .02, .12, 40);
    setTimeout(() => tone(at, 'sine', 2600, 1900, .018, .16, 40), 160);
  });
  if (scene === 'japan-onsen') every(11000, () => { tone([13.6, .5, -3.6], 'triangle', 420, 260, .09, .22, 24); tone([13.6, .5, -3.6], 'square', 1300, 600, .015, .05, 24); });
  if (scene === 'hong-kong-park') every(7300, () => {
    const at: [number, number, number] = [-20 + Math.random() * 40, 2, -10 + Math.random() * 25];
    [0, 1, 2].forEach(i => setTimeout(() => tone(at, 'triangle', [784, 988, 1175][i], [784, 988, 1175][i] * .98, .025, .3, 45), i * 140));
  });
  if (scene === 'quy-nhon') birdTimer = setInterval(() => {
    if (stopped || context.state === 'closed') return;
    const oscillator = context.createOscillator(); const tone = context.createGain(); const panner = context.createPanner();
    panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse'; panner.refDistance = 2; panner.maxDistance = 48;
    const x = -8 + Math.random() * 20; setPoint(panner, x, 5, 15 - Math.random() * 18);
    const start = context.currentTime; oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(1700 + Math.random() * 280, start);
    oscillator.frequency.exponentialRampToValueAtTime(2550, start + .13); oscillator.frequency.exponentialRampToValueAtTime(1860, start + .28);
    tone.gain.setValueAtTime(0, start); tone.gain.linearRampToValueAtTime(.025, start + .06); tone.gain.exponentialRampToValueAtTime(.0001, start + .32);
    oscillator.connect(tone).connect(panner).connect(master);
    track(oscillator, [tone, panner]);
    oscillator.start(start); oscillator.stop(start + .34);
  }, 8400);
  const handle = (() => {
    if (stopped) return;
    stopped = true;
    recordingLoad.abort();
    clearInterval(birdTimer);
    timers.forEach(clearInterval);
    if (context.state === 'closed') return;
    master.gain.setTargetAtTime(0, context.currentTime, .05);
    sources.forEach(source => { try { source.stop(context.currentTime + .08); } catch {} });
    setTimeout(() => { void context.close(); }, 220);
  }) as Ambience;
  handle.update = (nextPosition, nextForward, waterDepth) => {
    if (stopped) return;
    if (listener.positionX) {
      listener.positionX.value = nextPosition[0]; listener.positionY.value = nextPosition[1] + 1.35; listener.positionZ.value = nextPosition[2];
      listener.forwardX.value = nextForward[0]; listener.forwardY.value = nextForward[1]; listener.forwardZ.value = nextForward[2];
      listener.upX.value = 0; listener.upY.value = 1; listener.upZ.value = 0;
    } else listener.setPosition(nextPosition[0], nextPosition[1] + 1.35, nextPosition[2]);
    if (ocean) {
      const shore = -5 + 2.5 * Math.sin(nextPosition[0] * .115) + 1.35 * Math.sin(nextPosition[0] * .24 + .8) - .8 * Math.cos(nextPosition[0] * .32);
      const near = Math.max(0, 1 - Math.abs(nextPosition[2] - shore) / 28);
      setPoint(ocean.panner, nextPosition[0], -1, shore);
      const immersed = Math.min(1, waterDepth / 1.1);
      ocean.gain.gain.setTargetAtTime(.08 + near * .48 - immersed * .17, context.currentTime, .32);
    }
    if (rain) rain.gain.gain.setTargetAtTime(.08, context.currentTime, .5);
  };
  function burst(point: [number, number, number], type: BiquadFilterType, frequency: number, level: number, duration: number, reach = 14) {
    const panner = context.createPanner(); panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse';
    panner.refDistance = 1; panner.maxDistance = reach; panner.rolloffFactor = 1.3; setPoint(panner, ...point);
    const filter = context.createBiquadFilter(); filter.type = type; filter.frequency.value = frequency;
    const gain = context.createGain(); const start = context.currentTime;
    gain.gain.setValueAtTime(.0001, start); gain.gain.linearRampToValueAtTime(level, start + .02); gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    const source = noise(duration + .02, type !== 'highpass'); source.loop = false;
    source.connect(filter).connect(gain).connect(panner).connect(master);
    track(source, [filter, gain, panner]);
    source.start(start); source.stop(start + duration);
  }
  // Short synthesized events for the newer places' actions and surfaces.
  const events: Partial<Record<WorldSound, (point: [number, number, number]) => void>> = {
    'footstep-stone': point => burst(point, 'bandpass', 1500, .06, .08),
    'footstep-snow': point => burst(point, 'lowpass', 900, .1, .17),
    bell: point => { tone(point, 'sine', 523, 520, .12, 2.6, 40); tone(point, 'sine', 1318, 1310, .04, 1.6, 40); },
    knock: point => tone(point, 'triangle', 380, 240, .1, .2, 20),
    pour: point => burst(point, 'bandpass', 2400, .07, 1.2, 8),
    bow: point => { tone(point, 'triangle', 220, 140, .08, .25, 16); burst(point, 'highpass', 3000, .04, .3, 16); },
    thud: point => { tone(point, 'sine', 140, 70, .12, .18, 30); burst(point, 'lowpass', 600, .08, .12, 30); },
    shutter: point => { burst(point, 'highpass', 4000, .06, .04, 6); setTimeout(() => burst(point, 'highpass', 3000, .05, .05, 6), 70); },
    rail: point => { tone(point, 'square', 95, 70, .05, .07, 12); setTimeout(() => tone(point, 'square', 90, 66, .045, .07, 12), 130); },
    'tunnel-in': point => burst(point, 'lowpass', 300, .2, 1.4, 40),
    'tunnel-out': point => burst(point, 'lowpass', 1200, .1, .9, 40),
    'ride-start': point => [0, 1].forEach(i => setTimeout(() => tone(point, 'square', 880, 870, .03, .25, 40), i * 320)),
    'ride-clank': point => tone(point, 'square', 160, 120, .04, .05, 24),
    cheer: point => burst(point, 'bandpass', 1100, .12, 1.4, 60),
  };
  handle.play = (kind, point) => {
    if (stopped || context.state === 'closed') return;
    const panner = context.createPanner(); panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse';
    panner.refDistance = 1; panner.maxDistance = 14; panner.rolloffFactor = 1.3; setPoint(panner, ...point);
    if (splashRecording && (kind === 'splash' || kind === 'swim' || kind === 'footstep-water')) {
      const sample = context.createBufferSource();
      sample.buffer = splashRecording;
      sample.playbackRate.value = (kind === 'splash' ? 1 : 1.28) * (.92 + Math.random() * .16);
      const level = context.createGain();
      level.gain.value = kind === 'splash' ? .9 : kind === 'swim' ? .32 : .42;
      sample.connect(level).connect(panner).connect(master);
      track(sample, [level, panner]);
      sample.start();
      return;
    }
    const voice = events[kind as keyof typeof events];
    if (voice) { voice(point); return; }
    const filter = context.createBiquadFilter();
    filter.type = kind === 'footstep-wood' || kind === 'hammock' ? 'bandpass' : 'lowpass';
    filter.frequency.value = kind === 'footstep-wood' ? 650 : kind === 'hammock' ? 410 : kind === 'sand-work' ? 1200 :
      kind === 'splash' || kind === 'swim' || kind === 'footstep-water' ? 1680 : 420;
    const gain = context.createGain(); const start = context.currentTime;
    const duration = kind === 'hammock' ? .29 : kind === 'sand-work' ? .25 : kind === 'splash' ? .35 : kind === 'swim' || kind === 'footstep-water' ? .23 : kind === 'bubble' ? .48 : .12;
    const level = kind === 'hammock' ? .13 : kind === 'sand-work' ? .11 : kind === 'bubble' ? .035 : kind === 'splash' ? .22 : kind === 'swim' ? .065 :
      kind === 'footstep-wood' ? .075 : kind === 'footstep-water' ? .10 : .09;
    gain.gain.setValueAtTime(.0001, start); gain.gain.linearRampToValueAtTime(level, start + .025); gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    if (kind === 'footstep-wood') {
      const osc = context.createOscillator(); osc.type = 'triangle'; osc.frequency.setValueAtTime(180, start); osc.frequency.exponentialRampToValueAtTime(75, start + duration);
      osc.connect(gain).connect(panner).connect(master);
      track(osc, [gain, panner, filter]);
      osc.start(start); osc.stop(start + duration);
    } else {
      const source = noise(duration + .02, true); source.loop = false;
      source.connect(filter).connect(gain).connect(panner).connect(master);
      track(source, [filter, gain, panner]);
      source.start(start); source.stop(start + duration);
    }
  };
  void context.resume().catch(() => {});
  return handle;
}
