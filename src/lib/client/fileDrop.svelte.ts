// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// fileDrop.svelte.ts - makes an element accept files dragged from the file
// manager - and, if asked, streams dragged from the Streams list.
//
//   const zone = new FileDropZone(
//     (files) => ...,
//     (streamId) => ..., // 2nd one optional
//   );
//   <div class="ui-drop-zone" class:dragging={zone.active} {...zone.handlers}>
//     ... {#if zone.active}<div class="ui-drop-hint">Drop to ...</div>{/if}
//   </div>
//
// `active` is true while something it accepts is dragged over the element
// (styles: .ui-drop-zone / .ui-drop-hint in ui.css). dragenter / dragleave also
// fire for every child element crossed, hence the counter. Other drags (text, a
// link, a stream where none is wanted) are ignored, and a drop handled here is
// marked handled (preventDefault), so the page-wide "refuse drops" guard in
// +page.svelte lets it through.
//==============================================================================

/**
 * The drag data type of a stream dragged from the Streams list (its value: the
 * stream's id).
 */
export const STREAM_DRAG_TYPE = 'application/x-tweakable-stream';

export class FileDropZone {
  #depth = $state(0);
  #onFiles: (files: File[]) => void;
  #onStream: ((streamId: number) => void) | undefined;

  constructor(onFiles: (files: File[]) => void, onStream?: (streamId: number) => void) {
    this.#onFiles = onFiles;
    this.#onStream = onStream;
  }

  get active() {
    return this.#depth > 0;
  }

  #isStream = (e: DragEvent) =>
    !!this.#onStream && !!e.dataTransfer?.types.includes(STREAM_DRAG_TYPE);
  #accepts = (e: DragEvent) => hasFiles(e) || this.#isStream(e);

  handlers = {
    ondragenter: (e: DragEvent) => {
      if (!this.#accepts(e)) return;
      e.preventDefault();
      this.#depth++;
    },
    ondragover: (e: DragEvent) => {
      if (!this.#accepts(e)) return;
      e.preventDefault(); // allows the drop
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    },
    ondragleave: (e: DragEvent) => {
      if (this.#accepts(e)) this.#depth = Math.max(0, this.#depth - 1);
    },
    ondrop: (e: DragEvent) => {
      if (!this.#accepts(e)) return;
      e.preventDefault();
      this.#depth = 0;
      if (this.#isStream(e)) {
        const id = Number(e.dataTransfer?.getData(STREAM_DRAG_TYPE));
        if (Number.isInteger(id)) this.#onStream?.(id);
        return;
      }
      this.#onFiles([...(e.dataTransfer?.files ?? [])]);
    },
  };
}

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');

/**
 * The absolute paths on disk of dropped files / folders (the page only gets
 * File objects; the app's preload bridge knows their paths). Unknown ones are
 * left out.
 */
export function pathsOf(files: File[]): string[] {
  return files.map((f) => window.tweakable?.pathForFile?.(f) ?? '').filter(Boolean);
}
