// WebAudio로 합성하는 짧은 소리들. 소리 파일은 쓰지 않는다.

const KEY = 'ysm-photo-muted';
let ctx = null;
let muted = readMuted();

function readMuted() {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

function ensure() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') {
      const p = ctx.resume();
      if (p && p.catch) p.catch(() => {});
    }
    return ctx;
  } catch {
    return null;
  }
}

function tone(ac, freq, at, dur, vol, type = 'sine') {
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

function noise(ac, at, dur, vol) {
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  const g = ac.createGain();
  src.buffer = buf;
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(g).connect(ac.destination);
  src.start(at);
  src.stop(at + dur + 0.01);
}

function ready() {
  if (muted) return null;
  return ensure();
}

export function unlock() {
  ensure();
}

export function tick() {
  const ac = ready();
  if (!ac) return;
  try { tone(ac, 880, ac.currentTime, 0.09, 0.16, 'triangle'); } catch {}
}

export function shutter() {
  const ac = ready();
  if (!ac) return;
  try {
    const t = ac.currentTime;
    noise(ac, t, 0.045, 0.28);
    noise(ac, t + 0.075, 0.06, 0.22);
  } catch {}
}

export function bells() {
  const ac = ready();
  if (!ac) return;
  try {
    const t = ac.currentTime + 0.02;
    // 저작권 있는 멜로디를 피해 단순히 오르는 높은 네 음만 울린다.
    const notes = [1174.7, 1396.9, 1568.0, 2093.0];
    notes.forEach((f, i) => {
      const at = t + i * 0.13;
      tone(ac, f, at, 0.55, 0.11, 'sine');
      tone(ac, f * 2, at, 0.3, 0.035, 'sine');
    });
  } catch {}
}

export function setMuted(b) {
  muted = !!b;
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch {}
}

export function isMuted() {
  return muted;
}
