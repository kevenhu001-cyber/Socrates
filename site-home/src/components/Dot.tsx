import { useRef } from "react";
import { clamp, damp, ez, lerp } from "../lib/engine";
import { useFrame, useSite } from "../lib/ui";
import { world, type Anchor } from "../lib/world";

const BASE = 60;

/**
 * 主角。整页只有这一个点：问号的点、句号、弦上的珠、山头的标记、
 * 补上漏洞的塞子、按住回忆的按钮，最后放大成白昼。
 * 它只负责「看起来」；真正可聚焦、可点击的按钮由各个章节在同一位置提供。
 */
export function Dot() {
  const { c } = useSite();
  const root = useRef<HTMLDivElement>(null);
  const disc = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const m = useRef({ x: 0, y: 0, vx: 0, vy: 0, r: 0, vr: 0, carry: false, cool: false, text: "", mode: "" });

  useFrame((dt) => {
    const s = m.current;
    const w = world;
    const st = w.stage;
    const i = Math.min(6, Math.floor(st));
    const f = st - i;
    const A = w.anchors[i]?.();
    if (!A || !root.current || !disc.current || !label.current) return;

    let base: Anchor = A;
    let hidden = false;
    let mode = "flow";
    if ((i === 5 && f > 0.0005) || (i === 6 && st < 6.9995)) {
      // 白昼就是点的内部，所以这时看不见它，除非有组件把它借走
      hidden = !w.override;
      mode = "day";
    } else if (st >= 6.9995) {
      base = w.anchors[7]?.() ?? A;
      mode = "end";
    } else if (f > 0) {
      const B = w.anchors[i + 1]?.();
      if (B) {
        const e = ez(f);
        // 走弧线，而不是直线
        const arc = Math.sin(e * Math.PI) * Math.min(90, Math.abs(B.x - A.x) * 0.16);
        base = {
          x: lerp(A.x, B.x, e),
          y: lerp(A.y, B.y, e) - arc,
          r: lerp(A.r, B.r, e),
          label: f < 0.35 ? A.label : f > 0.75 ? B.label : "",
          dy: lerp(A.dy ?? 0, B.dy ?? 0, e),
        };
      }
    }

    const lineY = base.y;
    if (base.dy) base = { ...base, y: base.y + base.dy };

    // 首屏：靠近时，点会吸到指针上；停下来，它自己回家
    const p = w.ptr;
    let goal = base;
    if (st < 0.22 && w.introT > 2.2 && p.mouse && p.active && !w.paused) {
      const d = Math.hypot(p.x - base.x, p.y - base.y);
      if (s.cool && d > base.r * 2.4) s.cool = false;
      if (!s.carry && !s.cool && d < base.r * 1.8) s.carry = true;
      if (s.carry && p.idle > 3.2) {
        s.carry = false;
        s.cool = true;
      }
      if (s.carry) {
        const over = (document.elementFromPoint(p.x, p.y) as Element | null)?.closest?.("a,button:not([data-dot])");
        goal = over ? { x: p.x, y: p.y, r: 18, label: "" } : { x: p.x, y: p.y, r: base.r * 1.08, label: base.label };
      }
    } else s.carry = false;
    if (w.override) {
      goal = w.override;
      if (s.r < 1) {
        s.x = goal.x;
        s.y = goal.y;
      }
    }

    // 开场：先在正中央，作为句号出现
    if (w.introT < 1.5) {
      const k = ez((w.introT - 0.42) / 0.95);
      const r0 = 11 * ez(w.introT / 0.35);
      s.x = lerp(w.w / 2, base.x, k);
      s.y = lerp(w.h / 2, base.y, k) - Math.sin(k * Math.PI) * w.h * 0.06;
      s.r = lerp(r0, base.r, ez((w.introT - 0.7) / 0.7));
      s.vx = s.vy = s.vr = 0;
    } else {
      const loose = s.carry || !!w.override || (mode === "day" && !hidden);
      if (mode !== s.mode && (mode === "end" || (s.mode === "day" && mode === "flow"))) {
        // 与画布里的圆无缝交接
        s.x = goal.x;
        s.y = goal.y;
        s.r = goal.r;
        s.vx = s.vy = s.vr = 0;
      }
      const n = Math.max(1, Math.ceil(dt / 0.009));
      const h = dt / n;
      const K = loose ? 260 : 420;
      const C = loose ? 24 : 34;
      for (let q = 0; q < n; q++) {
        s.vx += ((goal.x - s.x) * K - s.vx * C) * h;
        s.vy += ((goal.y - s.y) * K - s.vy * C) * h;
        s.x += s.vx * h;
        s.y += s.vy * h;
        const R = hidden ? 0 : goal.r;
        s.vr += ((R - s.r) * 240 - s.vr * 22) * h;
        s.r += s.vr * h;
      }
      if (hidden && f < 0.9 && i === 5) s.r = s.vr = 0;
    }
    s.mode = mode;

    const r = Math.max(0, s.r);
    const sp = Math.hypot(s.vx, s.vy);
    const k = clamp(sp / 5200, 0, 0.2);
    const a = sp > 40 ? Math.atan2(s.vy, s.vx) : 0;
    root.current.style.transform = `translate3d(${s.x}px,${s.y}px,0)`;
    disc.current.style.transform = `rotate(${a}rad) scale(${(r / BASE) * (1 + k)},${(r / BASE) * (1 - k)})`;

    const text = goal.label ?? "";
    const show = r > 25 && !!text && w.introT > 1.6;
    if (text && text !== s.text) {
      s.text = text;
      label.current.textContent = text;
    }
    const o = Number(label.current.style.opacity || 0);
    label.current.style.opacity = String(lerp(o, show ? 1 : 0, damp(show ? 9 : 22, dt)));

    w.dot.x = s.x;
    w.dot.y = s.y;
    w.dot.r = r;
    w.scene.dot = [...w.toWorld(s.x, s.y), 0];
    w.scene.dotR = Math.max(r, 5) * w.upp;
    w.scene.hole = [s.x, s.y, r];
    const lag = 0.075 * Math.min(1, 1600 / Math.max(sp, 1)) * w.upp;
    w.scene.dotV = [s.vx * lag, -s.vy * lag];
    const L = w.anchors[2]?.();
    w.scene.lineY = w.toWorld(0, st <= 2 || !L ? lineY : L.y)[1];
  }, 10);

  return (
    <div ref={root} aria-hidden className="pointer-events-none fixed left-0 top-0 z-40 mix-blend-difference">
      <div ref={disc} className="absolute -left-[60px] -top-[60px] size-[120px] rounded-full bg-moon" style={{ transform: "scale(0)" }} />
      <span
        ref={label}
        className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-[0.9375rem] font-medium text-black"
        style={{ opacity: 0 }}
      >
        {c.hero.ask}
      </span>
    </div>
  );
}
