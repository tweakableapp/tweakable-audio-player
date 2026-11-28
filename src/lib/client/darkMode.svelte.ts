// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// darkMode.svelte.ts - whether the app is showing its dark theme right now:
// Settings > Appearance > Theme "Dark", or "System" while the OS is dark (the
// main process sets nativeTheme from the theme, which the page sees as
// prefers-color-scheme). Followed live, for what only suits the dark theme
// (the aurora effect).
//==============================================================================

export const darkMode = $state({ on: false });

let following = false;

/**
 * Start following the theme (once per window; safe to call from any
 * component).
 */
export function followDarkMode(): void {
  if (following || typeof window === 'undefined') return;
  following = true;
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  darkMode.on = query.matches;
  query.addEventListener('change', (e) => (darkMode.on = e.matches));
}
