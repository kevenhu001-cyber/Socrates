import Lenis from "lenis";
import { NODES } from "../content";
import { Engine, HALF, clamp, createScene, damp, ez, lerp } from "./engine";
import { NP, NQ, NT } from "./shaders";
import { playPluck } from "./sound";

/**
 * 世界的唯一状态源。滚动决定「阶段」：
 * 0 问号 · 1 点 · 2 线 · 3 面 · 4 体 · 5 时间 · 6 白昼 · 7 回到问号
 */
export interface Anchor {
  x: number;
  y: number;
  r: number;
  label?: string;
  /** 附着在弦上时的额外位移；弦本身的基线不受它影响 */
  dy?: number;
}
type FrameFn = (dt: number, t: number) => void;
interface Section {
  stage: number;
  el: HTMLElement;
  top: number;
  h: number;
}

/* 问号骨架：单位坐标，点在 (0, 0)，其余部分悬在它上方 */
function buildQuestion() {
  const raw: number[][] = [];
  const cx = 0;
  const cy = 0.62;
  const R = 0.6;
  const deg = Math.PI / 180;
  for (let a = 198; a >= -50; a -= 4) raw.push([cx + R * Math.cos(a * deg), cy + R * Math.sin(a * deg)]);
  const last = raw[raw.length - 1];
  const h = -142 * deg;
  const r2 = 0.42;
  const c2 = [last[0] - Math.sin(h) * r2, last[1] + Math.cos(h) * r2];
  for (let k = 1; k <= 10; k++) {
    const th = h + (52 * deg * k) / 10;
    raw.push([c2[0] + Math.sin(th) * r2, c2[1] - Math.cos(th) * r2]);
  }
  const e = raw[raw.length - 1];
  for (let k = 1; k <= 5; k++) raw.push([e[0], e[1] - (0.24 * k) / 5]);
  const end = raw[raw.length - 1];
  const dot = [end[0], end[1] - 0.37];
  // 按弧长均匀重采样
  const L = [0];
  for (let i = 1; i < raw.length; i++)
    L.push(L[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const out: [number, number, number][] = [];
  for (let i = 0; i < NQ; i++) {
    const s = i / (NQ - 1);
    const d = s * L[L.length - 1];
    let j = 0;
    while (j < L.length - 2 && L[j + 1] < d) j++;
    const f = (d - L[j]) / (L[j + 1] - L[j] || 1);
    out.push([
      lerp(raw[j][0], raw[j + 1][0], f) - dot[0],
      lerp(raw[j][1], raw[j + 1][1], f) - dot[1],
      0.34 * Math.cos(s * 3.6 + 0.2) * (1 - s * 0.55),
    ]);
  }
  return out;
}
const QUESTION = buildQuestion();
/** 单位问号从点心到最高处的高度，用于排版 */
export const Q_HEIGHT = 2;

class World {
  w = 1;
  h = 1;
  t = 0;
  scrollY = 0;
  raw = 0;
  stage = 0;
  /** 画面实际呈现的阶段。平时等于 stage；预览某个维度时会暂时离开它 */
  vis = 0;
  peek: number | null = null;
  private peeking = false;
  hold = new Array<number>(8).fill(0);
  reduced = false;
  coarse = false;
  portrait = false;
  scene = createScene();
  engine: Engine | null = null;
  lenis: Lenis | null = null;
  ptr = { x: -999, y: -999, nx: 0, ny: 0, speed: 0, active: false, mouse: false, idle: 0 };
  anchors: ((() => Anchor) | undefined)[] = [];
  /** 某个组件临时借走这个点（例如笔记列表） */
  override: Anchor | null = null;
  /** 点此刻在屏幕上的位置 */
  dot = { x: 0, y: 0, r: 0 };
  introT = 0;
  introDone = false;
  paused = false;
  nodePos: [number, number][] = [];

  private sections: Section[] = [];
  private subs: { fn: FrameFn; o: number }[] = [];
  private rafId = 0;
  private last = 0;
  private soft = new Float32Array(NQ * 3);
  private lastPush = 0;
  private yawQ = 0;
  private pitchQ = 0;
  private lineSide = 0;
  private lineHeld = false;
  private pluckAt = 0;
  private beat = 0;

  /* —— 注册 —— */
  onFrame(fn: FrameFn, order = 0) {
    const s = { fn, o: order };
    this.subs.push(s);
    this.subs.sort((a, b) => a.o - b.o);
    return () => {
      this.subs = this.subs.filter((x) => x !== s);
    };
  }
  section(stage: number, el: HTMLElement) {
    this.sections.push({ stage, el, top: 0, h: 0 });
    this.measure();
    return () => {
      this.sections = this.sections.filter((s) => s.el !== el);
    };
  }
  measure = () => {
    const y = window.scrollY;
    for (const s of this.sections) {
      const b = s.el.getBoundingClientRect();
      s.top = b.top + y;
      s.h = b.height;
    }
    this.sections.sort((a, b) => a.top - b.top);
  };

  /* —— 单位换算（相机正对 z = 0 平面时） —— */
  get upp() {
    return (2 * HALF) / this.h;
  }
  toWorld(x: number, y: number): [number, number] {
    return [(x - this.w / 2) * this.upp, (this.h / 2 - y) * this.upp];
  }
  get viewW() {
    return 2 * HALF * (this.w / this.h);
  }

  /* —— 生命周期 —— */
  start(canvas: HTMLCanvasElement) {
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.coarse = matchMedia("(hover: none), (pointer: coarse)").matches;
    try {
      this.engine = new Engine(canvas);
    } catch (e) {
      console.warn("[world]", e);
      document.documentElement.classList.add("no-gl");
    }
    if (!this.reduced) {
      this.lenis = new Lenis({ autoRaf: false, lerp: 0.11, wheelMultiplier: 0.95 });
    }
    this.resize();
    const skip = this.reduced || window.scrollY > this.h * 0.4 || !!location.hash;
    this.introT = skip ? 99 : 0;
    // 直接带着 #plans 之类的锚点打开时，内容挂载后再跳过去
    const target = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null;
    if (target) requestAnimationFrame(() => window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY));

    const move = (e: PointerEvent) => {
      this.ptr.mouse = e.pointerType === "mouse";
      const dx = e.clientX - this.ptr.x;
      const dy = e.clientY - this.ptr.y;
      if (this.ptr.active) this.ptr.speed = Math.min(1, this.ptr.speed + Math.hypot(dx, dy) / 260);
      this.ptr.x = e.clientX;
      this.ptr.y = e.clientY;
      this.ptr.active = true;
      this.ptr.idle = 0;
    };
    const leave = () => {
      this.ptr.active = false;
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") this.ptr.active = false;
    };
    const vis = () => {
      this.last = 0;
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", move, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    window.addEventListener("pointercancel", up, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("resize", this.resize);
    document.addEventListener("visibilitychange", vis);
    const ro = new ResizeObserver(this.measure);
    ro.observe(document.body);
    this.rafId = requestAnimationFrame(this.tick);
    return () => {
      cancelAnimationFrame(this.rafId);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("resize", this.resize);
      document.removeEventListener("visibilitychange", vis);
      ro.disconnect();
      this.lenis?.destroy();
      this.lenis = null;
      this.engine = null;
      this.last = 0;
    };
  }

  resize = () => {
    this.w = document.documentElement.clientWidth;
    this.h = window.innerHeight;
    // 与 CSS 里的 wide / tall 断点保持一致
    this.portrait = this.w < 768 || this.w / this.h < 0.8;
    this.engine?.resize(this.w, this.h);
    // 地图节点按窗口比例摆放
    const sx = Math.min(3.5, this.viewW * 0.39);
    this.nodePos = NODES.map((n) => [n.x * sx, n.y]);
    this.nodePos.forEach(([x, z], i) => {
      this.scene.nodes[i * 4] = x;
      this.scene.nodes[i * 4 + 1] = z;
      this.scene.nodes[i * 4 + 2] = NODES[i].a;
    });
    this.engine?.setNodes(this.nodePos);
    this.measure();
  };

  scrollTo(target: HTMLElement | number, offset = 0) {
    if (this.lenis) this.lenis.scrollTo(target, { offset, duration: 1.9, easing: ez });
    else if (typeof target === "number") window.scrollTo({ top: target });
    else window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY + offset });
  }
  /** 跳到某一维度的正中 */
  goStage(stage: number) {
    const s = this.sections.find((x) => x.stage === stage);
    if (s) this.scrollTo(s.top + (stage === 0 ? 0 : Math.max(0, s.h - this.h) * 0.12));
  }
  lock(on: boolean) {
    this.paused = on;
    if (on) this.lenis?.stop();
    else this.lenis?.start();
    document.documentElement.style.overflow = on ? "hidden" : "";
  }

  private readStage() {
    const y = this.scrollY;
    const s = this.sections;
    let raw = s.length ? s[0].stage : 0;
    for (let i = 0; i < s.length; i++) {
      const a = s[i];
      const len = Math.max(0, a.h - this.h);
      const end = a.top + len;
      this.hold[a.stage] = len > 1 ? clamp((y - a.top) / len) : y >= a.top ? 1 : 0;
      const n = s[i + 1];
      if (y >= a.top && (y <= end || !n)) raw = a.stage;
      else if (n && y > end && y < n.top) raw = a.stage + ((y - end) / (n.top - end)) * (n.stage - a.stage);
    }
    return raw;
  }

  /* —— 琴弦 —— */
  pluck(worldX: number, amp: number) {
    const p = this.scene.plucks;
    p.copyWithin(4, 0, (NP - 1) * 4);
    p.set([worldX, amp, 0, 0], 0);
    playPluck(clamp(worldX / this.viewW + 0.5), Math.min(1, Math.abs(amp) * 3));
  }
  /** 一道从点出发、沿问号向上跑的脉冲 */
  pulse(amp: number) {
    const p = this.scene.plucks;
    p.copyWithin(4, 0, (NP - 1) * 4);
    p.set([0, amp, 0, 1], 0);
  }
  /** 从某个位置向外荡开一圈 */
  wave(x: number, y: number, z: number) {
    this.scene.wave = [x, y, z, 0];
  }
  /** 弦在某处的位移（与着色器一致） */
  stringAt(x: number) {
    const s = this.scene;
    let y = 0.02 * Math.sin(x * 0.9 + s.t * 0.7) + 0.012 * Math.sin(x * 2.1 - s.t * 1.1);
    for (let i = 0; i < NP; i++) {
      const [x0, amp, age] = [s.plucks[i * 4], s.plucks[i * 4 + 1], s.plucks[i * 4 + 2]];
      if (!amp || s.plucks[i * 4 + 3]) continue;
      const d = Math.hypot(x - x0, 0.173);
      y += amp * Math.exp(-age * 1.45) * Math.exp((-d * d) / (0.3 + age * 8)) * Math.cos(d * 3.1 - age * 19);
    }
    return y + s.hold[1] * s.hold[2] * Math.exp(-Math.abs(x - s.hold[0]) * 1.05);
  }
  private playString(dt: number) {
    const s = this.scene;
    for (let i = 0; i < NP; i++) s.plucks[i * 4 + 2] += dt;
    s.wave[3] += dt;
    // 问号的心跳
    const open = this.stage < 0.12 || this.stage > 6.98;
    if (open && !this.paused && !this.reduced && this.introT > 3 && this.t - this.beat > 3.6) {
      this.beat = this.t;
      this.pulse(0.8);
    }
    if (Math.abs(this.stage - 2) > 0.35 || !this.ptr.active) {
      s.hold[2] *= Math.exp(-dt * 12);
      this.lineHeld = false;
      this.lineSide = 0;
      return;
    }
    const [wx, wy] = this.toWorld(this.ptr.x, this.ptr.y);
    const dy = wy - s.lineY;
    const side = Math.sign(dy) || 1;
    const reach = 0.36;
    if (this.lineSide && side !== this.lineSide && !this.lineHeld && Math.abs(dy) < 1.4) {
      this.lineHeld = true;
      s.hold[0] = wx;
    }
    if (this.lineHeld) {
      if (Math.abs(dy) < reach) {
        s.hold[0] = lerp(s.hold[0], wx, damp(16, dt));
        s.hold[1] = dy;
        s.hold[2] = 1;
      } else {
        this.lineHeld = false;
        s.hold[2] = 0;
        if (this.t - this.pluckAt > 0.06) this.pluck(wx, clamp(dy, -0.3, 0.3));
        this.pluckAt = this.t;
      }
    } else s.hold[2] *= Math.exp(-dt * 14);
    this.lineSide = side;
  }

  /* —— 每帧 —— */
  private tick = (ms: number) => {
    this.rafId = requestAnimationFrame(this.tick);
    if (document.hidden) return;
    const now = ms / 1000;
    const real = this.last ? now - this.last : 0.016;
    const dt = Math.min(real, 0.1);
    this.last = now;
    this.lenis?.raf(ms);

    const s = this.scene;
    this.t += dt * (this.reduced ? 0.2 : 1);
    s.t = this.t;
    // 开场按真实时间推进，慢机器上也不会变成慢动作
    this.introT += Math.min(real, 0.3);
    if (this.engine && !this.engine.ready) {
      try {
        // 着色器还在编译：点停在正中央，它自己就是加载状态
        if (!this.engine.poll() && this.introT < 90) this.introT = Math.min(this.introT, 0.36);
      } catch (e) {
        console.warn("[world]", e);
        this.engine = null;
        document.documentElement.classList.add("no-gl");
      }
    }
    this.scrollY = window.scrollY;
    this.raw = this.readStage();
    const gap = this.raw - this.stage;
    this.stage = Math.abs(gap) < 0.0004 || this.reduced ? this.raw : this.stage + gap * damp(8, dt);
    if (this.peek !== null) {
      this.peeking = true;
      // 已经滚动到了被预览的维度，直接交接
      if (Math.abs(this.stage - this.peek) < 0.04) {
        this.peek = null;
        this.peeking = false;
      }
    }
    if (this.peeking) {
      const to = this.peek ?? this.stage;
      const step = clamp((to - this.vis) * damp(5.5, dt), -4.6 * dt, 4.6 * dt);
      this.vis += step;
      if (this.peek === null && Math.abs(this.vis - this.stage) < 0.015) this.peeking = false;
    }
    if (!this.peeking) this.vis = this.stage;
    s.stage = this.vis;

    s.intro = ez((this.introT - 0.5) / 1.9);
    if (!this.introDone && this.introT > 0.72) {
      this.introDone = true;
      document.documentElement.classList.add("is-in");
    }

    // 指针尾迹
    const p = this.ptr;
    p.idle += dt;
    p.speed *= Math.exp(-dt * 3.2);
    p.nx = (p.x / this.w) * 2 - 1;
    p.ny = 1 - (p.y / this.h) * 2;
    const tr = s.trail;
    if (this.t - this.lastPush > 0.05 && p.active) {
      tr.copyWithin(4, 0, (NT - 1) * 4);
      this.lastPush = this.t;
    }
    for (let i = 1; i < NT; i++) {
      tr[i * 4 + 2] *= Math.exp(-dt * 2.6);
      tr[i * 4 + 3] += dt * 0.09;
    }
    tr[0] = p.nx;
    tr[1] = p.ny;
    tr[2] = lerp(tr[2], p.active && !this.paused ? 0.16 + p.speed * 0.84 : 0, damp(10, dt));
    tr[3] = 0.15 + p.speed * 0.07;
    const k = damp(3, dt);
    s.pan[0] += ((p.active ? p.nx : 0) - s.pan[0]) * k;
    s.pan[1] += ((p.active ? p.ny : 0) - s.pan[1]) * k;

    this.engine?.camera(s);
    this.playString(dt);
    for (const f of this.subs) f.fn(dt, this.t);
    this.updateQuestion(dt);
    this.updateSun();
    this.engine?.render(s);
    if (this.introT > 2.6) this.engine?.tune(real);
  };

  /** 首屏问号的摆放：点心位置与缩放 */
  heroQ() {
    if (this.portrait) {
      const s = Math.min((this.viewW * 0.7) / 1.5, (HALF * 0.76) / Q_HEIGHT);
      return { x: this.viewW * 0.03, y: HALF * 0.045, s };
    }
    const s = Math.min((HALF * 1.4) / Q_HEIGHT, (this.viewW * 0.42) / 1.5);
    return { x: this.viewW * 0.18, y: -HALF * 0.665, s };
  }
  finaleQ() {
    const a = this.anchors[7]?.();
    if (!a) return { x: 0, y: 0, s: 1 };
    const [x, y] = this.toWorld(a.x, a.y);
    const s = this.portrait ? Math.min((this.viewW * 0.72) / 1.5, 1.12) : (HALF * 1.3) / Q_HEIGHT;
    return { x, y, s };
  }

  private updateQuestion(dt: number) {
    const st = this.stage;
    if (this.vis > 1.02 && this.vis < 5.98) return;
    const s = this.scene;
    const q = st > 5 ? this.finaleQ() : this.heroQ();
    const home = [q.x, q.y];
    const at = this.toWorld(this.dot.x, this.dot.y);
    const free = st < 0.6 ? 1 : 0;
    const dx = clamp(at[0] - home[0], -4, 4) * free;
    const dy = clamp(at[1] - home[1], -4, 4) * free;
    this.yawQ = lerp(this.yawQ, s.pan[0] * 0.3 + Math.sin(this.t * 0.23) * 0.2, damp(3, dt));
    this.pitchQ = lerp(this.pitchQ, -s.pan[1] * 0.14 + Math.sin(this.t * 0.31) * 0.06, damp(3, dt));
    const cy = Math.cos(this.yawQ);
    const sy = Math.sin(this.yawQ);
    const cp = Math.cos(this.pitchQ);
    const sp = Math.sin(this.pitchQ);
    for (let i = 0; i < NQ; i++) {
      const f = i / (NQ - 1);
      const w = Math.pow(f, 3.2) * 0.34;
      const kk = damp(2.5 + f * 9, dt);
      this.soft[i * 3] += (dx * w - this.soft[i * 3]) * kk;
      this.soft[i * 3 + 1] += (dy * w - this.soft[i * 3 + 1]) * kk;
      const [x, y, z] = QUESTION[i];
      const x1 = x * cy + z * sy;
      const z1 = -x * sy + z * cy;
      s.q[i * 3] = q.x + x1 * q.s + this.soft[i * 3];
      s.q[i * 3 + 1] = q.y + (y * cp - z1 * sp) * q.s + this.soft[i * 3 + 1];
      s.q[i * 3 + 2] = (y * sp * 0.4 + z1 * cp) * q.s;
    }
    s.qw = q.s * 0.4;
  }

  /** 白点 ⇄ 白昼 */
  private updateSun() {
    const s = this.scene;
    const st = this.stage;
    if (st <= 5.0005 || st >= 6.9995) {
      s.sun[2] = 0;
      return;
    }
    const { w, h } = this;
    const Rm = 2.3 * Math.max(w, h);
    const sag = (w * w) / (8 * Rm) + 90;
    if (st <= 6) {
      const e = st - 5;
      const a = this.anchors[5]?.() ?? { x: w / 2, y: h * 0.84, r: 44 };
      const R = a.r * Math.pow(Rm / a.r, ez(e / 0.62));
      const top = lerp(lerp(a.y - a.r, h * 0.76, ez(e / 0.5)), -sag, ez((e - 0.46) / 0.52));
      s.sun = [lerp(a.x, w / 2, ez(e / 0.4)), top + R, R];
    } else {
      const e = st - 6;
      const b = this.anchors[7]?.() ?? { x: w / 2, y: h / 2, r: 36 };
      // 用终章停稳后的位置来瞄准，而不是它正在滚动中的位置
      const rest = this.sections.find((x) => x.stage === 7);
      const by = b.y - Math.max(0, (rest?.top ?? 0) - this.scrollY);
      const R = b.r * Math.pow(Rm / b.r, 1 - ez((e - 0.24) / 0.76));
      const bottom = lerp(lerp(h + sag, h * 0.52, ez(e / 0.62)), by + b.r, ez((e - 0.5) / 0.5));
      s.sun = [lerp(w / 2, b.x, ez((e - 0.4) / 0.6)), bottom - R, R];
    }
  }

  /** 白昼是否覆盖了大部分画面 */
  get isDay() {
    return this.stage > 5.8 && this.stage < 6.35;
  }
}

export const world = new World();
if (typeof window !== "undefined") (window as unknown as { __world: World }).__world = world;
