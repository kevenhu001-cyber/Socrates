import { cn } from "../utils/cn";

/** 笛卡尔叶形线：x³ + y³ = 3axy */
const FOLIUM = (() => {
  const a = 46;
  let d = "";
  for (let i = 0; i <= 160; i++) {
    const th = -Math.PI / 4 + 0.46 + (i / 160) * (Math.PI - 0.92);
    const s = Math.sin(th);
    const c = Math.cos(th);
    const r = (3 * a * s * c) / (s * s * s + c * c * c);
    d += `${i ? "L" : "M"}${(84 + r * c).toFixed(1)} ${(116 - r * s).toFixed(1)}`;
  }
  return d;
})();

/**
 * 套餐以几何学家命名，图形就用他们各自的东西：
 * 点 · 黎曼的球面三角形 · 笛卡尔的叶形线 · 欧几里得《几何原本》第一卷命题一
 */
export function Figure({ id, on, className }: { id: string; on: boolean; className?: string }) {
  const p = { pathLength: 1, className: "draw" } as const;
  return (
    <svg
      viewBox="0 0 200 200"
      className={cn("figure aspect-square", on && "on", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.300"
      strokeLinecap="round"
      aria-hidden
    >
      {id === "free" && (
        <>
          <circle cx="100" cy="100" r="7" fill="currentColor" stroke="none" />
          <circle cx="100" cy="100" r="7" className="ripple" vectorEffect="non-scaling-stroke" />
          <circle cx="100" cy="100" r="7" className="ripple" vectorEffect="non-scaling-stroke" style={{ animationDelay: "1.300s" }} />
        </>
      )}
      {id === "riemann" && (
        <>
          <path d="M100 26C84 52 66 96 62 122 84 138 124 137 146 119 140 88 122 48 100 26Z" fill="currentColor" stroke="none" opacity=".16" />
          <circle cx="100" cy="100" r="74" {...p} />
          <ellipse cx="100" cy="100" rx="74" ry="24" opacity=".45" {...p} />
          <ellipse cx="100" cy="100" rx="24" ry="74" opacity=".45" {...p} />
          <ellipse cx="100" cy="100" rx="52" ry="74" opacity=".45" {...p} />
          <path d="M100 26C84 52 66 96 62 122 84 138 124 137 146 119 140 88 122 48 100 26Z" strokeWidth="2.200" {...p} />
        </>
      )}
      {id === "descartes" && (
        <>
          <path d="M14 116H190" opacity=".5" {...p} />
          <path d="M84 188V12" opacity=".5" {...p} />
          <path d="M10 144 60 194" opacity=".6" strokeDasharray="3 5" />
          <path d={FOLIUM} strokeWidth="2.200" {...p} />
        </>
      )}
      {id === "euclid" && (
        <>
          <circle cx="74" cy="112" r="52" opacity=".5" {...p} />
          <circle cx="126" cy="112" r="52" opacity=".5" {...p} />
          <path d="M74 112h52l-26-45Z" strokeWidth="2.200" strokeLinejoin="round" {...p} />
          <path d="M74 112h52l-26-45Z" fill="currentColor" stroke="none" opacity=".16" />
        </>
      )}
    </svg>
  );
}
