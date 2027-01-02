import { useEffect, useMemo, useRef, useState } from "react";
import { AskOverlay, Finale } from "./components/Ask";
import { Header, Scale } from "./components/Chrome";
import { Dawn, Day, Dusk } from "./components/Day";
import { Dot } from "./components/Dot";
import { Hero } from "./components/Hero";
import { LineSection, PointSection } from "./components/PointLine";
import { BodySection, PlaneSection, TimeSection } from "./components/Space";
import { COPY, type Lang } from "./content";
import { SiteContext } from "./lib/ui";
import { world } from "./lib/world";

function initialLang(): Lang {
  const p = new URLSearchParams(location.search).get("lang");
  if (p === "en" || p === "zh") return p;
  try {
    const s = localStorage.getItem("lang");
    if (s === "en" || s === "zh") return s;
  } catch {
    /* 隐私模式下读不到存储，使用默认语言 */
  }
  /* 与站点约定一致：/zh/ 默认中文，其余路径跟随浏览器语言；
     /test/zh/ 是实验站的中文入口，同样默认中文 */
  if (location.pathname.startsWith("/zh") || location.pathname.startsWith("/test/zh")) return "zh";
  return navigator.language?.toLowerCase().startsWith("zh") ? "zh" : "en";
}

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [lang, setLang] = useState<Lang>(initialLang);
  const [asking, setAsking] = useState(false);
  const c = COPY[lang];

  useEffect(() => world.start(canvas.current!), []);

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = c.title;
    try {
      localStorage.setItem("lang", lang);
    } catch {
      /* 同上 */
    }
    world.measure();
  }, [lang, c]);

  const site = useMemo(() => ({ lang, c, setLang, ask: () => setAsking(true) }), [lang, c]);
  const close = useMemo(() => () => setAsking(false), []);

  return (
    <SiteContext value={site}>
      <a href="#dimensions" className="skip">
        {c.skip}
      </a>
      <canvas ref={canvas} aria-hidden className="fixed inset-0 h-full w-full" />
      <Header />
      <Scale />
      <main className="relative" inert={asking}>
        <Hero />
        <PointSection />
        <LineSection />
        <PlaneSection />
        <BodySection />
        <TimeSection />
        <Dawn />
        <Day />
        <Dusk />
        <Finale />
      </main>
      <Dot />
      <AskOverlay open={asking} onClose={close} />
    </SiteContext>
  );
}
