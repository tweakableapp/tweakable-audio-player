<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // Ufo.svelte - an easter egg: a song by The Shaggs (or The Spaggs) starting
  // to play (Player.svelte sends the window event "tweakable:ufo") brings a
  // flying saucer, a metal disc seen a little from above, white lights turning
  // around its rim, driven by a pink worm popping out of a hatch on top of its
  // dome. Small and far at first, it drifts in slowly from the left, growing as
  // it nears the window's center, hovers there a few seconds, its lights
  // spinning faster, its beam on, then darts away toward the top right. The
  // worm looks around the whole way, from the moment the saucer appears. It
  // flies in front of everything and never takes a click. With reduced motion,
  // it only fades in and out near the center.
  //============================================================================

  import { onMount, tick } from 'svelte';

  /**
   * How long each part lasts (ms).
   */
  const FLY_IN_MS = 5_500;
  const HOVER_MS = 2_600;
  const EXIT_MS = 700;
  /**
   * Its size far away (as it comes in) and as it leaves, against its full size
   * near the center.
   */
  const FAR_SCALE = 0.3;
  const GONE_SCALE = 0.2;
  /**
   * The lights around the rim, and how fast they turn (radians per second) as
   * it flies / hovers.
   */
  const LIGHT_COUNT = 12;
  const SPIN = { flying: 0.9, hovering: 2.6 };
  let flying = $state(false);
  let hovering = $state(false);
  let ufoEl: HTMLDivElement | undefined = $state();
  /**
   * The rim's turn (radians): its lights go round, only the front half
   * showing - brighter in the middle, fading toward the sides as they turn
   * away.
   */
  let spin = $state(0);
  const lights = $derived(
    Array.from({ length: LIGHT_COUNT }, (_, i) => {
      const a = spin + (i * 2 * Math.PI) / LIGHT_COUNT;
      return { i, x: 60 + 55 * Math.cos(a), y: 25 + 11 * Math.sin(a), front: Math.sin(a) };
    }).filter((light) => light.front > 0.04),
  );

  onMount(() => {
    let current: Animation | null = null;
    let gone = false;
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    // Run one animation of the saucer to its end; false if it was cut short
    // (the page left).
    async function play(el: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      current = el.animate(keyframes, { fill: 'forwards', ...options });
      try {
        await current.finished;
        return !gone;
      } catch {
        return false;
      }
    }

    // Turning the rim while it flies (not with reduced motion).
    let spinFrame = 0;

    function spinning(on: boolean) {
      cancelAnimationFrame(spinFrame);
      if (!on || motionQuery.matches) return;
      let last = performance.now();
      const step = (now: number) => {
        const speed = hovering ? SPIN.hovering : SPIN.flying;
        spin = (spin + ((now - last) / 1000) * speed) % (2 * Math.PI);
        last = now;
        spinFrame = requestAnimationFrame(step);
      };
      spinFrame = requestAnimationFrame(step);
    }

    async function fly() {
      if (flying) return;
      flying = true;
      await tick();
      const el = ufoEl;
      if (!el || gone) return;
      spinning(true);
      const W = window.innerWidth;
      const H = window.innerHeight;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      // Where it hovers: near the center, a little above it.
      const cx = W / 2 - w / 2;
      const cy = H * 0.42 - h / 2;
      const at = (x: number, y: number, deg = 0, scale = 1) =>
        `translate(${x}px, ${y}px) rotate(${deg}deg) scale(${scale})`;
      const reduced = motionQuery.matches;

      // 1. In: slowly from beyond the left edge on a gentle wave, leaning a
      //    little into its flight, growing as it comes closer.
      const startX = -w;
      const startY = cy + H * 0.1;
      const flyIn: Keyframe[] = reduced
        ? [
            { transform: at(cx, cy), opacity: 0 },
            { transform: at(cx, cy), opacity: 1 },
          ]
        : [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => ({
            offset: t,
            transform: at(
              startX + (cx - startX) * t,
              startY + (cy - startY) * t + Math.sin(t * Math.PI * 2) * H * 0.03,
              4 * (1 - t),
              FAR_SCALE + (1 - FAR_SCALE) * t,
            ),
            opacity: t === 0 ? 0 : 1,
          }));
      const inOk = await play(el, flyIn, {
        duration: reduced ? 600 : FLY_IN_MS,
        easing: reduced ? 'ease-out' : 'cubic-bezier(0.25, 0.5, 0.35, 1)',
      });
      if (!inOk) return;

      // 2. Hover: the lights turn faster, the beam on, a slight bob.
      hovering = true;
      const hoverOk = await play(
        el,
        reduced
          ? [{ transform: at(cx, cy) }, { transform: at(cx, cy) }]
          : [
              { transform: at(cx, cy) },
              { transform: at(cx, cy - 4, -0.6) },
              { transform: at(cx, cy + 2, 0.6) },
              { transform: at(cx, cy - 3, 0) },
              { transform: at(cx, cy) },
            ],
        { duration: HOVER_MS, easing: 'ease-in-out' },
      );
      hovering = false;
      if (!hoverOk) return;

      // 3. Out: a short dip, then gone toward the top right, shrinking into the
      //    distance.
      const outOk = await play(
        el,
        reduced
          ? [
              { transform: at(cx, cy), opacity: 1 },
              { transform: at(cx, cy), opacity: 0 },
            ]
          : [
              { offset: 0, transform: at(cx, cy, 0, 1), opacity: 1 },
              { offset: 0.2, transform: at(cx - 6, cy + 6, 2, 1), opacity: 1 },
              { offset: 1, transform: at(W + w, -h * 2, -12, GONE_SCALE), opacity: 0.3 },
            ],
        {
          duration: reduced ? 600 : EXIT_MS,
          easing: reduced ? 'ease-in' : 'cubic-bezier(0.55, 0, 0.9, 0.5)',
        },
      );
      if (!outOk) return;
      spinning(false);
      current?.cancel();
      current = null;
      flying = false;
    }

    const onUfo = () => void fly();
    window.addEventListener('tweakable:ufo', onUfo);
    return () => {
      gone = true;
      window.removeEventListener('tweakable:ufo', onUfo);
      spinning(false);
      current?.cancel();
    };
  });
</script>

{#if flying}
  <div class="ufo-layer" aria-hidden="true">
    <div class="ufo" class:hovering bind:this={ufoEl}>
      <div class="beam"></div>
      <svg viewBox="0 0 120 50" width="104" height="43">
        <defs>
          <radialGradient id="ufo-top" cx="0.42" cy="0.3" r="0.75">
            <stop offset="0" stop-color="#f6f7f9" />
            <stop offset="0.55" stop-color="#c9ced5" />
            <stop offset="1" stop-color="#8e949d" />
          </radialGradient>
          <linearGradient id="ufo-rim" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#8f959e" />
            <stop offset="0.6" stop-color="#50555d" />
            <stop offset="1" stop-color="#383c42" />
          </linearGradient>
          <linearGradient id="ufo-belly" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#5c6169" />
            <stop offset="1" stop-color="#2e3136" />
          </linearGradient>
          <linearGradient id="ufo-dome" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#ffffff" stop-opacity="0.95" />
            <stop offset="0.6" stop-color="#d2d8df" stop-opacity="0.92" />
            <stop offset="1" stop-color="#99a2ad" />
          </linearGradient>
          <!-- The worm: lit from the left, like the dome. -->
          <linearGradient id="ufo-worm" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#ffa3cb" />
            <stop offset="0.55" stop-color="#ff6fae" />
            <stop offset="1" stop-color="#c9437f" />
          </linearGradient>
          <filter id="ufo-light-glow" x="-300%" y="-300%" width="700%" height="700%">
            <feGaussianBlur stdDeviation="1.3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="ufo-soft" x="-50%" y="-200%" width="200%" height="500%">
            <feGaussianBlur stdDeviation="1.4" />
          </filter>
        </defs>
        <!-- The underside's bulge, the rim's edge, then the top surface over
             them. -->
        <ellipse cx="60" cy="32" rx="27" ry="7" fill="url(#ufo-belly)" />
        <ellipse cx="60" cy="27" rx="56" ry="11" fill="url(#ufo-rim)" />
        <ellipse cx="60" cy="23" rx="56" ry="11" fill="url(#ufo-top)" />
        <ellipse
          cx="60"
          cy="22.5"
          rx="40"
          ry="7.6"
          fill="none"
          stroke="#7d848e"
          stroke-width="0.5"
          opacity="0.45"
        />
        <!-- The dome: its seam on the surface, the glass, a reflection. -->
        <ellipse cx="60" cy="21.5" rx="18.6" ry="3.6" fill="#7f8792" opacity="0.6" />
        <path d="M42 21.5 C43 9 77 9 78 21.5 A18 3.4 0 0 1 42 21.5 Z" fill="url(#ufo-dome)" />
        <path
          d="M48 17.5 C49.5 15.2 52.5 13.9 56 13.6"
          fill="none"
          stroke="#fff"
          stroke-width="0.9"
          stroke-linecap="round"
          opacity="0.85"
        />
        <!-- The driver: a pink worm out of a hatch on top of the dome. -->
        <ellipse cx="60" cy="12.4" rx="4.4" ry="1.2" fill="#2e3136" />
        <g class="worm">
          <path
            d="M57.4 12.6 C57.2 8.6 58 5 59.6 1.6 L65 2.6 C63.6 5.6 62.7 8.8 62.6 12.6 Z"
            fill="url(#ufo-worm)"
            stroke="#2b2233"
            stroke-width="0.7"
            stroke-linejoin="round"
          />
          <g fill="none" stroke="#c9437f" stroke-width="0.55" stroke-linecap="round">
            <path d="M57.5 10.4 Q60 11.3 62.6 10.4" />
            <path d="M57.8 8 Q60.2 8.9 62.9 8.1" />
            <path d="M58.4 5.7 Q60.8 6.6 63.6 5.9" />
          </g>
          <ellipse
            cx="62.6"
            cy="-1.6"
            rx="5.6"
            ry="4.6"
            transform="rotate(14 62.6 -1.6)"
            fill="url(#ufo-worm)"
            stroke="#2b2233"
            stroke-width="0.7"
          />
          <ellipse cx="59.4" cy="0" rx="1.1" ry="0.6" fill="#c9437f" opacity="0.55" />
          <ellipse cx="61.7" cy="-2.6" rx="0.75" ry="1.05" fill="#2b2233" />
          <ellipse cx="65" cy="-1.9" rx="0.75" ry="1.05" fill="#2b2233" />
          <circle cx="61.9" cy="-3" r="0.28" fill="#fff" />
          <circle cx="65.2" cy="-2.3" r="0.28" fill="#fff" />
          <path
            d="M60.7 -4.4 L62.5 -3.7 M64.4 -3.2 L66.2 -3.5"
            fill="none"
            stroke="#2b2233"
            stroke-width="0.5"
            stroke-linecap="round"
          />
          <path
            d="M61.4 0.4 Q63.2 2 65.4 0.9"
            fill="none"
            stroke="#2b2233"
            stroke-width="0.6"
            stroke-linecap="round"
          />
        </g>
        <!-- The hatch's front lip, over the worm's base. -->
        <path
          d="M55.6 12.4 A4.4 1.2 0 0 0 64.4 12.4"
          fill="none"
          stroke="#c9ced5"
          stroke-width="0.8"
        />
        <!-- A light under its belly, stronger while the beam is on. -->
        <ellipse
          class="belly-light"
          cx="60"
          cy="38.6"
          rx="8"
          ry="1.6"
          fill="#eafff1"
          filter="url(#ufo-soft)"
        />
        <!-- The lights going round the rim. -->
        <g filter="url(#ufo-light-glow)">
          {#each lights as light (light.i)}
            <circle
              cx={light.x}
              cy={light.y}
              r={0.6 + 0.6 * light.front}
              fill="#fff"
              opacity={0.2 + 0.8 * light.front}
            />
          {/each}
        </g>
      </svg>
    </div>
  </div>
{/if}

<style>
  /* In front of everything, dialogs included. */
  .ufo-layer {
    position: fixed;
    inset: 0;
    z-index: 2000;
    overflow: hidden;
    pointer-events: none;
  }
  .ufo {
    position: absolute;
    left: 0;
    top: 0;
    will-change: transform, opacity;
    filter: drop-shadow(0 3px 5px rgba(0, 0, 0, 0.28));
  }
  /* The worm's head rises above the drawing's box. */
  svg {
    display: block;
    position: relative;
    overflow: visible;
  }

  /*
   * The worm looks around, turning on its hatch, the whole flight long (one
   * animation from start to end, so it never jumps when the saucer stops to
   * hover).
   */
  .worm {
    transform-box: view-box;
    transform-origin: 60px 12.4px;
    animation: worm-look 0.65s ease-in-out infinite alternate;
  }
  @keyframes worm-look {
    from {
      transform: rotate(-7deg);
    }
    to {
      transform: rotate(5deg);
    }
  }

  .belly-light {
    opacity: 0.35;
    transition: opacity 0.5s ease;
  }
  .hovering .belly-light {
    opacity: 1;
  }

  /* A soft beam below the saucer, only while it hovers. */
  .beam {
    position: absolute;
    left: 50%;
    top: 33px;
    width: 96px;
    height: 120px;
    transform: translateX(-50%);
    clip-path: polygon(38% 0, 62% 0, 100% 100%, 0 100%);
    background: linear-gradient(to bottom, rgba(170, 255, 200, 0.55), rgba(170, 255, 200, 0));
    opacity: 0;
    transition: opacity 0.35s ease;
  }
  .hovering .beam {
    opacity: 1;
    animation: beam-flicker 0.5s ease-in-out infinite alternate;
  }
  @keyframes beam-flicker {
    from {
      opacity: 0.7;
    }
    to {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hovering .beam,
    .worm {
      animation: none;
    }
  }
</style>
