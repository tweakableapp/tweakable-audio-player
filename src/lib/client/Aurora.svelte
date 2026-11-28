<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // Aurora.svelte - an aurora borealis behind the whole app, all soft and
  // diffuse: a few large blue glows drifting slowly (with a little teal and
  // indigo), a few tall, hazy curtains of blue and teal swaying in front of
  // them, faint, pulsing stars and, now and then, a star that sparkles (a tiny
  // flash), and very seldom a shooting star (dark theme only, like the stars).
  // Switched on and off in Settings > Appearance (+layout.svelte mounts it).
  //
  // It is the app's BACKGROUND: the layer paints the base color (--bg) plus the
  // light, BEHIND the page (z-index -1). While it is on, the page's panels turn
  // see-through (--pane-bg / --pane-surface, ui.css), so the light shows
  // through them while the content on top - text, cover art, buttons, sliders -
  // keeps its true colors. The light stays patches: most of the window keeps
  // its base color, and the curtains fade out before the player.
  //
  // Why a WebGL canvas and not CSS gradients: the light is very faint, and the
  // screen has only 256 shades per color. Stacked CSS layers each round to
  // those shades, and their overlapping rounding steps show as stripes on dark
  // blue. Here one small shader computes every pixel in full precision, all
  // layers at once, and adds an invisible half-shade "dither" before the final
  // rounding, so the gradients come out smooth. Still cheap: one full-window
  // draw about 30 times a second (the motion is slow), paused by the browser
  // while the window is hidden. With "reduce motion" set in the OS, the light
  // stays still. Without WebGL, the five glows fall back to plain CSS gradients
  // (.fallback), which may show faint stripes.
  //============================================================================

  import { onMount } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';

  type Key = { x: number; y: number; rot: number; skew: number; sx: number; sy: number };
  /**
   * A path: three key poses (as CSS keyframes at 0%, 50%, 100%), played back
   * and forth. x / y are in % of the window width / height, rot / skew in
   * degrees.
   */
  const k = (x: number, y: number, rot: number, skew: number, sx: number, sy: number): Key => ({
    x,
    y,
    rot,
    skew,
    sx,
    sy,
  });
  const DRIFT_1 = [
    k(-12, -6, -14, 0, 1, 1),
    k(8, 10, 6, 0, 1.25, 0.85),
    k(18, -4, -4, 0, 0.9, 1.1),
  ];
  const DRIFT_2 = [
    k(10, 8, 12, 0, 1.1, 0.9),
    k(-10, -8, -8, 0, 0.85, 1.2),
    k(-20, 6, 18, 0, 1.2, 1),
  ];
  const DRIFT_3 = [k(0, 0, 20, 0, 1, 1), k(-16, -12, -6, 0, 1.3, 0.8), k(10, -18, 10, 0, 0.9, 0.9)];
  const DRIFT_4 = [
    k(-6, 4, -12, 0, 1.1, 0.9),
    k(10, -8, 8, 0, 0.9, 1.2),
    k(4, 2, -18, 0, 1.25, 0.95),
  ];
  const SWAY_1 = [k(-8, 0, -10, 12, 1, 0.9), k(4, 0, -4, -6, 1.2, 1.1), k(12, 0, -12, 8, 0.9, 1)];
  const SWAY_2 = [k(8, 0, 8, -10, 1.1, 1), k(-6, 0, 2, 8, 0.9, 1.15), k(-14, 0, 10, -4, 1.2, 0.9)];
  const SWAY_3 = [k(0, 0, 14, -8, 1, 1), k(-10, 0, 6, 10, 1.15, 1.1), k(6, 0, 16, -12, 0.95, 0.9)];

  type Layer = {
    curtain: boolean;
    /**
     * where its center sits, % of the window
     */
    left: number;
    top: number;
    path: Key[];
    /**
     * seconds for one way
     */
    duration: number;
    /**
     * seconds already played at start, so they do not all leave together
     */
    delay: number;
    light: { rgb: number[]; top?: number[] };
    dark: { rgb: number[]; top?: number[] };
    /**
     * its own brightness, relative to the others (1 by default)
     */
    strength?: number;
  };
  /**
   * Painted in this order: the glows (wide, flat, soft ellipses), then the
   * curtains (tall bands, brightest a little above their foot, fading upward
   * toward another shade, their sides melting).
   */
  const LAYERS: Layer[] = [
    {
      curtain: false,
      left: 12,
      top: 35,
      path: DRIFT_1,
      duration: 13,
      delay: 2,
      light: { rgb: [37, 99, 235] },
      dark: { rgb: [18, 48, 178] },
    }, // deep blue
    {
      curtain: false,
      left: 82,
      top: 45,
      path: DRIFT_2,
      duration: 16,
      delay: 7,
      light: { rgb: [56, 132, 222] },
      dark: { rgb: [8, 96, 170] },
    }, // sky blue
    {
      curtain: false,
      left: 72,
      top: 92,
      path: DRIFT_3,
      duration: 18,
      delay: 4,
      light: { rgb: [92, 96, 190] },
      dark: { rgb: [46, 30, 160] },
    }, // indigo
    {
      curtain: false,
      left: 55,
      top: 12,
      path: DRIFT_2,
      duration: 21,
      delay: 14,
      light: { rgb: [52, 150, 170] },
      dark: { rgb: [6, 108, 134] },
    }, // blue-teal
    {
      curtain: false,
      left: 14,
      top: 88,
      path: DRIFT_4,
      duration: 20,
      delay: 11,
      light: { rgb: [70, 90, 210] },
      dark: { rgb: [34, 40, 168] },
      strength: 0.6,
    }, // blue-violet
    {
      curtain: true,
      left: 22,
      top: 22,
      path: SWAY_1,
      duration: 19,
      delay: 3,
      light: { rgb: [40, 140, 175], top: [60, 120, 200] },
      dark: { rgb: [8, 104, 150], top: [20, 70, 170] },
    },
    {
      curtain: true,
      left: 52,
      top: 14,
      path: SWAY_2,
      duration: 24,
      delay: 9,
      light: { rgb: [50, 120, 200], top: [110, 90, 200] },
      dark: { rgb: [12, 78, 168], top: [70, 40, 170] },
    },
    {
      curtain: true,
      left: 82,
      top: 24,
      path: SWAY_3,
      duration: 22,
      delay: 6,
      light: { rgb: [40, 150, 150], top: [130, 80, 190] },
      dark: { rgb: [6, 116, 116], top: [96, 30, 160] },
    },
  ];
  /**
   * Strength of a glow / a curtain at its brightest, per theme.
   */
  const STRENGTH = {
    light: { glow: 0.095, curtain: 0.095 },
    dark: { glow: 0.165, curtain: 0.145 },
  };
  const N = LAYERS.length;
  const FRAME_MS = 33;

  const VERTEX = `
    attribute vec2 aPos;
    void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
  `;
  /**
   * Per layer: uInv = the inverse of its rotate / skew / scale (row-major),
   * uPivot = where its transform origin lands on screen, uOrigin = that origin
   * relative to the layer's center, uHalf = its half size (CSS px). Each pixel
   * is mapped back into the layer's own, untransformed box.
   */
  const FRAGMENT = `
    precision highp float;
    #define N ${N}
    uniform float uHeight;
    uniform float uDpr;
    uniform vec3 uBg;
    uniform vec4 uInv[N];
    uniform vec2 uPivot[N];
    uniform vec2 uOrigin[N];
    uniform vec2 uHalf[N];
    uniform vec3 uColor[N];
    uniform vec3 uTop[N];
    uniform float uAlpha[N];
    uniform float uCurtain[N];

    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    // The curtain's brightness from its foot (v = 0) to its top (v = 1).
    float profile(float v) {
      if (v <= 0.0 || v >= 0.94) return 0.0;
      if (v < 0.20) return mix(0.0, 0.7, v / 0.20);
      if (v < 0.32) return mix(0.7, 1.0, (v - 0.20) / 0.12);
      if (v < 0.52) return mix(1.0, 0.55, (v - 0.32) / 0.20);
      if (v < 0.72) return mix(0.55, 0.25, (v - 0.52) / 0.20);
      return mix(0.25, 0.0, (v - 0.72) / 0.22);
    }

    void main() {
      vec2 p = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y) / uDpr;
      vec3 col = uBg;
      for (int i = 0; i < N; i++) {
        vec2 r = p - uPivot[i];
        vec4 m = uInv[i];
        vec2 q = vec2(m.x * r.x + m.y * r.y, m.z * r.x + m.w * r.y) + uOrigin[i];
        vec2 n = q / uHalf[i];
        float a;
        vec3 c = uColor[i];
        if (uCurtain[i] > 0.5) {
          float u = n.x * 0.5 + 0.5;
          float v = 0.5 - n.y * 0.5;
          float side = smoothstep(0.0, 1.0, clamp(1.0 - abs(2.0 * u - 1.0), 0.0, 1.0));
          a = profile(v) * side;
          c = mix(c, uTop[i], smoothstep(0.52, 0.72, v));
        } else {
          a = 0.92 * (1.0 - smoothstep(0.0, 1.12, length(n)));
        }
        col = mix(col, c, a * uAlpha[i]);
      }
      // The dither: a triangular noise of about one shade, so the final rounding leaves no steps.
      float d = hash(gl_FragCoord.xy) + hash(gl_FragCoord.yx + 17.0) - 1.0;
      gl_FragColor = vec4(col + d / 255.0, 1.0);
    }
  `;

  let canvas: HTMLCanvasElement | undefined = $state();
  /**
   * False when WebGL is not available: the CSS glows show instead.
   */
  let webgl = $state(true);

  /**
   * The stars: four groups sharing ONE tile (TILE_W x TILE_H CSS px) repeated
   * over the sky, each holding a few stars (x / y in % of the tile, size in
   * px). One tile for all, with every star at least ~80 px from any other
   * (counting the tile's repeats), so two stars never sit side by side. Here
   * rather than in the CSS, so a sparkle can land exactly on a star.
   */
  const TILE_W = 600;
  const TILE_H = 520;
  const STAR_GROUPS = [
    {
      id: '1a',
      w: TILE_W,
      h: TILE_H,
      stars: [
        [32, 15, 1],
        [7, 9, 1],
        [31, 59, 1],
        [6, 70, 1],
        [53, 98, 1],
      ],
    },
    {
      id: '1b',
      w: TILE_W,
      h: TILE_H,
      stars: [
        [65, 7, 1],
        [42, 83, 1],
        [79, 70, 1],
        [13, 25, 1],
        [84, 48, 1],
      ],
    },
    {
      id: '2a',
      w: TILE_W,
      h: TILE_H,
      stars: [
        [54, 37, 1],
        [86, 29, 1],
        [84, 94, 1.5],
        [28, 42, 1],
      ],
    },
    {
      id: '2b',
      w: TILE_W,
      h: TILE_H,
      stars: [
        [6, 51, 1.5],
        [68, 43, 1],
        [47, 66, 1],
        [3, 87, 1.5],
      ],
    },
  ];
  const starsStyle = (g: (typeof STAR_GROUPS)[number]) =>
    `background-size: ${g.w}px ${g.h}px; background-image: ` +
    g.stars
      .map(
        ([x, y, r]) => `radial-gradient(${r}px ${r}px at ${x}% ${y}%, #fff 50%, transparent 100%)`,
      )
      .join(', ');
  /**
   * A star sparkles every 3 to 15 s (a random wait each time), never close to
   * the window's edges (SPARKLE_MARGIN: a fraction of the window's width /
   * height).
   */
  const SPARKLE_WAIT_MS = [3_000, 15_000];
  const SPARKLE_MARGIN = 0.1;
  /**
   * The glints a sparkle can use: several, so a few stars can sparkle at the
   * same time.
   */
  const SPARKLE_COUNT = 6;
  const sparkleEls: HTMLDivElement[] = $state([]);
  /**
   * A shooting star crosses the sky about once an hour, at a random moment
   * within each hour - and at once on the window event
   * "tweakable:shooting-star" (a right-click on the playlist's empty space,
   * Playlist.svelte), followed by BURST_SPARKLES stars sparkling one after
   * another.
   */
  const SHOOTING_STAR_HOUR_MS = 3_600_000;
  /**
   * How many stars sparkle after a shooting star called by the right-click.
   */
  const BURST_SPARKLES = 5;
  let shootingStarEl: HTMLDivElement | undefined = $state();

  const smooth = (t: number) => t * t * (3 - 2 * t);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

  /**
   * The pose of a layer at time t (s): back and forth along its path, eased on
   * each half.
   */
  function pose(layer: Layer, t: number): Key {
    const cycle = ((t + layer.delay) / layer.duration) % 2;
    const p = cycle <= 1 ? cycle : 2 - cycle;
    const [from, to, s]: [Key, Key, number] =
      p < 0.5 ? [layer.path[0], layer.path[1], p * 2] : [layer.path[1], layer.path[2], p * 2 - 1];
    const e = smooth(s);
    return {
      x: lerp(from.x, to.x, e),
      y: lerp(from.y, to.y, e),
      rot: lerp(from.rot, to.rot, e),
      skew: lerp(from.skew, to.skew, e),
      sx: lerp(from.sx, to.sx, e),
      sy: lerp(from.sy, to.sy, e),
    };
  }

  onMount(() => {
    const el = canvas!;
    const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let gl: WebGLRenderingContext | null = null;
    let uniforms: Record<string, WebGLUniformLocation | null> = {};
    let bg = [0, 0, 0];
    let frame = 0;
    let last = 0;

    function readBg() {
      // The aurora's own background is var(--bg), resolved to "rgb(r, g, b)".
      const parts = getComputedStyle(el.closest('.aurora')!).backgroundColor.match(/[\d.]+/g) ?? [];
      bg = [0, 1, 2].map((i) => Number(parts[i] ?? 0) / 255);
    }

    function init(): boolean {
      gl = el.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        powerPreference: 'low-power',
      });
      if (!gl) return false;
      const compile = (type: number, src: string) => {
        const shader = gl!.createShader(type)!;
        gl!.shaderSource(shader, src);
        gl!.compileShader(shader);
        if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS))
          console.warn('[aurora] shader:', gl!.getShaderInfoLog(shader));
        return shader;
      };
      const program = gl.createProgram()!;
      gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.warn('[aurora] program:', gl.getProgramInfoLog(program));
        gl = null;
        return false;
      }
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const pos = gl.getAttribLocation(program, 'aPos');
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
      uniforms = {};
      for (const name of [
        'uHeight',
        'uDpr',
        'uBg',
        'uInv',
        'uPivot',
        'uOrigin',
        'uHalf',
        'uColor',
        'uTop',
        'uAlpha',
        'uCurtain',
      ])
        uniforms[name] = gl.getUniformLocation(program, name);
      return true;
    }

    function resize() {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(el.clientWidth * dpr));
      const h = Math.max(1, Math.round(el.clientHeight * dpr));
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
    }

    function draw(t: number) {
      if (!gl) return;
      resize();
      const dpr = window.devicePixelRatio || 1;
      const W = el.clientWidth;
      const H = el.clientHeight;
      const vmax = Math.max(W, H) / 100;
      const theme = darkQuery.matches ? 'dark' : 'light';
      const inv = new Float32Array(N * 4);
      const pivot = new Float32Array(N * 2);
      const origin = new Float32Array(N * 2);
      const half = new Float32Array(N * 2);
      const color = new Float32Array(N * 3);
      const top = new Float32Array(N * 3);
      const alpha = new Float32Array(N);
      const curtain = new Float32Array(N);
      LAYERS.forEach((layer, i) => {
        const p = pose(layer, t);
        // Sizes and transform origins: glows 82 x 34 vmax (like the CSS
        // fallback) turning around their center, curtains 58 x 72 vmax turning
        // around a point 80% down.
        const hw = (layer.curtain ? 29 : 41) * vmax;
        const hh = (layer.curtain ? 36 : 17) * vmax;
        const oy = layer.curtain ? 0.3 * 2 * hh : 0;
        const cx = (layer.left / 100) * W;
        const cy = (layer.top / 100) * H;
        // Screen = pivot + R * K * S * (q - origin); store the inverse of R *
        // K * S.
        const c = Math.cos((p.rot * Math.PI) / 180);
        const s = Math.sin((p.rot * Math.PI) / 180);
        const tk = Math.tan((p.skew * Math.PI) / 180);
        const a00 = c * p.sx;
        const a01 = (c * tk - s) * p.sy;
        const a10 = s * p.sx;
        const a11 = (s * tk + c) * p.sy;
        const det = a00 * a11 - a01 * a10;
        inv.set([a11 / det, -a01 / det, -a10 / det, a00 / det], i * 4);
        pivot.set([cx + (p.x / 100) * W, cy + oy + (p.y / 100) * H], i * 2);
        origin.set([0, oy], i * 2);
        half.set([hw, hh], i * 2);
        const shades = layer[theme];
        color.set(
          shades.rgb.map((v) => v / 255),
          i * 3,
        );
        top.set(
          (shades.top ?? shades.rgb).map((v) => v / 255),
          i * 3,
        );
        alpha[i] =
          (layer.curtain ? STRENGTH[theme].curtain : STRENGTH[theme].glow) * (layer.strength ?? 1);
        curtain[i] = layer.curtain ? 1 : 0;
      });
      gl.viewport(0, 0, el.width, el.height);
      gl.uniform1f(uniforms.uHeight, el.height);
      gl.uniform1f(uniforms.uDpr, el.height / H || dpr);
      gl.uniform3fv(uniforms.uBg, bg);
      gl.uniform4fv(uniforms.uInv, inv);
      gl.uniform2fv(uniforms.uPivot, pivot);
      gl.uniform2fv(uniforms.uOrigin, origin);
      gl.uniform2fv(uniforms.uHalf, half);
      gl.uniform3fv(uniforms.uColor, color);
      gl.uniform3fv(uniforms.uTop, top);
      gl.uniform1fv(uniforms.uAlpha, alpha);
      gl.uniform1fv(uniforms.uCurtain, curtain);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function loop(now: number) {
      frame = requestAnimationFrame(loop);
      if (now - last < FRAME_MS) return;
      last = now;
      draw(now / 1000);
    }

    function start() {
      cancelAnimationFrame(frame);
      if (!gl) return;
      if (motionQuery.matches) draw(0);
      else frame = requestAnimationFrame(loop);
    }

    // A still frame (reduced motion) must be redrawn when the window size
    // changes.
    const observer = new ResizeObserver(() => {
      if (motionQuery.matches) draw(0);
    });
    const onTheme = () => {
      readBg();
      if (motionQuery.matches) draw(0);
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(frame);
      gl = null;
    };
    const onRestored = () => {
      if (init()) start();
    };

    // A sparkle: a small four-pointed glint that flares up on a star and dies
    // away, turning a little. Skipped in the light theme, with "reduce motion",
    // and while the window is hidden.
    let sparkleTimer: ReturnType<typeof setTimeout> | undefined;
    const flashes = new SvelteMap<HTMLDivElement, Animation>();
    const rand = (a: number, b: number) => a + Math.random() * (b - a);

    function sparkle() {
      // A glint that is not flashing already (none free: no sparkle this time).
      const glint = sparkleEls.find((g) => g && flashes.get(g)?.playState !== 'running');
      if (!glint || !darkQuery.matches || motionQuery.matches || document.hidden) return;
      const W = window.innerWidth;
      const H = window.innerHeight;
      // A random star: a star of a group, in one of the tiles that cover the
      // window; a few tries to find one away from the edges (else no sparkle
      // this time).
      let x = -1;
      let y = -1;
      for (let i = 0; i < 30; i++) {
        const g = STAR_GROUPS[Math.floor(Math.random() * STAR_GROUPS.length)];
        const [sx, sy] = g.stars[Math.floor(Math.random() * g.stars.length)];
        const cx = (sx / 100) * g.w + Math.floor(Math.random() * Math.ceil(W / g.w)) * g.w;
        const cy = (sy / 100) * g.h + Math.floor(Math.random() * Math.ceil(H / g.h)) * g.h;
        const inside =
          cx >= W * SPARKLE_MARGIN &&
          cx <= W * (1 - SPARKLE_MARGIN) &&
          cy >= H * SPARKLE_MARGIN &&
          cy <= H * (1 - SPARKLE_MARGIN);
        if (inside) {
          x = cx;
          y = cy;
          break;
        }
      }
      if (x < 0) return;
      const turn = rand(-30, 30);
      const at = (scale: number, deg: number) =>
        `translate(${x}px, ${y}px) rotate(${deg}deg) scale(${scale})`;
      flashes.get(glint)?.cancel();
      const flash = glint.animate(
        [
          { transform: at(0.1, turn - 20), opacity: 0 },
          { transform: at(1, turn), opacity: 0.85, offset: 0.3 },
          { transform: at(0.1, turn + 25), opacity: 0 },
        ],
        { duration: rand(1000, 2600), easing: 'ease-in-out' },
      );
      flashes.set(glint, flash);
    }

    function scheduleSparkle() {
      sparkleTimer = setTimeout(
        () => {
          sparkle();
          scheduleSparkle();
        },
        rand(SPARKLE_WAIT_MS[0], SPARKLE_WAIT_MS[1]),
      );
    }

    // A shooting star: a short streak with a bright head, fading in and out,
    // flying at a slant through a point near the middle of the window (a
    // different path each time). Moved with transforms only (GPU); skipped like
    // the sparkle.
    let shootTimer: ReturnType<typeof setTimeout> | undefined;
    let shot: Animation | undefined;

    function shoot() {
      const star = shootingStarEl;
      if (!star || !darkQuery.matches || motionQuery.matches || document.hidden) return;
      const W = window.innerWidth;
      const H = window.innerHeight;
      // Down to the right or to the left, never flat.
      const angle = Math.random() < 0.5 ? rand(15, 38) : rand(142, 165);
      const rad = (angle * Math.PI) / 180;
      const distance = rand(0.3, 0.45) * W;
      // The middle of its flight: within 12% of the window's center.
      const mx = W * rand(0.38, 0.62);
      const my = H * rand(0.38, 0.62);
      const x = mx - (Math.cos(rad) * distance) / 2;
      const y = my - (Math.sin(rad) * distance) / 2;
      const at = (d: number, sx: number) =>
        `translate(${x}px, ${y}px) rotate(${angle}deg) translateX(${d}px) scaleX(${sx})`;
      shot?.cancel();
      shot = star.animate(
        [
          { transform: at(0, 0.2), opacity: 0 },
          { transform: at(distance * 0.2, 1), opacity: 0.6, offset: 0.2 },
          { transform: at(distance * 0.75, 0.8), opacity: 0.48, offset: 0.75 },
          { transform: at(distance, 0.3), opacity: 0 },
        ],
        { duration: rand(900, 1400), easing: 'cubic-bezier(0.3, 0, 0.6, 1)' },
      );
    }
    // Hour by hour: wait for the rest of the current hour, then a random moment
    // in the next one.
    let hourLeft = 0;

    function scheduleShoot() {
      const wait = hourLeft + Math.random() * SHOOTING_STAR_HOUR_MS;
      hourLeft = SHOOTING_STAR_HOUR_MS - (wait - hourLeft);
      shootTimer = setTimeout(() => {
        shoot();
        scheduleShoot();
      }, wait);
    }

    readBg();
    if (init()) start();
    else webgl = false;
    scheduleSparkle();
    scheduleShoot();
    // The burst's sparkles follow one another, a short random delay apart, each
    // at its own speed.
    const burstTimers = new SvelteSet<ReturnType<typeof setTimeout>>();
    const onShootingStar = () => {
      shoot();
      let delay = 0;
      for (let i = 0; i < BURST_SPARKLES; i++) {
        const timer = setTimeout(() => {
          burstTimers.delete(timer);
          sparkle();
        }, delay);
        burstTimers.add(timer);
        delay += rand(200, 450);
      }
    };
    window.addEventListener('tweakable:shooting-star', onShootingStar);
    observer.observe(el);
    darkQuery.addEventListener('change', onTheme);
    motionQuery.addEventListener('change', start);
    el.addEventListener('webglcontextlost', onLost);
    el.addEventListener('webglcontextrestored', onRestored);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(sparkleTimer);
      clearTimeout(shootTimer);
      shot?.cancel();
      window.removeEventListener('tweakable:shooting-star', onShootingStar);
      for (const flash of flashes.values()) flash.cancel();
      for (const timer of burstTimers) clearTimeout(timer);
      observer.disconnect();
      darkQuery.removeEventListener('change', onTheme);
      motionQuery.removeEventListener('change', start);
      el.removeEventListener('webglcontextlost', onLost);
      el.removeEventListener('webglcontextrestored', onRestored);
    };
  });
</script>

<div class="aurora" aria-hidden="true">
  <div class="sky">
    <canvas bind:this={canvas}></canvas>
    {#if !webgl}
      {#each ['a', 'b', 'c', 'd', 'e'] as glow (glow)}
        <div class="fallback glow-{glow}"></div>
      {/each}
    {/if}
    {#each STAR_GROUPS as group (group.id)}
      <div class="stars stars-{group.id}" style={starsStyle(group)}></div>
    {/each}
    {#each { length: SPARKLE_COUNT }, i (i)}
      <div class="sparkle" bind:this={sparkleEls[i]}></div>
    {/each}
    <div class="shooting-star" bind:this={shootingStarEl}></div>
  </div>
</div>

<style>
  .aurora {
    position: fixed;
    inset: 0;
    /*
     * Behind the page (the page's panels are see-through while the aurora is
     * on).
     */
    z-index: -1;
    overflow: hidden;
    pointer-events: none;
    background: var(--bg);
    /* Strength of the stars (none in the light theme). */
    --star-alpha: 0;
  }
  @media (prefers-color-scheme: dark) {
    .aurora {
      --star-alpha: 0.3;
    }
  }
  /*
   * The sky fades in when switched on (the base color under it is there at
   * once: no flash).
   */
  .sky {
    position: absolute;
    inset: 0;
    animation: aurora-in 1.6s ease-out;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }

  /*
   * The CSS fallback (no WebGL): the five glows as wide, flat, soft ellipses,
   * drawn at full strength and dimmed through their opacity (fewer rounding
   * steps than a faint gradient).
   */
  .fallback {
    position: absolute;
    width: 82vmax;
    height: 34vmax;
    margin: -17vmax 0 0 -41vmax;
    border-radius: 50%;
    background: radial-gradient(
      ellipse at center,
      rgb(var(--rgb) / 0.9) 0%,
      rgb(var(--rgb) / 0.75) 20%,
      rgb(var(--rgb) / 0.42) 40%,
      rgb(var(--rgb) / 0.15) 55%,
      transparent 70%
    );
    opacity: calc(0.095 * var(--strength, 1));
    will-change: transform;
    animation: drift 16s ease-in-out infinite alternate;
  }
  .glow-a {
    --rgb: 37 99 235;
    left: 12%;
    top: 35%;
    animation-delay: -2s;
  }
  .glow-b {
    --rgb: 56 132 222;
    left: 82%;
    top: 45%;
    animation-duration: 19s;
    animation-delay: -7s;
    animation-direction: alternate-reverse;
  }
  .glow-c {
    --rgb: 92 96 190;
    left: 72%;
    top: 92%;
    animation-duration: 18s;
    animation-delay: -4s;
  }
  .glow-d {
    --rgb: 52 150 170;
    left: 55%;
    top: 12%;
    animation-duration: 21s;
    animation-delay: -14s;
    animation-direction: alternate-reverse;
  }
  .glow-e {
    --rgb: 70 90 210;
    --strength: 0.6;
    left: 14%;
    top: 88%;
    animation-duration: 20s;
    animation-delay: -11s;
    animation-direction: alternate-reverse;
  }
  @media (prefers-color-scheme: dark) {
    .fallback {
      opacity: calc(0.165 * var(--strength, 1));
    }
    .glow-a {
      --rgb: 18 48 178;
    }
    .glow-b {
      --rgb: 8 96 170;
    }
    .glow-c {
      --rgb: 46 30 160;
    }
    .glow-d {
      --rgb: 6 108 134;
    }
    .glow-e {
      --rgb: 34 40 168;
    }
  }
  @keyframes drift {
    0% {
      transform: translate(-12vw, -6vh) rotate(-14deg) scale(1);
    }
    50% {
      transform: translate(8vw, 10vh) rotate(6deg) scale(1.25, 0.85);
    }
    100% {
      transform: translate(18vw, -4vh) rotate(-4deg) scale(0.9, 1.1);
    }
  }

  /*
   * Stars: tiny dots repeated over the sky (STAR_GROUPS), in four groups that
   * each pulse - brighten, then fade back - on their own beat, so the sky never
   * pulses all at once.
   */
  .stars {
    position: absolute;
    inset: 0;
    opacity: var(--star-alpha);
    animation: pulse 7s ease-in-out infinite;
  }
  .stars-1b {
    animation-duration: 8.8s;
    animation-delay: -3.5s;
  }
  .stars-2a {
    animation-duration: 8s;
    animation-delay: -5.3s;
  }
  .stars-2b {
    animation-duration: 10.4s;
    animation-delay: -1.8s;
  }
  @keyframes pulse {
    0%,
    100% {
      opacity: calc(var(--star-alpha) * 0.3);
    }
    50% {
      opacity: calc(var(--star-alpha) * 1.5);
    }
  }

  /*
   * The shooting star: a thin streak fading in toward its head (the right end,
   * the way it flies), placed and moved by shoot(). Hidden between flights.
   */
  .shooting-star {
    position: absolute;
    left: 0;
    top: 0;
    width: 150px;
    height: 1.5px;
    margin-left: -150px;
    transform-origin: 100% 50%;
    border-radius: 1px;
    background: linear-gradient(
      to right,
      rgb(255 255 255 / 0) 0%,
      rgb(200 220 255 / 0.25) 55%,
      rgb(255 255 255 / 0.75) 100%
    );
    opacity: 0;
    pointer-events: none;
    will-change: transform, opacity;
  }
  .shooting-star::after {
    content: '';
    position: absolute;
    right: -1.5px;
    top: -1.25px;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: radial-gradient(circle, rgb(255 255 255 / 0.9) 0%, rgb(255 255 255 / 0) 70%);
  }

  /*
   * The sparkle: a tiny four-pointed glint (two thin crossing streaks and a
   * soft core), centered on its spot and moved by sparkle(). Hidden between
   * flashes.
   */
  .sparkle {
    position: absolute;
    left: -9px;
    top: -9px;
    width: 18px;
    height: 18px;
    opacity: 0;
    pointer-events: none;
    will-change: transform, opacity;
    background: radial-gradient(
      circle,
      rgb(255 255 255 / 0.9) 0%,
      rgb(200 220 255 / 0.3) 22%,
      transparent 50%
    );
  }
  .sparkle::before,
  .sparkle::after {
    content: '';
    position: absolute;
    left: 0;
    top: 8.25px;
    width: 18px;
    height: 1.5px;
    background: linear-gradient(
      to right,
      transparent 0%,
      rgb(220 232 255 / 0.85) 50%,
      transparent 100%
    );
  }
  .sparkle::after {
    transform: rotate(90deg);
  }

  @keyframes aurora-in {
    from {
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .fallback,
    .stars {
      animation: none;
    }
  }
</style>
