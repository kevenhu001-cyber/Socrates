import { useEffect, useRef, useState } from "react";
import { LINKS, NODES, NODE_PATH, type NodeId } from "../content";
import { PLANE_Y, clamp, damp, ez, lerp, terrain } from "../lib/engine";
import { playPluck, playTick } from "../lib/sound";
import { Lines, Rise, useFrame, useLatest, usePin, useSite } from "../lib/ui";
import { world } from "../lib/world";
import { cn } from "../utils/cn";

const TAU = Math.PI * 2;

/** 2D：概念是山头，问题是山与山之间的路 */
export function PlaneSection() {
  const { c } = useSite();
  const t = c.plane;
  const [ref, box] = usePin<HTMLElement>(3);
  const tags = useRef<(HTMLButtonElement | null)[]>([]);
  const [id, setId] = useState<NodeId>("core");
  const cur = useLatest(id);
  const until = useRef(0);
  const at = useRef<[number, number]>([0, -0.5]);
  const heat = useRef(NODES.map(() => 0));

  const ring = (n: NodeId) => {
    const p = world.nodePos[NODES.findIndex((x) => x.id === n)];
    if (p) world.wave(p[0], PLANE_Y + terrain(world.scene, p[0], p[1]), p[1]);
  };
  const pick = (n: NodeId, secs = 6) => {
    until.current = world.t + secs;
    if (n !== cur.current) {
      setId(n);
      ring(n);
      playTick((NODES.findIndex((x) => x.id === n) + 1) / 13);
    }
  };

  useEffect(() => {
    world.anchors[3] = () => {
      const [x, z] = at.current;
      const p = world.engine?.project(x, PLANE_Y + terrain(world.scene, x, z) + 0.07, z);
      return { x: p?.x ?? world.w / 2, y: p?.y ?? world.h / 2, r: 9 };
    };
  }, []);

  useFrame((dt) => {
    const st = world.vis;
    const s = world.scene;
    const on = 1 - clamp(Math.abs(st - 3) * 2.4);
    s.linkShow = clamp((st - 2.6) / 0.42);
    if (Math.abs(st - 3) > 1.02) return;

    const i = Math.min(NODE_PATH.length - 1, Math.floor(world.hold[3] * NODE_PATH.length));
    if (world.t > until.current && NODE_PATH[i] !== cur.current) {
      setId(NODE_PATH[i]);
      if (on > 0.9) ring(NODE_PATH[i]);
    }

    const k = damp(5, dt);
    const active = NODES.findIndex((n) => n.id === cur.current);
    NODES.forEach((n, j) => {
      heat.current[j] = lerp(heat.current[j], j === active ? 1 : 0, k);
      s.nodes[j * 4 + 2] = n.a * (1 + 0.26 * heat.current[j]);
      s.nodes[j * 4 + 3] = heat.current[j] * 0.92 * on;
    });
    LINKS.forEach(([a, b], j) => {
      s.linkAct[j] = lerp(s.linkAct[j], a === cur.current || b === cur.current ? 1 : 0, k);
    });

    const target = world.nodePos[active];
    if (target) {
      const kk = world.reduced ? 1 : damp(4.6, dt);
      at.current = [lerp(at.current[0], target[0], kk), lerp(at.current[1], target[1], kk)];
    }

    const g = world.ptr.active && on > 0.5 ? world.engine?.ground(world.ptr.x, world.ptr.y) : null;
    if (g) {
      const gk = s.gnd[2] < 0.02 ? 1 : damp(10, dt);
      s.gnd[0] = lerp(s.gnd[0], g[0], gk);
      s.gnd[1] = lerp(s.gnd[1], g[1], gk);
    }
    s.gnd[2] = lerp(s.gnd[2], g ? 0.2 : 0, damp(5, dt));

    const top = box.current?.getBoundingClientRect().top ?? 0;
    tags.current.forEach((el, j) => {
      if (!el || !world.engine) return;
      const [x, z] = world.nodePos[j];
      const p = world.engine.project(x, PLANE_Y + terrain(s, x, z) + 0.05, z);
      el.style.transform = `translate3d(${p.x}px,${p.y - top}px,0) translate(-50%,-100%)`;
      el.style.opacity = String(on * (j === active ? 1 : 0.72));
    });
  });

  const [name, why] = t.nodes[id];
  const linked = LINKS.filter(([a, b]) => a === id || b === id).map(([a, b]) => (a === id ? b : a));

  return (
    <section ref={ref} className="relative h-[290svh]">
      <div ref={box} className="sticky top-0 h-svh overflow-clip">
        {NODES.map((n, j) => (
          <button
            key={n.id}
            ref={(el) => {
              tags.current[j] = el;
            }}
            type="button"
            onPointerEnter={() => pick(n.id)}
            onFocus={() => pick(n.id)}
            onClick={() => pick(n.id, 12)}
            aria-pressed={n.id === id}
            className={cn(
              "absolute left-0 top-0 whitespace-nowrap px-3 pb-5 pt-2 text-[0.875rem] leading-none opacity-0 transition-[font-size,color] duration-500",
              n.id === id ? "text-[1.125rem] text-white" : "text-moon",
              j > 6 && n.id !== id && "tall:sr-only",
            )}
          >
            {t.nodes[n.id][0]}
          </button>
        ))}

        <div className="gut pointer-events-none absolute inset-x-0 top-[11svh] wide:flex wide:items-start wide:justify-between wide:gap-16">
          <Lines lines={t.title} className="t-title" />
          <Rise delay={250} className="mt-4 max-w-[24em] text-[1.0625rem] leading-[1.75] text-moon/75 wide:mr-[13vw] wide:mt-2">
            <p>{t.body}</p>
          </Rise>
        </div>

        <div className="gut pointer-events-none absolute inset-x-0 bottom-8 flex items-end justify-between gap-10">
          <div className="max-w-[27em]" aria-live="polite">
            <p key={id} className="swap">
              <span className="block text-[1.5rem] leading-tight wide:text-[1.875rem]">{name}</span>
              <span className="mt-3 block text-[1rem] leading-[1.7] text-moon/80">{why}</span>
            </p>
          </div>
          <div className="hidden max-w-[24em] text-right text-[0.9375rem] leading-[1.8] text-moon/65 wide:block wide:mr-[7vw] lg:mr-0">
            <p>
              {t.linked}{" "}
              <span className="text-moon">{linked.map((l) => t.nodes[l][0]).join(c.nav.langLabel === "EN" ? "、" : ", ")}</span>
            </p>
            <p className="hoverable">{t.hint}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* 列主序 3×3 */
const rx = (a: number) => [1, 0, 0, 0, Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a)];
const ry = (a: number) => [Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)];
const mul = (A: number[], B: number[]) => {
  const o = new Array<number>(9).fill(0);
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) o[j * 3 + i] += A[k * 3 + i] * B[j * 3 + k];
  return o;
};

const GAPS = [
  { u: 0.3, v: -0.042, r: 0.062 },
  { u: 0.71, v: -0.03, r: 0.056 },
];

/** 3D：转到背面，找到漏洞，把它补上 */
export function BodySection() {
  const { c } = useSite();
  const t = c.body;
  const [ref, box] = usePin<HTMLElement>(4);
  const fill = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState<"seek" | "found" | "done">("seek");
  const [g, setG] = useState(0);
  const ph = useLatest(phase);
  const gi = useLatest(g);
  const lab = useLatest(t.fill);
  const m = useRef({
    yaw: 0,
    pitch: 0,
    vy: 0,
    vp: 0,
    drag: false,
    px: 0,
    py: 0,
    open: 0,
    face: -1,
    spin: 0,
    x: 0,
    y: 0,
    r: 8,
    gx: 0,
    gy: 0,
    at: [0, 0, 0],
  });

  useEffect(() => {
    world.anchors[4] = () => {
      const s = m.current;
      return { x: s.x, y: s.y, r: s.r, label: ph.current === "found" ? lab.current : "" };
    };
  }, [ph, lab]);

  useFrame((dt, time) => {
    const st = world.vis;
    const s = m.current;
    const sc = world.scene;
    if (st < 2.9 || st > 6.1) return;

    if (!s.drag) {
      s.yaw += s.vy;
      s.pitch += s.vp;
      s.vy *= Math.exp(-dt * 2.6);
      s.vp *= Math.exp(-dt * 4);
      s.pitch *= Math.exp(-dt * 0.8);
    }
    const late = ez((st - 4.05) / 0.9);
    s.spin += dt * 0.12 * late;

    const gap = GAPS[gi.current];
    const be = TAU * (gap.u - 0.5);
    const be0 = TAU * (GAPS[0].u - 0.5);
    const k = ez((st - 3.2) / 0.76);
    const yaw = be0 + 0.55 + ez(world.hold[4] / 0.82) * 2.35 + s.yaw + s.spin;
    const tilt = lerp(0.52 + clamp(s.pitch, -0.7, 0.7), 0.98, late);
    const M = mul(rx(tilt * k), mul(ry(yaw * k), rx((-Math.PI / 2) * k)));
    sc.rot = new Float32Array(M);

    const P = world.portrait;
    const S3 = P ? 0.5 * Math.min(1, world.h / 820) : Math.min(0.84, world.viewW * 0.115);
    const S4 = P ? 0.55 : 1.02;
    sc.tor = [lerp(P ? 0 : world.viewW * 0.145, 0, late), lerp(P ? -0.16 : 0.05, P ? -0.3 : 0.08, late), lerp(S3, S4, late)];

    // 漏洞朝向：1 表示正对镜头
    const R = 2.414 * sc.tor[2];
    const V = TAU * gap.v + Math.PI / 2;
    const kv = Math.SQRT1_2 / (1 - Math.SQRT1_2 * Math.sin(V));
    const L = [Math.sin(be) * kv, Math.cos(be) * kv, Math.cos(V) * kv];
    const N = [L[0] - Math.sin(be) * Math.SQRT2, L[1] - Math.cos(be) * Math.SQRT2, L[2]];
    const to = (p: number[], i: number) => M[i] * p[0] + M[3 + i] * p[1] + M[6 + i] * p[2];
    const gx = to(L, 0) * sc.tor[2];
    const gy = to(L, 1) * sc.tor[2];
    const gz = to(L, 2) * sc.tor[2];
    s.face = to(N, 2);
    const near = Math.abs(world.stage - 4) < 0.25;
    s.open = lerp(s.open, ph.current === "done" ? 0 : 1, damp(ph.current === "done" ? 3.4 : 2.4, dt));
    sc.gap = [gap.u, gap.v, gap.r, s.open];

    if (near && ph.current === "seek" && s.face > 0.68) {
      setPhase("found");
      playPluck(0.7, 0.5);
    }
    const p = world.engine?.project(gx + sc.tor[0], gy + sc.tor[1], gz);
    s.at = [gx + sc.tor[0], gy + sc.tor[1], gz];
    s.gx = p?.x ?? 0;
    s.gy = p?.y ?? 0;

    // 平时，点像卫星一样绕着它转
    const a = time * 0.5;
    const orb = world.engine?.project(
      sc.tor[0] + Math.cos(a) * R * 1.22,
      sc.tor[1] + Math.sin(a) * R * 0.42 + Math.cos(a) * 0.25,
      Math.sin(a) * -R,
    );
    const hit = ph.current === "found" && s.face > 0.2;
    const kk = damp(hit ? 7 : 4.5, dt);
    const tx = hit ? s.gx : (orb?.x ?? 0);
    const ty = hit ? s.gy : (orb?.y ?? 0);
    if (st < 3.4) {
      s.x = tx;
      s.y = ty;
    }
    s.x = lerp(s.x, tx, kk);
    s.y = lerp(s.y, ty, kk);
    s.r = lerp(s.r, hit ? 34 : 8, kk);
    if (fill.current) {
      const top = box.current?.getBoundingClientRect().top ?? 0;
      fill.current.style.transform = `translate3d(${s.gx - 44}px,${s.gy - top - 44}px,0)`;
      fill.current.style.visibility = hit ? "visible" : "hidden";
    }
  });

  const q = t.gaps[g];
  return (
    <section ref={ref} className="relative h-[290svh]">
      <div
        ref={box}
        className="sticky top-0 h-svh cursor-grab touch-pan-y select-none overflow-clip active:cursor-grabbing"
        onPointerDown={(e) => {
          if ((e.target as Element).closest("button,a")) return;
          m.current.drag = true;
          m.current.px = e.clientX;
          m.current.py = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const s = m.current;
          if (!s.drag) return;
          s.vy = (e.clientX - s.px) * 0.0062;
          s.vp = (e.clientY - s.py) * 0.003;
          s.yaw += s.vy;
          s.pitch += s.vp;
          s.px = e.clientX;
          s.py = e.clientY;
        }}
        onPointerUp={() => (m.current.drag = false)}
        onPointerCancel={() => (m.current.drag = false)}
      >
        <div className="gut pointer-events-none absolute inset-x-0 top-[11svh]">
          <Lines lines={t.title} className="t-title" />
          <Rise delay={250} className="mt-5 max-w-[25em] text-[1.0625rem] leading-[1.75] text-moon/75 wide:mt-7">
            <p>{t.body}</p>
            <p className="mt-2 text-[0.9375rem] text-moon/65">{t.plan}</p>
          </Rise>
        </div>

        <button
          ref={fill}
          type="button"
          aria-label={t.fillAria}
          onClick={() => {
            setPhase("done");
            world.wave(m.current.at[0], m.current.at[1], m.current.at[2]);
            playPluck(0.35, 0.9);
          }}
          className="absolute left-0 top-0 size-[88px] rounded-full"
          style={{ visibility: "hidden" }}
        />

        <div className="gut absolute inset-x-0 bottom-8" aria-live="polite">
          <div key={`${phase}${g}`} className="swap max-w-[27em]">
            {phase === "seek" && (
              <p className="flex items-center gap-3 text-[1.125rem]">
                <svg viewBox="0 0 34 12" className="sway w-9" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
                  <path d="M6 1 1 6l5 5M1 6h32M28 1l5 5-5 5" />
                </svg>
                {t.drag}
              </p>
            )}
            {phase === "found" && (
              <>
                <p className="text-[1.5rem] leading-[1.35] wide:text-[1.875rem]">{q.q}</p>
                <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[1rem] leading-[1.65]">
                  <dt className="text-moon/65">{t.you}</dt>
                  <dd className="text-moon/80">{q.a}</dd>
                  <dt className="text-moon/65">{t.tutor}</dt>
                  <dd>{q.t}</dd>
                </dl>
              </>
            )}
            {phase === "done" && (
              <>
                <p className="t-title">{t.done}</p>
                <p className="mt-3 text-[1rem] text-moon/80">{t.doneNote}</p>
                <button
                  type="button"
                  className="link hit mt-4 text-[1rem]"
                  onClick={() => {
                    setG((g + 1) % GAPS.length);
                    setPhase("seek");
                    m.current.open = 0;
                  }}
                >
                  {t.again}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

const FADE = [0.15, 0.085, 0.045, 0];

/** 4D：时间让它散开，按住就能把它想起来 */
export function TimeSection() {
  const { c } = useSite();
  const t = c.time;
  const [ref, pin] = usePin<HTMLElement>(5);
  const btn = useRef<HTMLButtonElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const [level, setLevel] = useState(0);
  const [holding, setHolding] = useState(false);
  const lv = useLatest(level);
  const hd = useLatest(holding);
  const lab = useLatest(t.hold);
  const m = useRef({ d: 0.18, full: 0, credited: false, press: 0 });

  useEffect(() => {
    world.anchors[5] = () => {
      const b = btn.current!;
      return {
        x: world.w / 2,
        y: b.offsetTop + b.offsetHeight / 2,
        r: (lv.current >= 3 ? 14 : 46) - m.current.press * 9,
        label: lv.current >= 3 ? "" : lab.current,
      };
    };
    const off = () => setHolding(false);
    window.addEventListener("pointerup", off);
    window.addEventListener("pointercancel", off);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("pointerup", off);
      window.removeEventListener("pointercancel", off);
      window.removeEventListener("blur", off);
    };
  }, [lv, lab]);

  useFrame((dt) => {
    const st = world.vis;
    const sc = world.scene;
    const s = m.current;
    if (st < 3.9) {
      sc.a4 = [0, 0];
      sc.decay = 0;
      return;
    }
    if (st > 6.1) return;
    // 四维旋转：离开这一章时，平滑回到最近的整圈
    const w = ez((st - 4.12) / 0.6);
    if (st < 4.4) {
      const back = damp(6, dt);
      sc.a4 = [lerp(sc.a4[0], Math.round(sc.a4[0] / TAU) * TAU, back), lerp(sc.a4[1], Math.round(sc.a4[1] / TAU) * TAU, back)];
    } else {
      const slow = hd.current ? 0.35 : 1;
      sc.a4 = [sc.a4[0] + dt * 0.2 * w * slow, sc.a4[1] + dt * 0.27 * w * slow];
    }

    s.press = lerp(s.press, hd.current ? 1 : 0, damp(14, dt));
    if (hd.current) {
      s.d = Math.max(0, s.d - dt * 0.85);
      if (s.d <= 0.001) {
        s.full += dt;
        if (s.full > 0.12 && !s.credited && lv.current < 3) {
          s.credited = true;
          setLevel(lv.current + 1);
          world.wave(sc.tor[0], sc.tor[1], 0);
          playPluck(0.3 + lv.current * 0.22, 0.9);
          if (lv.current === 2) setHolding(false);
        }
      }
    } else {
      s.full = 0;
      s.credited = false;
      if (world.stage > 4.7) s.d = Math.min(0.86, s.d + dt * FADE[lv.current]);
      if (lv.current >= 3) s.d = Math.max(0, s.d - dt * 0.5);
    }
    sc.decay = s.d * ez((st - 4.4) / 0.6);
    if (ring.current) {
      ring.current.style.strokeDashoffset = String(s.d);
      ring.current.style.opacity = String(lv.current >= 3 ? 0 : 0.35 + s.press * 0.65);
    }
  });

  const done = level >= 3;
  return (
    <section ref={ref} className="relative h-[250svh]">
      <div ref={pin} className="sticky top-0 h-svh overflow-clip">
        <div className="gut absolute inset-x-0 top-[12svh] text-center">
          <Lines lines={t.title} className="t-title" />
          <Rise className="mx-auto mt-4 max-w-[27em] text-[1.0625rem] leading-[1.7] text-moon/75 wide:hidden">
            <p>{t.body}</p>
          </Rise>
        </div>
        <Rise margin="0px" className="gut absolute bottom-9 left-0 max-w-[27em] text-[1.0625rem] leading-[1.75] text-moon/75 tall:hidden">
          <p>{t.body}</p>
        </Rise>

        <p
          key={`${done}${holding}`}
          aria-live="polite"
          className="swap absolute inset-x-0 bottom-[calc(9svh+128px)] text-center text-[1rem] wide:bottom-[calc(7svh+130px)]"
        >
          {done ? t.done : holding ? t.recalling : t.hint}
        </p>
        <button
          ref={btn}
          type="button"
          aria-label={t.holdAria}
          disabled={done}
          onPointerDown={(e) => {
            e.preventDefault();
            setHolding(true);
          }}
          onKeyDown={(e) => {
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              setHolding(true);
            }
          }}
          onKeyUp={() => setHolding(false)}
          onBlur={() => setHolding(false)}
          onContextMenu={(e) => e.preventDefault()}
          className="absolute bottom-[9svh] left-1/2 size-[112px] -translate-x-1/2 touch-none select-none rounded-full wide:bottom-[7svh]"
        >
          <svg viewBox="0 0 112 112" className="absolute inset-0 -rotate-90" fill="none" aria-hidden>
            <circle ref={ring} cx="56" cy="56" r="54.500" stroke="#eceeee" strokeWidth="1.500" pathLength={1} strokeDasharray="1" strokeDashoffset="1" />
          </svg>
        </button>

        <ol className="gut absolute bottom-9 right-0 hidden items-center gap-7 text-[0.875rem] wide:flex">
          {t.marks.map((k, i) => (
            <li key={k} className={cn("flex items-center gap-2.5 transition-opacity duration-700", i < level ? "opacity-100" : "opacity-55")}>
              <span className={cn("size-[9px] rounded-full border border-moon transition-colors duration-700", i < level && "bg-moon")} />
              {k}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
