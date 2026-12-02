// Finding the wall's markers off the main thread (see markers.js), so the program never waits on it.
// In: a camera picture (shrunk), the screen's colours, the wall's layout. Out: where the wall is.
import { detectMarkers, fitWall, parseLayout } from './markers.js';

let cv = null, g = null, layout = null, layoutCodeNow = '';
const cbcr = (r, gg, b) => {
  const y = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
  return [(b - y) / 1.8556, (r - y) / 1.5748];
};
self.onmessage = (e) => {
  const { id, bmp, k1, k2, reach, layoutCode } = e.data;
  const w = bmp.width, h = bmp.height;
  let result = { id, H: null, quads: [], used: 0, w, h };
  try {
    if (layoutCode !== layoutCodeNow) {
      layoutCodeNow = layoutCode;
      layout = parseLayout(layoutCode);
    }
    if (!layout) throw new Error('no layout');
    if (!cv || cv.width !== w || cv.height !== h) {
      cv = new OffscreenCanvas(w, h);
      g = cv.getContext('2d', { willReadFrequently: true });
    }
    g.drawImage(bmp, 0, 0);
    const px = g.getImageData(0, 0, w, h).data, N = w * h;
    // the shade that tells marker from wall: brightness weighted toward the screen's own colour
    // (green's own channel on a green screen, blue's on a blue one), and which pixels are the screen
    const sum = k1[0] + k1[1] + k1[2] || 1, wr = k1[0] / sum, wg = k1[1] / sum, wb = k1[2] / sum;
    const q1 = cbcr(k1[0] / 255, k1[1] / 255, k1[2] / 255), q2 = k2 ? cbcr(k2[0] / 255, k2[1] / 255, k2[2] / 255) : q1;
    const gray = new Uint8Array(N), mask = new Uint8Array(N), r2 = reach * reach;
    for (let i = 0, j = 0; i < N; i++, j += 4) {
      const R = px[j], G = px[j + 1], B = px[j + 2];
      gray[i] = Math.min(255, R * wr + G * wg + B * wb);
      const [cb, cr] = cbcr(R / 255, G / 255, B / 255);
      mask[i] = (cb - q1[0]) ** 2 + (cr - q1[1]) ** 2 < r2 || (cb - q2[0]) ** 2 + (cr - q2[1]) ** 2 < r2 ? 1 : 0;
    }
    const found = detectMarkers(gray, w, h, { shade: layout.shade, maxId: layout.cols * layout.rows, mask });
    const fit = fitWall(layout, found);
    const S = (H) => [H[0] / w, H[1] / w, H[2] / w, H[3] / h, H[4] / h, H[5] / h, H[6], H[7], H[8]]; // (pixels → 0–1)
    result = { id, H: fit ? S(fit.H) : null, used: fit?.used || 0, quads: found.map((m) => m.corners.map(([x, y]) => [x / w, y / h])), w, h };
  } catch (err) {
    result.error = String(err?.message || err);
  }
  bmp.close?.();
  self.postMessage(result);
};
