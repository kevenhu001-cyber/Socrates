import { useEffect, useId, useRef, useState } from "react";
import { APP, MAIL, SITE } from "../content";
import { playPluck } from "../lib/sound";
import { Arrow, Lines, Rise, useFrame, useSite, useStage } from "../lib/ui";
import { world } from "../lib/world";
import { cn } from "../utils/cn";
import { Figure } from "./Figures";

/** 黎明：白点落下、放大、升起。大气层横在画面里的那一刻，是整个世界观的解释。 */
export function Dawn() {
  const { c } = useSite();
  return (
    <div className="relative z-10 h-[235svh] text-white mix-blend-difference">
      <div className="sticky top-0 h-svh overflow-clip">
        <Lines as="p" lines={c.dawn} className="t-big gut absolute inset-x-0 top-[24svh] text-center" />
      </div>
    </div>
  );
}

/** 黄昏：白昼收拢成一颗行星，再落回成一个点 */
export function Dusk() {
  const { c } = useSite();
  return (
    <div className="relative z-10 h-[180svh] text-white mix-blend-difference">
      <div className="sticky top-0 h-svh overflow-clip">
        <Lines as="p" lines={c.dusk} className="t-big gut absolute inset-x-0 top-[24svh] text-center" />
      </div>
    </div>
  );
}

/** 一根拉得动、但越不过去的线 */
function Elastic() {
  const box = useRef<HTMLDivElement>(null);
  const path = useRef<SVGPathElement>(null);
  const hot = useRef<SVGPathElement>(null);
  const grad = useRef<SVGLinearGradientElement>(null);
  const id = useId();
  const m = useRef({ y: 0, v: 0, x: 0, held: false, side: 0 });
  useFrame((dt) => {
    const el = box.current;
    if (!el || !path.current) return;
    const b = el.getBoundingClientRect();
    if (b.bottom < -90 || b.top > world.h + 90) return;
    const s = m.current;
    const p = world.ptr;
    const dy = p.y - b.top;
    const inside = p.active && p.x > b.left && p.x < b.right;
    const side = Math.sign(dy) || 1;
    if (inside && s.side && side !== s.side && !s.held && Math.abs(dy) < 90) s.held = true;
    if (s.held) {
      if (!inside || Math.abs(dy) > 58) {
        s.held = false;
        playPluck((p.x - b.left) / b.width, 0.55);
      } else {
        s.y = dy;
        s.v = 0;
        s.x = p.x - b.left;
      }
    } else {
      const n = 4;
      for (let i = 0; i < n; i++) {
        s.v += (-1500 * s.y - 9 * s.v) * (dt / n);
        s.y += s.v * (dt / n);
      }
    }
    s.side = inside ? side : 0;
    const x = s.x || b.width / 2;
    const y = s.y.toFixed(2);
    const d = Math.abs(s.y) < 0.06 ? `M0 0H${b.width}` : `M0 0C${x * 0.6} 0 ${x - Math.min(70, x * 0.4)} ${y} ${x} ${y}S${x + (b.width - x) * 0.4} 0 ${b.width} 0`;
    path.current.setAttribute("d", d);
    hot.current?.setAttribute("d", d);
    if (hot.current) hot.current.style.opacity = String(Math.min(1, Math.abs(s.y) / 16));
    grad.current?.setAttribute("x1", String(x - 230));
    grad.current?.setAttribute("x2", String(x + 230));
  });
  return (
    <div ref={box} aria-hidden className="h-0 w-full">
      <svg className="block h-px w-full overflow-visible" fill="none">
        <defs>
          <linearGradient ref={grad} id={id} gradientUnits="userSpaceOnUse" x1="0" x2="460" y1="0" y2="0">
            <stop offset="0" stopColor="#003658" stopOpacity="0" />
            <stop offset=".2" stopColor="#1f70a6" />
            <stop offset=".38" stopColor="#68b7f0" />
            <stop offset=".5" stopColor="#c8560f" />
            <stop offset=".62" stopColor="#68b7f0" />
            <stop offset=".8" stopColor="#1f70a6" />
            <stop offset="1" stopColor="#003658" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path ref={path} d="M0 0H4000" stroke="currentColor" strokeWidth="1" />
        <path ref={hot} d="M0 0H1" stroke={`url(#${id})`} strokeWidth="2.500" style={{ opacity: 0 }} />
      </svg>
    </div>
  );
}

function Principles() {
  const { c, lang } = useSite();
  const t = c.principles;
  return (
    <div id="principles" className="gut pt-[30svh]">
      <div className="md:flex md:items-end md:justify-between md:gap-16">
        <Lines lines={t.title} className="t-title" />
        <Rise delay={200} className="mt-5 max-w-[22em] text-[1.0625rem] leading-[1.7] md:mt-0">
          <p>{t.body}</p>
        </Rise>
      </div>
      <ul className="mt-[9vh] md:mt-[13vh]">
        {t.items.map(([a, b]) => (
          <li key={a}>
            <Elastic />
            <div className="gap-10 py-9 md:grid md:grid-cols-[1.55fr_1fr] md:items-baseline md:py-[clamp(38px,5.200vh,60px)]">
              <h3 className="t-ask">{a}</h3>
              <p className="mt-3 max-w-[27em] text-[1.0625rem] leading-[1.7] text-ink/75 md:mt-0">{b}</p>
            </div>
          </li>
        ))}
      </ul>
      <Elastic />
      <a href={`${SITE}${lang === "zh" ? "/zh" : ""}/principles`} target="_blank" rel="noopener" className="link hit mt-8 inline-flex items-center gap-2 text-[1rem]">
        {t.more} <Arrow />
      </a>
    </div>
  );
}

function Plans() {
  const { c, lang } = useSite();
  const t = c.plans;
  const [on, setOn] = useState(0);
  const wrap = useRef<HTMLUListElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  useEffect(() => {
    const place = () => {
      const el = wrap.current?.children[on] as HTMLElement | undefined;
      if (el) setBox({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
    };
    place();
    const ro = new ResizeObserver(place);
    if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, [on, lang]);

  return (
    <div id="plans" className="gut pt-[26vh]">
      <div className="md:flex md:items-end md:justify-between md:gap-16">
        <Lines lines={t.title} className="t-title" />
        <Rise delay={200} className="mt-5 max-w-[30em] text-[1.0625rem] leading-[1.7] md:mt-0">
          <p>{t.body}</p>
        </Rise>
      </div>
      <Rise className="relative mt-[9vh]">
        {box && (
          <span
            aria-hidden
            className="absolute left-0 top-0 bg-ink transition-[transform,width,height] duration-700 ease-(--ease-out)"
            style={{ width: box.w, height: box.h, transform: `translate3d(${box.x}px,${box.y}px,0)` }}
          />
        )}
        <ul ref={wrap} className="relative grid border-y border-ink/25 md:grid-cols-4">
          {t.items.map((p, i) => {
            const active = i === on;
            const href = p.id === "free" ? `${APP}/?lang=${lang}` : `${APP}/checkout?plan=${p.id}`;
            return (
              <li
                key={p.id}
                onPointerEnter={() => setOn(i)}
                onFocusCapture={() => setOn(i)}
                onClick={() => setOn(i)}
                className={cn(
                  "relative flex flex-col p-6 transition-colors duration-500 max-md:border-b max-md:border-ink/25 max-md:last:border-b-0 lg:p-8",
                  active ? "text-moon" : "text-ink",
                )}
              >
                <div className="flex items-start justify-between gap-4 md:block">
                  <h3 className="text-[1.625rem] leading-tight tracking-[-0.02em] lg:text-[2rem]">{p.name}</h3>
                  <Figure id={p.id} on={active} className="w-28 shrink-0 md:mx-auto md:my-8 md:w-[min(100%,210px)]" />
                </div>
                <p className="mt-4 text-[2.75rem] leading-none tracking-[-0.03em] tabular-nums md:mt-0 lg:text-[3.5rem]">
                  {p.price}
                  {p.id !== "free" && <span className="ml-2 text-[0.9375rem] tracking-normal opacity-75">{t.month}</span>}
                </p>
                <p className="mt-4 text-[1rem] leading-[1.6] md:min-h-[3.2em]">{p.for}</p>
                <ul className="mt-5 space-y-1.5 text-[0.9375rem] leading-[1.6] opacity-80">
                  {p.list.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener"
                  className={cn(
                    "mt-8 inline-flex min-h-12 items-center justify-between rounded-full border px-5 text-[1rem] transition-colors duration-500",
                    active ? "border-moon bg-moon text-ink hover:bg-white" : "border-ink/40",
                  )}
                >
                  {p.cta} <span className="sr-only">{p.name}</span>
                  <Arrow />
                </a>
              </li>
            );
          })}
        </ul>
      </Rise>
      <ul className="mt-7 grid gap-x-10 gap-y-2 text-[0.9375rem] leading-[1.6] text-ink/75 md:grid-cols-3">
        {t.notes.map((n, i) => (
          <li key={n}>
            {i === 1 ? (
              <a href={`mailto:${MAIL}`} className="link">
                {n}
              </a>
            ) : (
              n
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Notes() {
  const { c, lang } = useSite();
  const t = c.notes;
  const [on, setOn] = useState(-1);
  useFrame(() => {
    if (on < 0) return;
    const p = world.ptr;
    if (p.mouse && p.active && world.isDay) world.override = { x: p.x, y: p.y, r: 44, label: t.read };
    else world.override = null;
  });
  useEffect(() => {
    if (on < 0) world.override = null;
    return () => {
      world.override = null;
    };
  }, [on]);
  return (
    <div id="notes" className="pt-[26vh]">
      <div className="gut md:flex md:items-end md:justify-between md:gap-16">
        <Lines lines={t.title} className="t-title" />
        <Rise delay={200} className="mt-5 max-w-[24em] text-[1.0625rem] leading-[1.7] md:mt-0">
          <p>{t.body}</p>
        </Rise>
      </div>
      <ul className="mt-[9vh] border-t border-ink/25" onPointerLeave={() => setOn(-1)}>
        {t.items.map((n, i) => (
          <li key={n.id} className="border-b border-ink/25">
            <a
              href={`${SITE}${lang === "zh" ? "/zh" : ""}/research/${n.id}/`}
              target="_blank"
              rel="noopener"
              onPointerEnter={() => setOn(i)}
              onFocus={() => setOn(i)}
              onBlur={() => setOn(-1)}
              className={cn(
                "gut grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-1 py-6 transition-opacity duration-500 md:grid-cols-[9em_1fr_auto_5em] md:py-7",
                on >= 0 && on !== i && "opacity-35",
              )}
            >
              <span className="text-[0.9375rem] text-ink/70">{n.tag}</span>
              <span
                className={cn(
                  "t-row transition-transform duration-700 ease-(--ease-out) max-md:order-last max-md:col-span-2",
                  on === i && "md:translate-x-5",
                )}
              >
                {n.t}
              </span>
              <time className="text-[0.9375rem] tabular-nums text-ink/70">{n.date}</time>
              <span className="hidden text-right text-[0.9375rem] tabular-nums text-ink/70 md:block">
                {n.min} {t.min}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Faq() {
  const { c } = useSite();
  const t = c.faq;
  const [open, setOpen] = useState(0);
  return (
    <div className="gut grid gap-y-10 pt-[26vh] md:grid-cols-[1fr_1.25fr] md:gap-x-16">
      <Lines lines={t.title} className="t-title self-start md:sticky md:top-[18vh]" />
      <ul>
        {t.items.map(([q, a], i) => {
          const on = open === i;
          return (
            <li key={q} className="border-b border-ink/25 first:border-t">
              <h3>
                <button
                  type="button"
                  aria-expanded={on}
                  aria-controls={`faq-${i}`}
                  onClick={() => setOpen(on ? -1 : i)}
                  className="flex w-full items-center justify-between gap-6 py-6 text-left text-[1.25rem] leading-snug md:text-[1.5rem]"
                >
                  {q}
                  <span
                    aria-hidden
                    className={cn(
                      "size-4 shrink-0 rounded-full border border-ink transition-[background-color,transform] duration-500 ease-(--ease-out)",
                      on ? "scale-100 bg-ink" : "scale-[.72]",
                    )}
                  />
                </button>
              </h3>
              <div
                id={`faq-${i}`}
                className={cn("grid transition-[grid-template-rows,opacity] duration-600 ease-(--ease-out)", on ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}
              >
                <div className="overflow-hidden" inert={!on}>
                  <p className="max-w-[34em] pb-8 text-[1.0625rem] leading-[1.75] text-ink/80">{a}</p>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 白昼：在「已知」里，把实际的事情讲清楚 */
export function Day() {
  const ref = useStage<HTMLElement>(6);
  useEffect(() => {
    world.anchors[6] = () => ({ x: world.w / 2, y: world.h / 2, r: 0 });
  }, []);
  return (
    <section ref={ref} className="day relative pb-[14svh] text-ink selection:bg-ink selection:text-moon">
      <Principles />
      <Plans />
      <Notes />
      <Faq />
    </section>
  );
}
