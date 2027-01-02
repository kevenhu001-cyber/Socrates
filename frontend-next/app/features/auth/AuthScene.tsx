import { useEffect, useRef, type RefObject } from 'react';
import { useLanguage } from '../../lib/language';
import styles from './auth.module.css';

export type SceneState = {
  /** 0 = idle, 0.35 = a field is focused, 1 = signing in */
  energy: number;
  /** increments on every keystroke, triggering an energy pulse */
  pulse: number;
};

/* Virtual coordinate system matching the reference: figure axis x=600,
   total height 1400, bottom-aligned so the beam runs off the top. */
const CX = 600;
const GRID = 5.2;
const RING = { y: 838, rx: 208, ry: 70 };
const GROUND_Y = 1270;

type Kind = 0 | 1 | 2 | 3; // beam | ring | figure | ground

type P = {
  kind: Kind;
  x: number;
  y: number;
  a: number;
  r: number;
  seed: number;
  t: number;
  ox: number;
  oy: number;
  vx: number;
  vy: number;
  sx: number;
  sy: number;
  delay: number;
};

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const gauss = () =>
  Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(Math.PI * 2 * Math.random());
const snap = (v: number) => Math.round(v / GRID) * GRID;

function particle(kind: Kind, x: number, y: number, a: number, r: number, t = 0): P {
  const angle = rand(0, Math.PI * 2);
  const dist = rand(120, 520);
  return {
    kind,
    x,
    y,
    a,
    r,
    t,
    seed: Math.random() * 100,
    ox: 0,
    oy: 0,
    vx: 0,
    vy: 0,
    sx: Math.cos(angle) * dist,
    sy: Math.sin(angle) * dist,
    delay: rand(0, 0.7) + (1400 - y) / 2400,
  };
}

function buildFigure(): P[] {
  const cells = new Map<string, P>();
  const add = (x: number, y: number, a: number, r: number) => {
    const gx = snap(x);
    const gy = snap(y);
    cells.set(`${gx},${gy}`, particle(2, gx, gy, a * rand(0.75, 1), r));
  };

  const blob = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
    n: number,
    a: number,
  ) => {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    for (let i = 0; i < n; i += 1) {
      const q = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random());
      const px = Math.cos(q) * d * rx;
      const py = Math.sin(q) * d * ry;
      // top edge catches the key light
      const light = 1 - Math.max(0, py / ry) * 0.45;
      add(cx + px * c - py * s, cy + px * s + py * c, a * light, rand(2.6, 3.7));
    }
  };

  const line = (pts: [number, number][], n: number, spread: number, a: number, fade = 0) => {
    for (let i = 0; i < n; i += 1) {
      const u = Math.random() * (pts.length - 1);
      const k = Math.floor(u);
      const f = u - k;
      const [x1, y1] = pts[k];
      const [x2, y2] = pts[k + 1];
      add(
        x1 + (x2 - x1) * f + gauss() * spread,
        y1 + (y2 - y1) * f + gauss() * spread,
        a * (1 - (u / (pts.length - 1)) * fade),
        rand(1.6, 2.8),
      );
    }
  };

  // head and neck
  blob(601, 881, 23, 21, 0, 190, 1);
  line(
    [
      [590, 898],
      [592, 924],
    ],
    22,
    2.5,
    0.6,
  );
  line(
    [
      [613, 898],
      [610, 924],
    ],
    22,
    2.5,
    0.6,
  );
  // shoulders
  blob(571, 942, 27, 18, -0.5, 260, 1.3);
  blob(633, 942, 27, 18, 0.5, 260, 1.3);
  // arms
  line(
    [
      [551, 952],
      [540, 1000],
      [524, 1045],
      [513, 1088],
    ],
    150,
    2.8,
    0.85,
    0.3,
  );
  line(
    [
      [652, 952],
      [660, 998],
      [676, 1040],
      [689, 1074],
    ],
    140,
    2.8,
    0.85,
    0.3,
  );
  // torso and legs
  line(
    [
      [592, 940],
      [598, 975],
      [588, 1000],
    ],
    18,
    4,
    0.45,
  );
  line(
    [
      [612, 940],
      [606, 975],
      [616, 1000],
    ],
    18,
    4,
    0.45,
  );
  line(
    [
      [567, 975],
      [564, 1040],
      [571, 1110],
      [573, 1180],
      [578, 1250],
    ],
    120,
    3.2,
    0.68,
    0.5,
  );
  line(
    [
      [633, 975],
      [632, 1040],
      [636, 1110],
      [631, 1180],
      [626, 1250],
    ],
    130,
    3.2,
    0.75,
    0.5,
  );
  // chest scatter
  for (let i = 0; i < 40; i += 1) add(rand(570, 632), rand(975, 1060), 0.35, rand(1.4, 2.2));

  return [...cells.values()];
}

function buildScene(density: number): P[] {
  const list: P[] = [];

  for (let i = 0; i < 3600 * density; i += 1) {
    const stray = Math.random() < 0.08;
    list.push(
      particle(0, gauss() * (stray ? 2.6 : 1), 0, rand(0.25, 0.75), rand(1.5, 2.7), Math.random()),
    );
  }

  for (let i = 0; i < 850 * density; i += 1) {
    list.push(
      particle(1, gauss(), RING.y, rand(0.35, 0.9), rand(1.5, 2.9), Math.random() * Math.PI * 2),
    );
  }

  list.push(...buildFigure());

  for (let i = 0; i < 1300 * density; i += 1) {
    const x = snap(CX + gauss() * 112);
    const y = snap(GROUND_Y + gauss() * 10);
    const fall = Math.max(0.2, 1 - Math.abs(x - CX) / 330);
    list.push(particle(3, x, y, rand(0.25, 0.8) * fall, rand(1.5, 2.6)));
  }

  return list;
}

const LEVELS = 12;

function useParticles(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  state: RefObject<SceneState>,
) {
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return undefined;
    // Particles use the scheme's ink so the scene reads on the paper canvas too.
    // Canvas gradients need comma-separated channels, not CSS Color 4 spaces.
    const ink =
      getComputedStyle(canvas)
        .getPropertyValue('--sc-scene-ink')
        .trim()
        .split(/\s+/)
        .join(',') || '236,238,242';

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const particles = buildScene(window.innerWidth < 1024 ? 0.55 : 1);
    const buckets: number[][] = Array.from({ length: LEVELS }, () => []);
    const ripples: { born: number; strength: number }[] = [];
    const bursts: { x: number; y: number }[] = [];
    const pointer = { x: -9999, y: -9999 };

    let w = 0;
    let h = 0;
    let scale = 1;
    let left = 0;
    let top = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scale = Math.min(h / 1400, w / 700);
      left = w / 2 - CX * scale;
      top = h - 1400 * scale; // bottom-aligned; the beam runs off the top edge
    };

    const toScene = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left - left) / scale,
        y: (e.clientY - rect.top - top) / scale,
      };
    };
    const onMove = (e: PointerEvent) => Object.assign(pointer, toScene(e));
    const onLeave = () => Object.assign(pointer, { x: -9999, y: -9999 });
    const onDown = (e: PointerEvent) => bursts.push(toScene(e));

    let raf = 0;
    let last = performance.now();
    let clock = 0;
    let flow = 0;
    let energy = 0;
    let flash = 0;
    let seenPulse = state.current.pulse;
    let nextRipple = 2.6;

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const move = reduced ? 0 : dt;
      clock += dt;
      energy += (state.current.energy - energy) * Math.min(1, dt * 3);
      flow += move * (1 + energy * 3);
      flash *= Math.pow(0.04, dt);

      if (state.current.pulse !== seenPulse) {
        seenPulse = state.current.pulse;
        flash = 1;
        if (!reduced && ripples.length < 6) ripples.push({ born: clock, strength: 0.6 });
      }
      if (!reduced && clock > nextRipple) {
        ripples.push({ born: clock, strength: 1 });
        nextRipple = clock + 3.4 - energy * 2.4;
      }
      while (ripples.length && clock - ripples[0].born > 2.4) ripples.shift();

      ctx.clearRect(0, 0, w, h);

      const glow = (x: number, y: number, r: number, a: number) => {
        const px = left + x * scale;
        const py = top + y * scale;
        const g = ctx.createRadialGradient(px, py, 0, px, py, r * scale);
        g.addColorStop(0, `rgba(${ink},${a})`);
        g.addColorStop(1, `rgba(${ink},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(px - r * scale, py - r * scale, r * scale * 2, r * scale * 2);
      };
      glow(CX, 930, 330, 0.07 + energy * 0.07 + flash * 0.02);
      glow(CX, -top / scale, 460, 0.1 + energy * 0.08);

      for (const b of buckets) b.length = 0;

      const beamStart = Math.min(0, -top / scale) - 20;
      const float = reduced ? 0 : Math.sin(clock * 1.1) * 5;
      const comet = flow * 0.9;

      for (const p of particles) {
        let { x, y, a, r } = p;

        if (p.kind === 0) {
          const k = (p.t + flow * (0.022 + (p.seed % 1) * 0.018)) % 1;
          const fall = Math.pow(k, 1.6);
          x = snap(CX + p.x * (48 + 44 * k));
          y = beamStart + fall * (700 - beamStart);
          a *= Math.pow(1 - k, 0.8) * (1 + energy * 0.6);
        } else if (p.kind === 1) {
          const q = p.t + flow * 0.16;
          const sin = Math.sin(q);
          const cos = Math.cos(q);
          const band = p.x * (sin < 0 ? 7 - sin * 4 : 5);
          x = CX + cos * (RING.rx + band);
          y = RING.y + sin * (RING.ry + band * 0.55) + float * 0.6;
          // front side dimmer, with a gap behind the figure
          a *= 0.75 - sin * 0.25;
          if (sin > 0 && Math.abs(x - CX) < 85) a *= 0.12;
          const lag = (((comet - q) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const tail = Math.max(0, 1 - lag / 1.3);
          a += tail * 0.45 + flash * 0.25;
          r *= 1 + tail * 0.35;
        } else if (p.kind === 2) {
          y += float;
          // scan light travelling top to bottom
          const scan = 850 + ((clock * 150) % 800);
          const hit = reduced ? 0 : Math.max(0, 1 - Math.abs(y - scan) / 38);
          a = a * (0.86 + 0.14 * Math.sin(clock * 2 + p.seed)) + hit * 0.35 + energy * 0.15;
        } else {
          a *= 0.75 + 0.25 * Math.sin(clock * 1.6 + p.seed);
          const d = Math.hypot(x - CX, (y - GROUND_Y) * 8);
          for (const rp of ripples) {
            const age = clock - rp.born;
            const hit = Math.max(0, 1 - Math.abs(d - age * 190) / 34);
            if (hit) {
              y -= hit * 9 * rp.strength;
              a += hit * 0.55 * rp.strength * (1 - age / 2.4);
            }
          }
        }

        // entrance: particles converge from a scattered state
        const enter = reduced ? 1 : Math.min(1, Math.max(0, (clock - p.delay) / 1.5));
        if (enter < 1) {
          const rest = Math.pow(1 - enter, 3);
          x += p.sx * rest;
          y += p.sy * rest;
          a *= enter;
        }

        if (!reduced) {
          const dx = x + p.ox - pointer.x;
          const dy = y + p.oy - pointer.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 8100 && d2 > 0.01) {
            const d = Math.sqrt(d2);
            const f = (1 - d / 90) * 2.2;
            p.vx += (dx / d) * f;
            p.vy += (dy / d) * f;
          }
          for (const burst of bursts) {
            const bx = x - burst.x;
            const by = y - burst.y;
            const d = Math.hypot(bx, by) || 1;
            if (d < 220) {
              const f = (1 - d / 220) * 16;
              p.vx += (bx / d) * f;
              p.vy += (by / d) * f;
            }
          }
          p.vx = (p.vx - p.ox * 0.035) * 0.86;
          p.vy = (p.vy - p.oy * 0.035) * 0.86;
          p.ox += p.vx;
          p.oy += p.vy;
        }

        if (a <= 0.02) continue;
        const level = Math.min(LEVELS - 1, Math.floor(a * LEVELS));
        buckets[level].push(
          left + (x + p.ox) * scale,
          top + (y + p.oy) * scale,
          Math.max(0.55, r * scale),
        );
      }
      bursts.length = 0;

      for (let i = 0; i < LEVELS; i += 1) {
        const b = buckets[i];
        if (!b.length) continue;
        ctx.fillStyle = `rgba(${ink},${(i + 1) / LEVELS})`;
        ctx.beginPath();
        for (let j = 0; j < b.length; j += 3) {
          ctx.moveTo(b[j] + b[j + 2], b[j + 1]);
          ctx.arc(b[j], b[j + 1], b[j + 2], 0, Math.PI * 2);
        }
        ctx.fill();
      }

      raf = requestAnimationFrame(frame);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    window.addEventListener('pointermove', onMove);
    document.documentElement.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('pointerdown', onDown);
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointerdown', onDown);
    };
  }, [canvasRef, state]);
}

export function AuthScene({ state: stateProp }: Readonly<{ state?: RefObject<SceneState> }>) {
  const internal = useRef<SceneState>({ energy: 0, pulse: 0 });
  const state = stateProp ?? internal;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const t = useLanguage();
  useParticles(canvasRef, state);

  return (
    <div className={styles.stage} aria-hidden="true">
      <canvas ref={canvasRef} className={styles.sceneCanvas} />
      <div className={styles.sceneCaption}>
        <p className={styles.sceneKicker}>KNOW THYSELF</p>
        <p className={styles.sceneLine}>{t({ en: 'Know thyself.', zh: '认识你自己。' })}</p>
      </div>
    </div>
  );
}
