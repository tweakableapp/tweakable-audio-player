// SPDX-License-Identifier: LicenseRef-Tweakable
// Copyright (c) Tweakable - https://tweakable.app/license
//==============================================================================
// imageResize.ts - shrinks a picked image before it is stored, so the app's
// database stays small: at most `max` px on its longer side (a smaller image
// keeps its size), re-encoded as WebP, which keeps transparency (radio logos
// often have some). Any image the page can show works: PNG, JPEG, GIF (first
// frame), WebP, SVG...
//==============================================================================

/**
 * The image in `file`, at most `max` px wide and tall, as a WebP Blob. Rejects
 * if not an image.
 */
export async function shrinkImage(file: Blob, max = 600): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode(); // rejects when the file is not an image the page can show
    // An SVG may have no size of its own: draw it at `max`.
    const w0 = img.naturalWidth || max;
    const h0 = img.naturalHeight || max;
    const scale = Math.min(1, max / Math.max(w0, h0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/webp', 0.9),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
