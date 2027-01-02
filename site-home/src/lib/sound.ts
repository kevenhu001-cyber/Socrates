/** 弦的声音：Karplus–Strong 拨弦合成。默认关闭，由访客打开。 */
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let enabled = false;

const SCALE = [146.83, 174.61, 196, 220, 261.63, 293.66, 349.23, 392, 440, 523.25];

export function setSound(on: boolean) {
  enabled = on;
  if (!on) return;
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = 0.5;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.31;
    const fb = ctx.createGain();
    fb.gain.value = 0.34;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1800;
    out.connect(ctx.destination);
    out.connect(delay);
    delay.connect(lp).connect(fb).connect(delay);
    lp.connect(ctx.destination);
  }
  void ctx.resume();
  playPluck(0.5, 0.6);
}

export function playPluck(x: number, amp: number) {
  if (!enabled || !ctx || !out) return;
  const f = SCALE[Math.min(SCALE.length - 1, Math.floor(x * SCALE.length))];
  const sr = ctx.sampleRate;
  const n = Math.round(sr / f);
  const len = Math.floor(sr * 2.2);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    prev = prev * 0.45 + (Math.random() * 2 - 1) * 0.55;
    d[i] = prev;
  }
  for (let i = n; i < len; i++) d[i] = (d[i - n] + d[Math.max(0, i - n - 1)]) * 0.4985;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = 0.12 + 0.5 * amp;
  g.gain.setTargetAtTime(0, ctx.currentTime + 1.5, 0.25);
  src.connect(g).connect(out);
  src.start();
}

export function playTick(x = 0.5) {
  if (!enabled || !ctx || !out) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = "sine";
  o.frequency.value = SCALE[Math.min(SCALE.length - 1, Math.floor(x * SCALE.length))] * 2;
  g.gain.setValueAtTime(0.09, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
  o.connect(g).connect(out);
  o.start();
  o.stop(ctx.currentTime + 0.55);
}
