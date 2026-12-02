import type {SceneKey} from './catalog';

export function startAmbience(scene: SceneKey) {
  const context = new AudioContext();
  const bus = context.createGain();
  bus.gain.value = 0;
  bus.connect(context.destination);
  const now = context.currentTime;
  bus.gain.linearRampToValueAtTime(.16, now + .8);

  const length = context.sampleRate * 4;
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let smooth = 0;
  for (let i = 0; i < length; i++) {
    smooth = smooth * .97 + (Math.random() * 2 - 1) * .13;
    data[i] = scene === 'stay-home' ? smooth * .55 + (Math.random() * 2 - 1) * .22 : smooth;
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = scene === 'stay-home' ? 3100 : scene === 'airport' ? 185 : 750;
  source.connect(filter).connect(bus);
  source.start();
  const hum = context.createOscillator();
  const gain = context.createGain();
  hum.frequency.value = scene === 'quy-nhon' ? .24 : 52;
  gain.gain.value = scene === 'quy-nhon' ? .06 : .025;
  hum.connect(gain);
  if (scene === 'quy-nhon') gain.connect(bus.gain);
  else gain.connect(bus);
  hum.start();
  let birdTimer: ReturnType<typeof setInterval> | undefined;
  if (scene === 'quy-nhon') birdTimer = setInterval(() => {
    const bird = context.createOscillator();
    const voice = context.createGain();
    const start = context.currentTime;
    bird.frequency.setValueAtTime(1480, start);
    bird.frequency.exponentialRampToValueAtTime(2230, start + .12);
    bird.frequency.exponentialRampToValueAtTime(1670, start + .22);
    voice.gain.setValueAtTime(0, start);
    voice.gain.linearRampToValueAtTime(.018, start + .065);
    voice.gain.linearRampToValueAtTime(0, start + .23);
    bird.connect(voice).connect(bus);
    bird.start(start);
    bird.stop(start + .24);
  }, 5800);
  void context.resume().catch(() => {});
  return () => {
    clearInterval(birdTimer);
    if (context.state === 'closed') return;
    bus.gain.cancelScheduledValues(context.currentTime);
    bus.gain.setTargetAtTime(0, context.currentTime, .06);
    setTimeout(() => { void context.close(); }, 260);
  };
}
