import { useEffect, useRef, useState } from "react";
import { APP } from "../content";
import { setSound } from "../lib/sound";
import { Arrow, Logo, useFrame, useSite } from "../lib/ui";
import { world } from "../lib/world";
import { cn } from "../utils/cn";

const go = (id: string) => (e: React.MouseEvent) => {
  e.preventDefault();
  if (id === "top") return world.scrollTo(0);
  if (id === "dimensions") return world.goStage(1);
  const el = document.getElementById(id);
  if (el) world.scrollTo(el, -40);
};

export function Header() {
  const { c, lang, setLang } = useSite();
  const [sound, set] = useState(false);
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const m = useRef({ y: 0, run: 0, hide: false });

  // 向下滚动时让位，向上或停在某一章时回来
  useFrame(() => {
    const s = m.current;
    const d = world.scrollY - s.y;
    s.y = world.scrollY;
    if (d > 0) s.run = Math.max(0, s.run) + d;
    else if (d < 0) s.run = Math.min(0, s.run) + d;
    let rest = world.raw < 6 && Math.abs(world.raw - Math.round(world.raw)) < 0.001;
    if (world.raw === 7) rest = (document.getElementById("ask")?.getBoundingClientRect().top ?? -99) > -24;
    const hide = rest || s.run < -50 ? false : s.run > 30 ? true : s.hide;
    if (hide !== s.hide) {
      s.hide = hide;
      bar.current?.classList.toggle("away", hide);
    }
  });
  const links = [
    ["dimensions", c.nav.world],
    ["principles", c.nav.principles],
    ["plans", c.nav.plans],
    ["notes", c.nav.notes],
  ];

  useEffect(() => {
    world.lock(open);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);

  const Lang = (
    <button
      type="button"
      onClick={() => setLang(lang === "zh" ? "en" : "zh")}
      aria-label={c.nav.switchLang}
      className="link hit"
    >
      {c.nav.langLabel}
    </button>
  );

  return (
    <>
      <header ref={bar} className="chrome-in fixed inset-x-0 top-0 z-50 text-moon mix-blend-difference">
        <div className="gut flex h-[72px] items-center text-[0.9375rem]">
          <a href="#top" onClick={go("top")} className="hit flex items-center gap-2.5" aria-label="Socrates">
            <Logo className="h-[26px] w-auto" />
            <span className="text-[1.0625rem] tracking-[-0.02em]">Socrates</span>
          </a>
          <nav className="ml-auto hidden items-center gap-8 md:flex">
            {links.map(([id, t]) => (
              <a key={id} href={`#${id}`} onClick={go(id)} className="link hit">
                {t}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-5 md:ml-[9vw] md:gap-7">
            <button
              type="button"
              aria-pressed={sound}
              onClick={() => {
                setSound(!sound);
                set(!sound);
              }}
              className="hit hidden items-center gap-2 md:flex"
            >
              <span className="link">{c.nav.sound}</span>
              <span className={cn("size-[9px] rounded-full border border-current transition-colors duration-300", sound && "bg-current")} />
              <span className="sr-only">{sound ? c.nav.on : c.nav.off}</span>
            </button>
            {Lang}
            <a href={`${APP}/?lang=${lang}`} target="_blank" rel="noopener" className="link hit hidden items-center gap-1.5 sm:flex">
              {c.nav.open} <Arrow />
            </a>
            <button type="button" className="hit md:hidden" aria-expanded={open} onClick={() => setOpen(true)}>
              {c.nav.menu}
            </button>
          </div>
        </div>
      </header>

      {open && (
        <div role="dialog" aria-modal="true" aria-label={c.nav.menu} className="fixed inset-0 z-[70] flex flex-col bg-moon text-ink">
          <div className="gut flex h-[72px] items-center justify-between text-[0.9375rem]">
            <Logo className="h-[26px] w-auto" />
            <button type="button" autoFocus className="hit" onClick={() => setOpen(false)}>
              {c.nav.close}
            </button>
          </div>
          <nav className="gut flex flex-1 flex-col justify-end gap-1 pb-10">
            {links.map(([id, t]) => (
              <a
                key={id}
                href={`#${id}`}
                className="t-title py-1"
                onClick={(e) => {
                  setOpen(false);
                  world.lock(false);
                  go(id)(e);
                }}
              >
                {t}
              </a>
            ))}
            <a href={`${APP}/?lang=${lang}`} target="_blank" rel="noopener" className="t-title flex items-center gap-3 py-1">
              {c.nav.open} <Arrow className="size-[.6em]" />
            </a>
          </nav>
        </div>
      )}
    </>
  );
}

/** 右侧的维度刻度：既是目录，也是进度 */
export function Scale() {
  const { c } = useSite();
  const root = useRef<HTMLElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const [on, setOn] = useState(-1);
  useFrame(() => {
    const s = world.stage;
    if (root.current) {
      const v = s > 0.55 && s < 5.12;
      root.current.style.opacity = v ? "1" : "0";
      root.current.style.pointerEvents = v ? "auto" : "none";
      root.current.style.visibility = v ? "visible" : "hidden";
    }
    const k = Math.round(s) - 1;
    if (k !== on && k <= 4) setOn(k);
  });
  return (
    <nav
      ref={root}
      aria-label={c.nav.world}
      className="fixed right-[var(--gut)] top-1/2 z-30 hidden -translate-y-1/2 text-[0.875rem] text-moon transition-[opacity,visibility] duration-500 lg:block"
      style={{ opacity: 0, visibility: "hidden" }}
    >
      {c.dims.map((d, i) => (
        <button
          key={d.n}
          ref={(el) => {
            items.current[i] = el;
          }}
          type="button"
          aria-current={on === i ? "step" : undefined}
          onClick={() => world.goStage(i + 1)}
          className="group flex h-8 w-full items-center justify-end gap-3"
        >
          <span
            className={cn(
              "transition-[opacity,transform] duration-500 ease-out",
              on === i ? "opacity-100" : "translate-x-2 opacity-0 group-hover:translate-x-0 group-hover:opacity-70 group-focus-visible:opacity-70",
            )}
          >
            {d.mode}
          </span>
          <span className={cn("w-6 text-right tabular-nums transition-opacity duration-500", on === i ? "opacity-100" : "opacity-60 group-hover:opacity-100")}>
            {d.n}
          </span>
        </button>
      ))}
    </nav>
  );
}
