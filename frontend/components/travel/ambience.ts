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
  if (scene !== 'quy-nhon') ambientNoise('wind', [0, 2, 0], 85, 'lowpass', scene === 'airport' ? 260 : 2600, .07);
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
