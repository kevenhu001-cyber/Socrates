import { useEffect, useRef, useState } from "react";
import { clamp, damp, ez, lerp } from "../lib/engine";
import { Lines, Rise, useFrame, useLatest, usePin, useSite } from "../lib/ui";
import { world } from "../lib/world";
import { cn } from "../utils/cn";

/** 0D：答案是句号，问题是同一个点 */
export function PointSection() {
  const { c } = useSite();
  const [ref, pin] = usePin<HTMLElement>(1);
  const a = useRef<HTMLSpanElement>(null);
  const b = useRef<HTMLSpanElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    world.anchors[1] = () => {
      const A = a.current!.getBoundingClientRect();
      const B = b.current!.getBoundingClientRect();
      const h = world.hold[1];
      const k = ez((h - 0.4) / 0.2);
      const go = ez((h - 0.62) / 0.38);
      const hop = Math.sin(k * Math.PI) * world.h * 0.07;
      return {
        x: lerp(A.left + A.width / 2, B.left + B.width / 2, k) + go * world.w * 0.13,
        y: lerp(A.top + A.height / 2, B.top + B.height / 2, k) - hop,
        r: lerp(A.width / 2, B.width / 2, k),
      };
    };
  }, []);

  useFrame(() => {
    const h = world.hold[1];
    const near = world.stage > 0.55;
    const p = !near ? 0 : h < 0.44 ? 1 : 2;
    if (p !== phase) setPhase(p);
    if (first.current) {
      const o = 1 - ez((h - 0.36) / 0.12);
      first.current.style.opacity = String(o);
      first.current.style.transform = `translate3d(0,${(1 - o) * -36}px,0)`;
    }
  });

  return (
    <section ref={ref} id="dimensions" className="relative h-[250svh]">
      <div ref={pin} className="sticky top-0 flex h-svh items-center overflow-clip">
        <div ref={first} className="gut absolute inset-x-0 text-center">
          <Lines
            lines={[c.point.a]}
            show={phase >= 1}
            className="t-big"
            after={<span ref={a} className="ml-[.14em] inline-block size-[.19em] align-baseline" />}
          />
        </div>
        <div className="gut absolute inset-x-0">
          <Lines
            as="p"
            lines={c.point.b}
            show={phase >= 2}
            className="t-big mx-auto w-fit"
            lineClass={(i) => (i === 1 ? "wide:ml-[1.6em]" : "")}
            after={<span ref={b} className="ml-[.14em] inline-block size-[.19em] align-baseline" />}
          />
        </div>
        <p
          className={cn("fade gut absolute bottom-[9svh] left-0 max-w-[31em] text-[1.0625rem] leading-[1.75] text-moon/75", phase >= 2 && "in")}
          style={{ "--d": "500ms" } as React.CSSProperties}
        >
          {c.point.body}
        </p>
      </div>
    </section>
  );
}

/** 1D：一场可以亲自回答的对话，串在一根能拨响的弦上 */
export function LineSection() {
  const { c } = useSite();
  const t = c.line;
  const [ref, pin] = usePin<HTMLElement>(2);
  const axis = useRef<HTMLDivElement>(null);
  const blocks = useRef<(HTMLDivElement | null)[]>([]);
  const rings = useRef<(HTMLDivElement | null)[]>([]);
  const [step, setStep] = useState(0);
  const [picks, setPicks] = useState<number[]>([]);
  const cur = useLatest(step);
  const xs = useRef<number[]>([]);
  const pulse = useRef({ x: 0, s: 0 });

  const layout = (i: number, s: number) => {
    const w = world.w;
    const start = world.portrait ? 0.075 * w : 0.115 * w;
    if (s >= 4) return (world.portrait ? 0.13 : 0.16) * w + i * w * (world.portrait ? 0.245 : 0.215);
    return start + (i - s) * w * (world.portrait ? 1.02 : 0.74);
  };

  const answer = (k: number) => {
    const s = cur.current;
    if (s > 3) return;
    const x = world.toWorld(xs.current[s] ?? 0, 0)[0];
    world.pluck(x, 0.34);
    pulse.current = { x, s: 1 };
    setPicks((p) => {
      const n = p.slice(0, s);
      n[s] = k;
      return n;
    });
    setStep(s + 1);
  };

  useEffect(() => {
    world.anchors[2] = () => {
      const s = cur.current;
      const y = axis.current!.getBoundingClientRect().top;
      const x = s >= 4 ? (xs.current[3] ?? 0) : (xs.current[s] ?? layout(0, 0));
      const wob = world.stringAt(world.toWorld(x, 0)[0]) / world.upp;
      const k = clamp((world.stage - 1.6) / 0.4) * clamp((2.5 - world.stage) / 0.4);
      return { x, y, r: 10, dy: -wob * k };
    };
  }, [cur]);

  useFrame((dt) => {
    const st = world.stage;
    if (st < 0.9 || st > 3.1) return;
    const s = cur.current;
    // 只滚动、不作答的人，也能看完整段对话
    const h = world.hold[2];
    const auto = h > 0.86 ? 4 : h > 0.66 ? 3 : h > 0.44 ? 2 : h > 0.22 ? 1 : 0;
    // 快速掠过（例如点导航）时不触发
    if (auto > s && Math.abs(st - 2) < 0.05 && Math.abs(world.raw - st) < 0.02) answer(0);

    for (let i = 0; i < 4; i++) {
      const to = layout(i, s);
      const from = xs.current[i] ?? to;
      xs.current[i] = lerp(from, to, world.reduced ? 1 : damp(4.2, dt));
      const x = xs.current[i];
      const el = blocks.current[i];
      if (el) el.style.transform = `translate3d(${x - 10}px,0,0)`;
      const ring = rings.current[i];
      if (ring) {
        const wx = world.toWorld(x, 0)[0];
        ring.style.transform = `translate3d(${x}px,${-world.stringAt(wx) / world.upp}px,0)`;
      }
    }
    // 每答一轮，发散的丝束收紧一点，直到并成一条线
    world.scene.fan = lerp(world.scene.fan, [1, 0.66, 0.4, 0.18, 0][s], damp(1.6, dt));
    world.scene.lineShift = -(xs.current[0] - layout(0, 0)) * world.upp;
    const p = pulse.current;
    if (p.s > 0.002) {
      p.x += dt * 5.6;
      p.s *= Math.exp(-dt * 1.1);
    }
    world.scene.pulse = [p.x, p.s];
  });

  const done = step >= 4;
  return (
    <section ref={ref} className="relative h-[380svh]">
      <div ref={pin} className="sticky top-0 h-svh touch-pan-y overflow-clip">
        <div className="gut absolute inset-x-0 top-[12svh] wide:flex wide:items-start wide:justify-between wide:gap-16">
          <Lines lines={t.title} className="t-title" />
          <Rise delay={250} className="mt-4 max-w-[23em] text-[1.0625rem] leading-[1.75] text-moon/75 wide:mr-[13vw] wide:mt-2">
            <p>{t.body}</p>
          </Rise>
        </div>

        {/* 弦所在的水平线 */}
        <div ref={axis} className="absolute inset-x-0 top-[62svh] h-0">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              ref={(el) => {
                rings.current[i] = el;
              }}
              className="absolute left-0 top-0"
            >
              <div
                className={cn(
                  "absolute -left-[7px] -top-[7px] size-[14px] rounded-full border border-moon/70 bg-ink transition-opacity duration-300",
                  i === Math.min(step, 3) && "opacity-0",
                )}
              />
              <div
                className={cn(
                  "absolute left-0 top-7 w-[22vw] -translate-x-1/2 text-center text-[0.8125rem] leading-snug transition-opacity duration-700 wide:text-[1rem]",
                  done ? "opacity-90 delay-500" : "opacity-0",
                  i === 0 && "line-through decoration-moon/70 decoration-1",
                )}
                aria-hidden={!done}
              >
                {t.trail[i]}
              </div>
            </div>
          ))}

          {t.steps.map((s, i) => {
            const active = i === step;
            const past = i < step;
            const q = s.q[i === 1 ? Math.min(picks[0] ?? 0, s.q.length - 1) : 0];
            return (
              <div
                key={i}
                ref={(el) => {
                  blocks.current[i] = el;
                }}
                className={cn(
                  "absolute left-0 top-0 w-[min(88vw,54rem)] transition-opacity duration-700",
                  active ? "opacity-100" : past ? "opacity-25" : "opacity-0",
                  done && "!opacity-0",
                  !active && "pointer-events-none",
                )}
                aria-hidden={!active}
              >
                <div className="absolute bottom-9 left-0 w-full">
                  <p className="mb-3 text-[0.9375rem] text-moon/65">{i === 0 ? t.yours : t.asks}</p>
                  <p className="t-question" aria-live="polite">
                    {q}
                  </p>
                </div>
                <div className="absolute left-0 top-9 w-full">
                  {past ? (
                    <p className="text-[1.0625rem]">{s.opts[picks[i] ?? 0]}</p>
                  ) : (
                    <ul className="space-y-1">
                      {s.opts.map((o, k) => (
                        <li key={k}>
                          <button type="button" tabIndex={active ? 0 : -1} onClick={() => answer(k)} onPointerEnter={() => world.pluck(world.toWorld(xs.current[i] ?? 0, 0)[0], 0.07)} className="reply group">
                            <span className="reply-dot" />
                            <span className="link-fill">{o}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            );
          })}

          <div className={cn("gut absolute inset-x-0 bottom-12", !done && "pointer-events-none")} aria-hidden={!done}>
            <Lines as="p" lines={t.done} show={done} delay={500} className="t-question" lineClass={(i) => (i ? "text-moon/60" : "")} />
          </div>
        </div>

        <div className="gut absolute inset-x-0 bottom-8 flex items-center justify-between text-[0.9375rem] text-moon/65">
          <span>{done ? t.pluck : `${t.turn} · ${t.pluck}`}</span>
          {done ? (
            <button
              type="button"
              className="link hit text-moon"
              onClick={() => {
                setStep(0);
                setPicks([]);
                const s = world.hold[2];
                if (s > 0.2) world.goStage(2);
              }}
            >
              {t.replay}
            </button>
          ) : (
            <span>{t.sample}</span>
          )}
        </div>
      </div>
    </section>
  );
}
