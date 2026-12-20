<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts" module>
  //============================================================================
  // Icon.svelte - the app's icons, in ONE place: each is a 24x24 SVG path
  // (Material-style; another grid is listed in VIEW_BOXES), drawn in the
  // current text color (`fill: currentColor`) so it follows the theme and
  // hover colors.
  // Add an icon by adding its path here, then use <Icon name="..." />.
  //============================================================================

  const PATHS = {
    play: 'M8 5v14l11-7z',
    pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
    stop: 'M6 6h12v12H6z',
    previous: 'M6 6h2v12H6zm3.5 6 8.5 6V6z',
    next: 'M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z',
    volume:
      'M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z',
    muted:
      'M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z',
    add: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
    /**
     * A clock with a turning-back arrow: the Playlist bar's "Recent" menu.
     */
    history:
      'M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42A8.954 8.954 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z',
    close:
      'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
    folder:
      'M20 6h-8l-2-2H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 12H4V8h16v10z',
    music: 'M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z',
    /**
     * Three dots in a column: the Playlist's column resize handles. On a 48x48
     * grid (round dots of radius 1.5 + a 4-wide stroke, drawn filled).
     */
    'column-divider':
      'M20.5 8.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0Z' +
      'M20.5 24a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0Z' +
      'M20.5 39.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0Z',
  } as const;

  export type IconName = keyof typeof PATHS;

  /**
   * The icons not drawn on the 24x24 grid: their viewBox.
   */
  const VIEW_BOXES: Partial<Record<IconName, string>> = {
    'column-divider': '0 0 48 48',
  };
</script>

<script lang="ts">
  interface Props {
    name: IconName;
    /**
     * Width + height, in CSS pixels.
     */
    size?: number;
  }
  const { name, size = 20 }: Props = $props();
</script>

<svg
  class="icon"
  width={size}
  height={size}
  viewBox={VIEW_BOXES[name] ?? '0 0 24 24'}
  aria-hidden="true"
  focusable="false"
>
  <path d={PATHS[name]} />
</svg>

<style>
  .icon {
    flex: none;
    fill: currentColor;
  }
</style>
