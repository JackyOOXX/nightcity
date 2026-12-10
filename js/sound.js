// 音效：Web Audio API 即時合成，不使用任何外部音檔
const VOLS = [0.8, 0.3, 0];
let level = Math.min(2, Math.max(0, Number(localStorage.getItem('nc-sound') ?? 0)));
let ctx = null, master = null;

function tone(out, t, freq, dur, peak, type = 'sine', attack = 0.005) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
}

const SOUNDS = {
  road: (o, t) => tone(o, t, 520 + Math.random() * 60, 0.05, 0.12, 'triangle', 0.002),
  erase: (o, t) => tone(o, t, 240, 0.08, 0.18, 'square', 0.002),
  deliver: (o, t) => { const b = 660 * 2 ** (Math.floor(Math.random() * 5) * 2 / 12); tone(o, t, b, 0.18, 0.16); tone(o, t + 0.06, b * 1.5, 0.22, 0.1); },
  spawn: (o, t) => tone(o, t, 330, 0.25, 0.14, 'sine', 0.03),
  week: (o, t) => [392, 494, 587, 784].forEach((f, i) => tone(o, t + i * 0.09, f, 0.6, 0.16, 'triangle')),
  warn: (o, t) => { tone(o, t, 220, 0.15, 0.22, 'sawtooth'); tone(o, t + 0.2, 220, 0.15, 0.22, 'sawtooth'); },
  over: (o, t) => [523, 440, 349, 262].forEach((f, i) => tone(o, t + i * 0.22, f, 0.7, 0.2, 'triangle')),
  fail: (o, t) => tone(o, t, 150, 0.12, 0.2, 'square', 0.002),
};

export function unlock() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      master = ctx.createGain(); master.gain.value = VOLS[level];
      master.connect(comp); comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch { /* 不支援就安靜 */ }
}
const lastPlay = {};
export function play(name, minGap = 0.06) {
  if (!VOLS[level] || !ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  if (now - (lastPlay[name] ?? -1) < minGap) return;
  lastPlay[name] = now;
  try { SOUNDS[name](master, now + 0.01); } catch { /* */ }
}
export function cycle() {
  level = (level + 1) % VOLS.length;
  localStorage.setItem('nc-sound', String(level));
  if (master) master.gain.value = VOLS[level];
  unlock(); play('road', 0);
}
export const label = () => ['音效 大', '音效 小', '音效 關'][level];
