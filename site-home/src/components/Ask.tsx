import { useEffect, useRef, useState, type FormEvent } from "react";
import { MAIL, SITE, askUrl } from "../content";
import { Arrow, Lines, Logo, Rise, useFrame, useSite, useStage } from "../lib/ui";
import { world } from "../lib/world";
import { cn } from "../utils/cn";

/** 轮流给出示例问题 */
function usePrompt(list: string[], idle: boolean) {
  const [i, set] = useState(0);
  useEffect(() => {
    if (!idle) return;
    const t = setInterval(() => set((n) => n + 1), 3600);
    return () => clearInterval(t);
  }, [idle]);
  return list[i % list.length];
}

function useAskForm() {
  const { lang } = useSite();
  const [q, setQ] = useState("");
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    window.open(askUrl(lang, q), "_blank", "noopener");
  };
  return { q, setQ, submit };
}

/** 终章：白昼收回成一个点，它又成了问号的点 */
export function Finale() {
  const { c } = useSite();
  const t = c.finale;
  const ref = useStage<HTMLElement>(7);
  const send = useRef<HTMLButtonElement>(null);
  const foot = useRef<HTMLElement>(null);
  const { q, setQ, submit } = useAskForm();
  const hint = usePrompt(t.prompts, !q);

  useEffect(() => {
    world.anchors[7] = () => {
      const b = send.current!.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, r: b.width / 2, label: c.hero.ask };
    };
  }, [c]);

  useFrame(() => {
    if (world.stage < 6.5) {
      world.scene.bright = 1;
      return;
    }
    const y = foot.current?.getBoundingClientRect().top ?? world.h;
    world.scene.bright = 0.35 + 0.65 * Math.min(1, Math.max(0, y / world.h));
  });

  return (
    <>
      <section ref={ref} id="ask" className="relative flex min-h-svh flex-col justify-end pb-[11svh] pt-[20svh]">
        <div className="gut w-full wide:w-[74vw]">
          <Lines lines={t.title} className="t-big" lineClass={(i) => (i ? "wide:ml-[1.2em]" : "")} />
          <form onSubmit={submit} className="mt-[7svh]">
            <div className="flex items-center gap-5 border-b border-moon/45 pb-3 transition-colors duration-500 focus-within:border-moon">
              <label htmlFor="q-end" className="sr-only">
                {t.label}
              </label>
              <input
                id="q-end"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  world.pulse(1);
                }}
                placeholder={hint}
                autoComplete="off"
                enterKeyHint="go"
                className="t-ask min-w-0 flex-1 bg-transparent py-2 outline-none placeholder:text-moon/55"
              />
              <button ref={send} type="submit" aria-label={t.send} className="size-[72px] shrink-0 rounded-full" />
            </div>
          </form>
          <Rise margin="0px" delay={250} className="mt-5 flex flex-col gap-1 text-[1rem] leading-[1.7] wide:flex-row wide:justify-between">
            <p>{t.helper}</p>
            <p className="text-moon/70">{t.free}</p>
          </Rise>
        </div>
      </section>
      <Footer refEl={foot} />
    </>
  );
}

function Footer({ refEl }: { refEl: React.RefObject<HTMLElement | null> }) {
  const { c, lang, setLang } = useSite();
  const t = c.footer;
  return (
    <footer ref={refEl} className="gut relative border-t border-moon/20 pb-8 pt-12 text-[0.9375rem]">
      <div className="grid gap-12 md:grid-cols-[1.3fr_1fr]">
        <div>
          <Logo className="h-11 w-auto" />
          <a href={`mailto:${MAIL}`} className="link mt-7 inline-block text-[1.375rem] tracking-[-0.01em] md:text-[1.75rem]">
            {MAIL}
          </a>
          <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2">
            {[
              ["X", "https://x.com/topodrive"],
              ["GitHub", "https://github.com/topodrive"],
              ["LinkedIn", "https://www.linkedin.com/company/topodrive"],
              ["YouTube", "https://www.youtube.com/@topodrive"],
            ].map(([n, h]) => (
              <li key={n}>
                <a href={h} target="_blank" rel="me noopener" className="link hit inline-flex items-center gap-1.5">
                  {n} <Arrow />
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div className="grid grid-cols-3 gap-6">
          {t.cols.map((col) => (
            <div key={col.t}>
              <h2 className="text-moon/65">{col.t}</h2>
              <ul className="mt-3 space-y-2">
                {col.l.map(([n, h]) => (
                  <li key={h}>
                    <a href={`${SITE}${h}`} target="_blank" rel="noopener" className="link">
                      {n}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-16 flex items-center justify-between text-[0.9375rem] text-moon/70">
        <span>{t.rights}</span>
        <button type="button" onClick={() => setLang(lang === "zh" ? "en" : "zh")} aria-label={c.nav.switchLang} className="link hit">
          {c.nav.langLabel}
        </button>
        <button type="button" onClick={() => world.scrollTo(0)} className="link hit">
          {t.top}
        </button>
      </div>
    </footer>
  );
}

/** 走进点的内部：从点所在的位置展开成整屏 */
export function AskOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { c } = useSite();
  const t = c.finale;
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [mounted, setMounted] = useState(false);
  const [on, setOn] = useState(false);
  const { q, setQ, submit } = useAskForm();
  const hint = usePrompt(t.prompts, open && !q);
  const back = useRef<Element | null>(null);

  useEffect(() => {
    if (open) {
      back.current = document.activeElement;
      setMounted(true);
      world.lock(true);
      const id = setTimeout(() => {
        const s = root.current?.style;
        s?.setProperty("--x", `${world.dot.x}px`);
        s?.setProperty("--y", `${world.dot.y}px`);
        s?.setProperty("--r", `${world.dot.r}px`);
        void root.current?.offsetWidth;
        setOn(true);
        field.current?.focus({ preventScroll: true });
      }, 20);
      return () => clearTimeout(id);
    }
    setOn(false);
    world.lock(false);
    const id = setTimeout(() => setMounted(false), 900);
    (back.current as HTMLElement | null)?.focus?.({ preventScroll: true });
    return () => clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && root.current) {
        const f = [...root.current.querySelectorAll<HTMLElement>("button,textarea,a")];
        const i = f.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && i <= 0) {
          e.preventDefault();
          f[f.length - 1].focus();
        } else if (!e.shiftKey && i === f.length - 1) {
          e.preventDefault();
          f[0].focus();
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, onClose]);

  if (!mounted) return null;
  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={c.hero.ask} className={cn("iris fixed inset-0 z-[80] flex flex-col bg-moon text-ink", on && "on")}>
      <div className="gut flex h-[72px] shrink-0 items-center justify-between text-[0.9375rem]">
        <Logo className="h-[26px] w-auto" />
        <button type="button" onClick={onClose} className="link hit">
          {t.close}
        </button>
      </div>
      <form
        onSubmit={submit}
        className="gut flex min-h-0 flex-1 flex-col justify-center"
      >
        <label htmlFor="q-iris" className="text-[1.0625rem]">
          {c.nav.langLabel === "EN" ? `${t.title.join("")}？` : `${t.title.join(" ")}?`}
        </label>
        <div className="mt-6 flex items-end gap-6 border-b border-ink/40 pb-5 focus-within:border-ink">
          <textarea
            ref={field}
            id="q-iris"
            rows={2}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
            }}
            placeholder={hint}
            className="t-title min-w-0 flex-1 resize-none bg-transparent outline-none placeholder:text-ink/50"
          />
          <button
            type="submit"
            aria-label={t.send}
            className="grid size-16 shrink-0 place-items-center rounded-full bg-ink text-moon transition-transform duration-500 ease-(--ease-out) hover:scale-110 md:size-24"
          >
            <Arrow className="size-5 md:size-7" />
          </button>
        </div>
        <p className="mt-5 text-[1rem] leading-[1.7] text-ink/75">{t.helper}</p>
        <ul className="mt-9 flex flex-wrap gap-2.5">
          {t.chips.map(([n, text]) => (
            <li key={n}>
              <button
                type="button"
                onClick={() => {
                  setQ(text);
                  field.current?.focus();
                }}
                className="min-h-11 rounded-full border border-ink/35 px-5 text-[0.9375rem] transition-colors duration-300 hover:bg-ink hover:text-moon"
              >
                {n}
              </button>
            </li>
          ))}
        </ul>
      </form>
    </div>
  );
}
