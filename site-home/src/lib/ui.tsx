import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ElementType,
  type ReactNode,
  type RefObject,
} from "react";
import { COPY, type Copy, type Lang } from "../content";
import { cn } from "../utils/cn";
import { world } from "./world";

interface Site {
  lang: Lang;
  c: Copy;
  setLang: (l: Lang) => void;
  ask: () => void;
}
export const SiteContext = createContext<Site>({
  lang: "zh",
  c: COPY.zh,
  setLang: () => {},
  ask: () => {},
});
export const useSite = () => useContext(SiteContext);

/** 始终指向最新的值，供帧回调读取 */
export function useLatest<T>(v: T) {
  const r = useRef(v);
  r.current = v;
  return r;
}

export function useFrame(fn: (dt: number, t: number) => void, order = 0) {
  const f = useLatest(fn);
  useEffect(() => world.onFrame((dt, t) => f.current(dt, t), order), [f, order]);
}

/** 把一个 section 登记为世界的某个阶段 */
export function useStage<T extends HTMLElement>(stage: number) {
  const ref = useRef<T>(null);
  useEffect(() => (ref.current ? world.section(stage, ref.current) : undefined), [stage]);
  return ref;
}

/** 固定住的章节：离场时先淡出，把画面留给正在变形的世界 */
export function usePin<T extends HTMLElement>(stage: number) {
  const ref = useStage<T>(stage);
  const pin = useRef<HTMLDivElement>(null);
  useFrame(() => {
    const el = pin.current;
    if (!el || Math.abs(world.stage - stage) > 1.5) return;
    const up = -el.getBoundingClientRect().top / world.h;
    const o = 1 - Math.min(1, Math.max(0, (up - 0.05) / 0.4));
    el.style.opacity = o > 0.999 ? "" : o.toFixed(3);
    el.style.visibility = o <= 0 ? "hidden" : "";
  }, 5);
  return [ref, pin] as const;
}

export function useInView<T extends HTMLElement>(margin = "0px 0px -14% 0px"): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) setSeen(true);
      },
      { rootMargin: margin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [margin, seen]);
  return [ref, seen];
}

const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
function units(line: string): { s: string; word: boolean }[] {
  if (!CJK.test(line)) return line.split(" ").map((s) => ({ s, word: true }));
  // 中文逐字；夹在其中的西文按词成组；标点跟随前一个字，避免落在行首
  const m = line.match(/[A-Za-z0-9.,’'+-]+|\s|[\s\S]/g) ?? [];
  const out: { s: string; word: boolean }[] = [];
  for (const s of m) {
    if (/[，。、：；！？）]/.test(s) && out.length) out[out.length - 1].s += s;
    else if (s !== " ") out.push({ s, word: false });
    else if (out.length) out[out.length - 1].s += "\u00a0";
  }
  return out;
}

/** 逐字（中文）或逐词（西文）从遮罩里升起的标题 */
export function Lines({
  lines,
  as = "h2",
  className,
  lineClass,
  show,
  delay = 0,
  after,
}: {
  lines: string[];
  as?: ElementType;
  className?: string;
  lineClass?: (i: number) => string;
  show?: boolean;
  delay?: number;
  after?: ReactNode;
}) {
  const [ref, seen] = useInView<HTMLElement>();
  const Tag = as;
  let n = 0;
  return (
    <Tag ref={ref} className={cn("lines", (show ?? seen) && "in", className)} style={{ "--d": `${delay}ms` } as CSSProperties}>
      <span className="sr-only">{lines.join(CJK.test(lines[0]) ? "" : " ")}</span>
      {lines.map((l, i) => (
        <span aria-hidden key={i} className={cn("line", lineClass?.(i))}>
          {units(l).map((u, j) => (
            <span key={j} className={cn("unit", u.word && "word")} style={{ "--i": n++ } as CSSProperties}>
              {u.s}
            </span>
          ))}
          {i === lines.length - 1 && after}
        </span>
      ))}
    </Tag>
  );
}

/** 普通正文的淡入 */
export function Rise({
  children,
  className,
  delay = 0,
  as = "div",
  margin,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  as?: ElementType;
  margin?: string;
}) {
  const [ref, seen] = useInView<HTMLElement>(margin);
  const Tag = as;
  return (
    <Tag ref={ref} className={cn("rise", seen && "in", className)} style={{ "--d": `${delay}ms` } as CSSProperties}>
      {children}
    </Tag>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="42 44 172 168" className={className} fill="currentColor" aria-hidden>
      <path d="M97 52C69 53 49.6 74 49.6 101c0 29 18.4 50 40.4 54 4 .5 6-4 8-8 12-21 46-43 46.500-63C145 66 122 51 97 52Z" />
      <path d="M159 204c28-1 47.400-22 47.400-49 0-29-18.400-50-40.400-54-4-.5-6 4-8 8-12 21-46 43-46.500 63C111 190 134 205 159 204Z" />
    </svg>
  );
}

export function Arrow({ className, up = true }: { className?: string; up?: boolean }) {
  return (
    <svg viewBox="0 0 12 12" className={cn("size-[.72em]", className)} fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      {up ? <path d="M2 10 10 2M3.500 2H10v6.500" /> : <path d="M0 6h11M7 2l4 4-4 4" />}
    </svg>
  );
}
