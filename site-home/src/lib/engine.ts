import { LINKS, NODES } from "../content";
import {
  LINKS_VS,
  NL,
  NN,
  NP,
  NQ,
  NT,
  POINTS_FS,
  POINTS_VS,
  QUAD_VS,
  SUN_FS,
} from "./shaders";

export const FOV = (35 * Math.PI) / 180;
export const CAM_Z = 9;
/** z = 0 平面上，视口高度的一半对应的世界单位 */
export const HALF = CAM_Z * Math.tan(FOV / 2);
export const PLANE_Y = -0.62;
const PLANE_CAM = { eye: [0, 3.05, 7.5], at: [0, -0.4, -0.5] };
/** 竖屏：机位更高更远，把地形压到标题下方 */
const PLANE_CAM_TALL = { eye: [0, 4.1, 9.2], at: [0, 0.62, -0.5] };

export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const ez = (t: number) => {
  t = clamp(t);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** 画质档位：点数比例、像素比上限 */
const LEVELS: [number, number][] = [
  [1, 2],
  [0.7, 1.5],
  [0.5, 1.25],
  [0.38, 1],
];

export function createScene() {
  return {
    stage: 0,
    t: 0,
    intro: 0,
    q: new Float32Array(NQ * 3),
    qw: 0.7,
    dot: [0, 0, 0] as [number, number, number],
    dotR: 0.1,
    lineY: 0,
    lineShift: 0,
    fan: 1,
    plucks: new Float32Array(NP * 4),
    hold: [0, 0, 0] as [number, number, number],
    pulse: [0, 0] as [number, number],
    nodes: new Float32Array(NN * 4),
    gnd: [0, 0, 0] as [number, number, number],
    rot: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
    tor: [0, 0, 0.9] as [number, number, number],
    a4: [0, 0] as [number, number],
    gap: [0.25, 0, 0.085, 0] as [number, number, number, number],
    decay: 0,
    trail: new Float32Array(NT * 4),
    sun: [0, 0, 0] as [number, number, number],
    air: 1,
    linkShow: 0,
    linkAct: new Float32Array(NL),
    bright: 1,
    pan: [0, 0] as [number, number],
    hole: [0, 0, 0] as [number, number, number],
    wave: [0, 0, 0, 9] as [number, number, number, number],
    dotV: [0, 0] as [number, number],
  };
}
export type Scene = ReturnType<typeof createScene>;

/* —— 小矩阵工具（列主序） —— */
type M4 = Float32Array;
function perspective(fovy: number, asp: number, n: number, f: number): M4 {
  const k = 1 / Math.tan(fovy / 2);
  return new Float32Array([
    k / asp, 0, 0, 0,
    0, k, 0, 0,
    0, 0, (f + n) / (n - f), -1,
    0, 0, (2 * f * n) / (n - f), 0,
  ]);
}
const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: number[], b: number[]) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot3 = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: number[]) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** 与着色器中的 hgt() 保持一致，用来把 DOM 标签放到山头上 */
export function terrain(s: Scene, x: number, z: number) {
  let h =
    0.13 * Math.sin(x * 0.85 + 0.6) * Math.cos(z * 0.95) +
    0.07 * Math.sin(x * 1.9 - z * 1.4 + 1.3) +
    0.022 * Math.sin(x * 2.6 + s.t * 0.5) * Math.sin(z * 2.2 - s.t * 0.4);
  for (let i = 0; i < NN; i++) {
    const dx = x - s.nodes[i * 4];
    const dz = z - s.nodes[i * 4 + 1];
    h += s.nodes[i * 4 + 2] * Math.exp(-(dx * dx + dz * dz) * 2.6);
  }
  const gx = x - s.gnd[0];
  const gz = z - s.gnd[1];
  return h + s.gnd[2] * Math.exp(-(gx * gx + gz * gz) * 1.7);
}

interface Program {
  p: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

export class Engine {
  /** 着色器在后台编译，完成之前为 false */
  ready = false;
  private gl: WebGL2RenderingContext;
  private parallel: { COMPLETION_STATUS_KHR: number } | null = null;
  private waited = 0;
  private points!: Program & { vao: WebGLVertexArrayObject };
  private links!: Program & { vao: WebGLVertexArrayObject; n: number };
  private sun!: Program;
  private empty!: WebGLVertexArrayObject;
  private total = 0;
  private share = 1;
  private level = 0;
  private avg = 0.016;
  private clock = 0;
  private from = 0;
  private before = 0;
  private settled = false;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private maxDpr = 2;
  private eye = [0, 0, CAM_Z];
  private right = [1, 0, 0];
  private up = [0, 1, 0];
  private fwd = [0, 0, -1];
  private V: M4 = new Float32Array(16);
  private P: M4 = new Float32Array(16);
  private small: boolean;
  private pinned: boolean;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    this.small = Math.min(window.innerWidth, window.innerHeight) < 620;
    this.pinned = new URLSearchParams(location.search).has("full");
    this.parallel = gl.getExtension("KHR_parallel_shader_compile");
    this.build();
    canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
    canvas.addEventListener("webglcontextrestored", () => this.build());
  }

  private program(vs: string, fs: string): Program {
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    return { p, u: {} };
  }

  /** 查询编译进度；全部完成后收集 uniform。编译失败会抛错，由外层降级处理 */
  poll() {
    if (this.ready) return true;
    const gl = this.gl;
    const all = [this.points, this.links, this.sun];
    if (this.parallel) {
      const k = this.parallel.COMPLETION_STATUS_KHR;
      if (!all.every((x) => gl.getProgramParameter(x.p, k))) return false;
    } else if (this.waited++ < 3) return false;
    for (const { p, u } of all) {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        if (gl.isContextLost()) return false;
        const log = (gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s)).join("\n");
        throw new Error(log || gl.getProgramInfoLog(p) || "link error");
      }
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const name = gl.getActiveUniform(p, i)!.name;
        u[name.replace("[0]", "")] = gl.getUniformLocation(p, name);
      }
    }
    this.ready = true;
    return true;
  }

  private build() {
    const gl = this.gl;
    this.ready = false;
    this.waited = 0;
    const nu = this.small ? 400 : 700;
    const nv = this.small ? 76 : 116;
    const N = nu * nv;
    this.total = N;
    // 用互质步长打散顺序，这样只画前一部分时，密度依然均匀
    let stride = 7919;
    while (N % stride === 0) stride += 2;
    const uv = new Float32Array(N * 2);
    const rnd = new Float32Array(N * 4);
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < N; i++) {
      const k = (i * stride) % N;
      const a = k % nu;
      const b = (k / nu) | 0;
      uv[i * 2] = (a + 0.25 + (b % 2) * 0.5) / nu;
      uv[i * 2 + 1] = (b + 0.5) / nv;
      for (let j = 0; j < 4; j++) rnd[i * 4 + j] = rand();
    }
    const pts = this.program(POINTS_VS, POINTS_FS);
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    for (const [loc, data, size] of [
      [0, uv, 2],
      [1, rnd, 4],
    ] as const) {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
    this.points = { ...pts, vao };

    this.links = {
      ...this.program(LINKS_VS, POINTS_FS),
      vao: gl.createVertexArray()!,
      n: 0,
    };
    this.linkBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.links.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.linkBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    if (this.linkData) this.setLinks(this.linkData);

    this.sun = this.program(QUAD_VS, SUN_FS);
    this.empty = gl.createVertexArray()!;
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
  }

  private linkBuf!: WebGLBuffer;
  private linkData: Float32Array | null = null;

  /** 节点世界坐标改变时（窗口比例变化）重建连线 */
  setNodes(pos: [number, number][]) {
    const per = 120;
    const idx = new Map(NODES.map((n, i) => [n.id, i]));
    const d = new Float32Array(LINKS.length * per * 4);
    LINKS.forEach(([a, b], l) => {
      const A = pos[idx.get(a)!];
      const B = pos[idx.get(b)!];
      for (let i = 0; i < per; i++) {
        const t = i / (per - 1);
        d.set([lerp(A[0], B[0], t), lerp(A[1], B[1], t), t, l], (l * per + i) * 4);
      }
    });
    this.linkData = d;
    this.setLinks(d);
  }
  private setLinks(d: Float32Array) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.linkBuf);
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
    this.links.n = d.length / 4;
  }

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr, Math.sqrt(6.5e6 / (w * h)));
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.P = perspective(FOV, w / h, 0.1, 60);
  }

  /**
   * 帧时间持续偏高时逐级降低点数与分辨率。
   * 如果降级后并没有变快，说明帧率是被系统限制的（例如低电量模式），恢复原画质并停止尝试。
   */
  tune(dt: number) {
    if (this.pinned || this.settled || !this.ready) return;
    if (dt > 1) return;
    this.avg += (dt - this.avg) * Math.min(0.3, dt * 4);
    this.clock += dt;
    if (this.clock < 1.3) return;
    this.clock = 0;
    if (this.before && this.avg > this.before * 0.92) {
      this.setLevel(this.from);
      this.settled = true;
      return;
    }
    this.before = 0;
    if (this.avg > 0.024 && this.level < LEVELS.length - 1) {
      this.before = this.avg;
      this.from = this.level;
      this.setLevel(Math.min(LEVELS.length - 1, this.level + (this.avg > 0.06 ? 2 : 1)));
    }
  }
  private setLevel(n: number) {
    this.level = n;
    [this.share, this.maxDpr] = LEVELS[n];
    this.resize(this.w, this.h);
  }

  private look(eye: number[], at: number[]) {
    const f = norm(sub(at, eye));
    const r = norm(cross(f, [0, 1, 0]));
    const u = cross(r, f);
    this.eye = eye;
    this.fwd = f;
    this.right = r;
    this.up = u;
    this.V.set([
      r[0], u[0], -f[0], 0,
      r[1], u[1], -f[1], 0,
      r[2], u[2], -f[2], 0,
      -dot3(r, eye), -dot3(u, eye), dot3(f, eye), 1,
    ]);
  }

  /** 每帧先更新相机，随后 DOM 才能用同一套投影 */
  camera(s: Scene) {
    const w = ez(1 - Math.abs(clamp(s.stage, 2, 4) - 3));
    const cam = this.w < 768 || this.w / this.h < 0.8 ? PLANE_CAM_TALL : PLANE_CAM;
    const eye = [
      s.pan[0] * w * 0.5,
      lerp(0, cam.eye[1] + s.pan[1] * 0.3, w),
      lerp(CAM_Z, cam.eye[2], w),
    ];
    this.look(eye, [0, cam.at[1] * w, cam.at[2] * w]);
  }

  project(x: number, y: number, z: number) {
    const v = [x - this.eye[0], y - this.eye[1], z - this.eye[2]];
    const d = dot3(v, this.fwd);
    const k = 1 / (Math.tan(FOV / 2) * Math.max(d, 0.01));
    return {
      x: (0.5 + (dot3(v, this.right) * k * this.h) / this.w / 2) * this.w,
      y: (0.5 - (dot3(v, this.up) * k) / 2) * this.h,
      d,
    };
  }

  /** 屏幕坐标 → 与地面的交点 */
  ground(px: number, py: number) {
    const t = Math.tan(FOV / 2);
    const nx = (px / this.w) * 2 - 1;
    const ny = 1 - (py / this.h) * 2;
    const d = [0, 1, 2].map(
      (i) => this.fwd[i] + this.right[i] * nx * t * (this.w / this.h) + this.up[i] * ny * t,
    );
    if (d[1] > -0.02) return null;
    const k = (PLANE_Y + 0.2 - this.eye[1]) / d[1];
    return [this.eye[0] + d[0] * k, this.eye[2] + d[2] * k] as [number, number];
  }

  render(s: Scene) {
    const gl = this.gl;
    const W = this.canvas.width;
    const H = this.canvas.height;
    gl.viewport(0, 0, W, H);

    // 白昼完全覆盖时无需绘制点
    const [sx, sy, sr] = s.sun;
    const far = Math.max(
      Math.hypot(sx, sy),
      Math.hypot(this.w - sx, sy),
      Math.hypot(sx, this.h - sy),
      Math.hypot(this.w - sx, this.h - sy),
    );
    if (sr > far + 1) {
      gl.clearColor(0.925, 0.933, 0.933, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }

    gl.clearColor(0.0235, 0.0235, 0.0235, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.ready) return;
    const px = H / (2 * Math.tan(FOV / 2));

    const { p, u, vao } = this.points;
    gl.useProgram(p);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniformMatrix4fv(u.uP, false, this.P);
    gl.uniformMatrix4fv(u.uV, false, this.V);
    gl.uniform3fv(u.uCam, this.eye);
    gl.uniform1f(u.uS, clamp(s.stage, 0, 6.9999));
    gl.uniform1f(u.uT, s.t);
    gl.uniform1f(u.uPx, px);
    gl.uniform1f(u.uAsp, this.w / this.h);
    gl.uniform1f(u.uIntro, s.intro);
    gl.uniform1f(u.uBright, s.bright / Math.sqrt(this.share));
    gl.uniform3fv(u.uQ, s.q);
    gl.uniform1f(u.uQW, s.qw);
    gl.uniform3fv(u.uDot, s.dot);
    gl.uniform1f(u.uDotR, s.dotR);
    gl.uniform3f(u.uLine, s.lineY, s.lineShift, 15);
    gl.uniform1f(u.uFan, s.fan);
    gl.uniform4fv(u.uPl, s.plucks);
    gl.uniform3fv(u.uHold, s.hold);
    gl.uniform2fv(u.uPulse, s.pulse);
    gl.uniform4fv(u.uN, s.nodes);
    gl.uniform3fv(u.uGnd, s.gnd);
    gl.uniform1f(u.uPlaneY, PLANE_Y);
    gl.uniformMatrix3fv(u.uRot, false, s.rot);
    gl.uniform3fv(u.uTor, s.tor);
    gl.uniform2fv(u.uA4, s.a4);
    gl.uniform4fv(u.uGap, s.gap);
    gl.uniform1f(u.uDecay, s.decay);
    gl.uniform4fv(u.uTr, s.trail);
    gl.uniform3f(u.uHole, (s.hole[0] / this.w) * 2 - 1, 1 - (s.hole[1] / this.h) * 2, (s.hole[2] * 2) / this.h);
    gl.uniform4fv(u.uWave, s.wave);
    gl.uniform2fv(u.uDotV, s.dotV);
    const wp = ez(1 - Math.abs(clamp(s.stage, 2, 4) - 3));
    gl.uniform2f(u.uDof, lerp(CAM_Z - 0.4, 7.2, wp), lerp(0.34, 0.12, wp));
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.POINTS, 0, Math.floor(this.total * this.share));

    if (s.linkShow > 0.001 && Math.abs(s.stage - 3) < 0.5) {
      const l = this.links;
      gl.useProgram(l.p);
      gl.uniformMatrix4fv(l.u.uP, false, this.P);
      gl.uniformMatrix4fv(l.u.uV, false, this.V);
      gl.uniform1f(l.u.uS, s.stage);
      gl.uniform1f(l.u.uT, s.t);
      gl.uniform1f(l.u.uPx, px);
      gl.uniform1f(l.u.uShow, s.linkShow);
      gl.uniform1f(l.u.uPlaneY, PLANE_Y);
      gl.uniform4fv(l.u.uN, s.nodes);
      gl.uniform3fv(l.u.uGnd, s.gnd);
      gl.uniform1fv(l.u.uAct, s.linkAct);
      gl.bindVertexArray(l.vao);
      gl.drawArrays(gl.POINTS, 0, l.n);
    }

    if (sr > 0.5) {
      const S = this.sun;
      gl.useProgram(S.p);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform3f(S.u.uSun, sx * this.dpr, sy * this.dpr, sr * this.dpr);
      gl.uniform2f(S.u.uRes, W, H);
      gl.uniform1f(S.u.uT, s.t);
      gl.uniform1f(S.u.uDpr, this.dpr);
      gl.uniform1f(S.u.uAir, s.air);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindVertexArray(null);
  }
}
