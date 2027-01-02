import { useEffect, useRef, useState } from "react";
import { clamp } from "../lib/engine";
import { Arrow, Lines, useFrame, usePin, useSite } from "../lib/ui";
import { world } from "../lib/world";
import { cn } from "../utils/cn";

/* 首屏标题的错落：每行的左缩进 */
const INDENT = {
  zh: ["wide:ml-[21vw]", "wide:ml-[5vw]", "wide:ml-[27vw]"],
  en: ["wide:ml-[17vw]", "wide:ml-[4vw]", "wide:ml-[21vw]", "wide:ml-[9vw]"],
};

export function Hero() {
  const { c, lang, ask } = useSite();
  const [ref, pin] = usePin<HTMLElement>(0);
  const btn = useRef<HTMLButtonElement>(null);
  const note = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(false);
  const going = useRef(false);

  useEffect(() => {
    world.anchors[0] = () => {
      const q = world.heroQ();
      return {
        x: world.w / 2 + q.x / world.upp,
        y: world.h / 2 - q.y / world.upp,
        r: Math.max(34, (0.135 * q.s) / world.upp),
        label: c.hero.ask,
      };
    };
  }, [c]);

  useFrame(() => {
    if (!shown && world.introDone) setShown(true);
    const a = world.anchors[0]?.();
    if (!a || !btn.current || !note.current) return;
    btn.current.style.transform = `translate3d(${a.x - a.r}px,${a.y - a.r}px,0)`;
    btn.current.style.width = btn.current.style.height = `${a.r * 2}px`;
    note.current.style.transform = `translate3d(${a.x + a.r + 16}px,${a.y - 11}px,0)`;
    note.current.style.opacity = String(clamp((world.introT - 2.1) * 1.6) * (1 - clamp(world.stage * 5)));
    btn.current.style.visibility = world.stage < 0.2 ? "visible" : "hidden";
  });

  const h = c.hero;
  return (
    <section
      ref={ref}
      id="top"
      className="relative h-[125svh]"
      onClick={(e) => {
        // 点在你手里的时候，按下任何地方都是提问
        if (world.ptr.mouse && world.dot.r > 24 && !(e.target as Element).closest("a,button")) {
          const d = Math.hypot(world.dot.x - e.clientX, world.dot.y - e.clientY);
          if (d < world.dot.r * 1.5) ask();
        }
      }}
    >
      <div ref={pin} className="sticky top-0 h-svh overflow-clip">
        <div className="gut absolute inset-x-0 top-[70%] -translate-y-1/2 wide:top-[46%]">
          <div className="relative">
            <span
              aria-hidden
              className={cn(
                "fade absolute -top-7 left-0 text-[0.9375rem] wide:left-[calc(21vw-8.200em)] wide:top-[.9em]",
                lang === "en" && "wide:left-[calc(17vw-7em)]",
                shown && "in",
              )}
            >
              {h.pre}
            </span>
            <Lines as="h1" lines={h.lines} show={shown} className="t-hero" lineClass={(i) => INDENT[lang][i] ?? ""} />
            <nav
              aria-label={c.nav.world}
              className={cn(
                "fade absolute hidden text-[0.9375rem] leading-[1.75] wide:block",
                lang === "zh" ? "bottom-[.9em] left-[calc(27vw+2.3*var(--hero))]" : "bottom-[.6em] left-[calc(9vw+4.05*var(--hero))]",
                shown && "in",
              )}
              style={{ "--d": "700ms" } as React.CSSProperties}
            >
              {c.dims.slice(1).map((d, i) => (
                <a
                  key={d.n}
                  href="#dimensions"
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") world.peek = i + 2;
                  }}
                  onPointerLeave={() => {
                    if (!going.current) world.peek = null;
                  }}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(":focus-visible")) world.peek = i + 2;
                  }}
                  onBlur={() => {
                    if (!going.current) world.peek = null;
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    going.current = true;
                    window.setTimeout(() => (going.current = false), 2400);
                    world.peek = i + 2;
                    world.goStage(i + 2);
                  }}
                  className="group flex items-center gap-2 py-px"
                >
                  <Arrow up={false} className="transition-transform duration-500 ease-out group-hover:translate-x-1" />
                  <span className="link">{d.mode}</span>
                </a>
              ))}
            </nav>
          </div>
        </div>

        <button ref={btn} data-dot type="button" onClick={ask} aria-label={h.askAria} className="absolute left-0 top-0 rounded-full" />
        <span ref={note} aria-hidden className="absolute left-0 top-0 whitespace-nowrap text-[0.9375rem] opacity-0">
          {h.note}
        </span>

        <div className={cn("gut fade absolute inset-x-0 bottom-8 flex items-end justify-between gap-8 text-[1.0625rem] leading-[1.6]", shown && "in")} style={{ "--d": "900ms" } as React.CSSProperties}>
          <p className="max-w-[19em] text-moon/80 wide:max-w-[17em]">{h.lede}</p>
          <span aria-hidden className="hidden items-center gap-2.5 whitespace-nowrap text-[0.9375rem] wide:flex">
            {h.scroll} <Arrow up={false} className="nudge" />
          </span>
        </div>
      </div>
    </section>
  );
}
