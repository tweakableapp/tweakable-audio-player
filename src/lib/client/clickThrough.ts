// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// clickThrough.ts - a control that goes away when clicked (a Recent playlists
// menu row, the Continue bar) may get a double-click out of habit: the Streams
// list and the Playlist play on a double-click. Its second click would then
// land on what was under it - a Playlist row, which it would play from its
// start. swallowSecondClick() drops that second click.
//==============================================================================

/**
 * How long after the first click its second one is still swallowed, in ms (a
 * double-click's usual time limit).
 */
const DOUBLE_CLICK_MS = 600;

const MOUSE_EVENTS = ['mousedown', 'mouseup', 'click', 'dblclick'] as const;

/**
 * Call it from the click handler of a control that goes away when clicked: the
 * second click of a double-click on it (mouse events whose click count is 2
 * or more, and its dblclick), within DOUBLE_CLICK_MS, reaches nothing. A new
 * single click ends it at once and goes through.
 */
export function swallowSecondClick(): void {
  const until = performance.now() + DOUBLE_CLICK_MS;
  const onMouse = (e: MouseEvent) => {
    if (performance.now() > until || (e.type !== 'dblclick' && e.detail < 2)) {
      done();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dblclick') done();
  };
  const timer = setTimeout(done, DOUBLE_CLICK_MS);

  function done() {
    clearTimeout(timer);
    for (const type of MOUSE_EVENTS) window.removeEventListener(type, onMouse, true);
  }
  for (const type of MOUSE_EVENTS) window.addEventListener(type, onMouse, true);
}
