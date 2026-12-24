// WebAudio로 합성하는 짧은 소리들. 소리 파일은 쓰지 않는다.

const KEY = 'ysm-photo-muted';
let ac, muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch {}

export function unlock() {
  try {
    ac ??= new AudioContext();
    if (ac.state !== 'running') ac.resume().catch(() => {});   // 아이폰은 다른 앱에 다녀오면 'interrupted'가 된다
  } catch {}
}
// 소리가 실패해도 촬영은 멈추지 않는다
function play(sound) {
  if (muted) return;
  unlock();
  try { sound(ac.currentTime); } catch {}
}

function tone(freq, at, dur, vol, type = 'sine') {
  const osc = ac.createOscillator(), g = ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

function noise(at, dur, vol) {
  const buf = ac.createBuffer(1, ac.sampleRate * dur, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = ac.createBufferSource(), g = ac.createGain();
  src.buffer = buf;
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(g).connect(ac.destination);
  src.start(at);
}

export const tick = () => play(t => tone(880, t, 0.09, 0.16, 'triangle'));
export const shutter = () => play(t => { noise(t, 0.045, 0.28); noise(t + 0.075, 0.06, 0.22); });
// 저작권 있는 멜로디를 피해 단순히 오르는 높은 네 음만 울린다.
export const bells = () => play(t => [1174.7, 1396.9, 1568.0, 2093.0].forEach((f, i) => {
  tone(f, t + 0.02 + i * 0.13, 0.55, 0.11);
  tone(f * 2, t + 0.02 + i * 0.13, 0.3, 0.035);
}));

export function setMuted(on) {
  muted = on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch {}
}
export const isMuted = () => muted;
