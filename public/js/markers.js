// Wall markers: square codes cut in a second shade of the key colour and stuck on a green (or blue)
// screen, so the keyer can see where the wall is and pin a background to it as the camera moves,
// while both shades key out. (A virtual set's tracking pattern, from a vinyl cutter.)
//
// A marker is 6 × 6 cells: a ring of marker-shade cells, and 4 × 4 data cells inside it (marker
// shade = 1). Around it is at least one cell of plain wall. 130 codes, chosen so any two differ in
// at least 4 cells however either is turned, and none looks like itself turned: one wrong cell is
// put right, two are caught. A marker's number is its place on the wall (row × columns + column),
// so the wall's layout (its code) is all the studio needs to know where each one is.
//
// Shared by the marker sheet (/markers), the detector (in a worker, markers-worker.js) and the tests.

/** The codes: bit (y × 4 + x) is data cell (x, y), 1 = marker shade. */
export const CODES = [
  0xf037, 0x2ac2, 0x5584, 0xd5ca, 0x1055, 0x3b17, 0x65d9, 0x909b, 0x4b6c, 0xcbb2, 0xf674, 0x5bc1, 0xb145, 0x96d8, 0xa72d, 0x0c7a,
  0xfcb1, 0x373c, 0x8cc0, 0x1ccf, 0x7253, 0xc7d7, 0xf299, 0x82a8, 0x12b7, 0x3d79, 0x92fd, 0x230c, 0x4dce, 0x7890, 0xce14, 0x18f4,
  0xc3fc, 0x2949, 0x7ecd, 0xd451, 0x6a9d, 0xa5b4, 0x4618, 0x2193, 0xcc9b, 0x177b, 0xfd9a, 0x62e7, 0x8da9, 0x13a0, 0x344a, 0xdf52,
  0xd53a, 0x0fc5, 0xc10a, 0x0bea, 0x9c85, 0x227c, 0xddd9, 0x98aa, 0x7e3d, 0x1ea1, 0x1489, 0x4fa0, 0x3533, 0x9b0c, 0xb19e, 0x2740,
  0xf92f, 0xef17, 0x39f7, 0x0c43, 0x8b10, 0x45e1, 0x1107, 0x2dd6, 0x99ec, 0x6512, 0x70fc, 0x3847, 0x1dda, 0xd55c, 0xb0d7, 0x556f,
  0x8ff6, 0xe401, 0xadae, 0xb3eb, 0x7f11, 0x854e, 0xba81, 0x6c7c, 0xef24, 0x102b, 0x9dd4, 0x6781, 0xe4d5, 0x5148, 0xe820, 0xb82c,
  0xc58f, 0x0c94, 0xaddd, 0xf5c7, 0xcd30, 0xdec7, 0x9a13, 0x7b3b, 0x1270, 0x3f94, 0xc759, 0xe04d, 0xeabe, 0x9a20, 0x19a3, 0x3a38,
  0x248f, 0xc136, 0x0e9a, 0x49b1, 0x1b8f, 0x0728, 0x0d50, 0xd8cb, 0x00f8, 0x7868, 0x7d2c, 0x4e8f, 0x17ce, 0xc67a, 0xf55b, 0x396e,
  0xeb91, 0x3c01,
];
export const CELLS = 6; // across a marker, ring included

/** A code turned a quarter clockwise: cell (x, y) goes to (3 − y, x). */
export function turn(c) {
  let r = 0;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((c >> (y * 4 + x)) & 1) r |= 1 << (x * 4 + (3 - y));
  return r;
}
const TURNS = CODES.map((c) => {
  const a = [c];
  for (let k = 1; k < 4; k++) a.push(turn(a[k - 1]));
  return a;
});
const ones = (v) => {
  let n = 0;
  for (; v; n++) v &= v - 1;
  return n;
};

/** Marker `id`'s 36 cells, row by row, true = marker shade. */
export function cellsOf(id) {
  const c = CODES[id], out = [];
  for (let y = 0; y < CELLS; y++) {
    for (let x = 0; x < CELLS; x++) {
      const ring = x === 0 || y === 0 || x === CELLS - 1 || y === CELLS - 1;
      out.push(ring || !!((c >> ((y - 1) * 4 + (x - 1))) & 1));
    }
  }
  return out;
}

// ---------------------------------------------------------------- the wall's layout ----

/**
 * A wall of markers: a grid, centred, with a margin of plain wall all round. (On an oval pop-up
 * screen, only the markers wholly inside the oval.) Sizes in cm.
 * @param {{w:number,h:number,size:number,pitch:number,shape?:'rect'|'oval',shade?:'darker'|'lighter'}} o
 */
export function makeLayout(o) {
  const w = +o.w, h = +o.h, size = +o.size, pitch = Math.max(+o.pitch, size * (CELLS + 2) / CELLS);
  const shape = o.shape === 'oval' ? 'oval' : 'rect', shade = o.shade === 'lighter' ? 'lighter' : 'darker';
  const margin = Math.max(size / CELLS * 1.5, 3);
  const fit = (len) => Math.max(0, Math.floor((len - 2 * margin - size) / pitch) + 1);
  const cols = fit(w), rows = fit(h);
  const ox = (w - ((cols - 1) * pitch + size)) / 2, oy = (h - ((rows - 1) * pitch + size)) / 2;
  const L = { w, h, size, pitch, shape, shade, cols, rows, ox, oy, markers: [] };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const id = r * cols + c, x = ox + c * pitch, y = oy + r * pitch;
      if (id >= CODES.length) continue;
      if (shape === 'oval') {
        // (all four corners inside the oval, a margin in from its edge)
        const ax = w / 2 - margin, ay = h / 2 - margin;
        const inside = [[x, y], [x + size, y], [x + size, y + size], [x, y + size]].every(([px, py]) => ((px - w / 2) / ax) ** 2 + ((py - h / 2) / ay) ** 2 <= 1);
        if (!inside) continue;
      }
      L.markers.push({ id, col: c, row: r, x, y });
    }
  }
  L.tooMany = rows * cols > CODES.length;
  return L;
}
const num = (v) => String(+(+v).toFixed(1));
/** The layout as a short code to type or paste into the studio: vmwall:150x200:15:30:oval:darker */
export const layoutCode = (L) => `vmwall:${num(L.w)}x${num(L.h)}:${num(L.size)}:${num(L.pitch)}:${L.shape}:${L.shade}`;
/** A layout back from its code, or null. */
export function parseLayout(code) {
  const m = /^\s*vmwall:([\d.]+)x([\d.]+):([\d.]+):([\d.]+)(?::(rect|oval))?(?::(darker|lighter))?\s*$/i.exec(code || '');
  if (!m) return null;
  const L = makeLayout({ w: m[1], h: m[2], size: m[3], pitch: m[4], shape: (m[5] || 'rect').toLowerCase(), shade: (m[6] || 'darker').toLowerCase() });
  return L.markers.length ? L : null;
}
/** A marker's corners on the wall (cm), in its own order: top left, top right, bottom right, bottom left. */
export function wallCorners(L, id) {
  const c = id % L.cols, r = Math.floor(id / L.cols);
  if (r >= L.rows) return null;
  const x = L.ox + c * L.pitch, y = L.oy + r * L.pitch, s = L.size;
  return [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
}

// ----------------------------------------------------------------------- outlines ----

/**
 * The outline of a marker's marker-shade cells as SVG path data (the edges a vinyl cutter cuts:
 * one piece per joined area, holes included; fill-rule evenodd), at (x0, y0), `cell` units a cell.
 */
export function outlinePath(id, x0 = 0, y0 = 0, cell = 1) {
  const on = cellsOf(id), at = (x, y) => x >= 0 && y >= 0 && x < CELLS && y < CELLS && on[y * CELLS + x];
  // each edge between a marker cell and a wall cell, going clockwise round the marker cell
  const edges = new Map(); // "x,y" start → [[x2,y2], …]
  const add = (a, b) => {
    const k = a.join();
    if (!edges.has(k)) edges.set(k, []);
    edges.get(k).push(b);
  };
  for (let y = 0; y < CELLS; y++) {
    for (let x = 0; x < CELLS; x++) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) add([x, y], [x + 1, y]);
      if (!at(x + 1, y)) add([x + 1, y], [x + 1, y + 1]);
      if (!at(x, y + 1)) add([x + 1, y + 1], [x, y + 1]);
      if (!at(x - 1, y)) add([x, y + 1], [x, y]);
    }
  }
  const loops = [];
  for (;;) {
    const startKey = [...edges.keys()].find((k) => edges.get(k).length);
    if (!startKey) break;
    const start = startKey.split(',').map(Number), pts = [start];
    let cur = start, dir = null;
    for (let guard = 0; guard < 400; guard++) {
      const outs = edges.get(cur.join());
      if (!outs?.length) break;
      // (where two cells touch only at a corner: keep turning right, so each piece closes on its own)
      let pick = 0;
      if (outs.length > 1 && dir) {
        const right = [-dir[1], dir[0]];
        const i = outs.findIndex((b) => b[0] - cur[0] === right[0] && b[1] - cur[1] === right[1]);
        if (i >= 0) pick = i;
      }
      const nxt = outs.splice(pick, 1)[0];
      dir = [nxt[0] - cur[0], nxt[1] - cur[1]];
      cur = nxt;
      if (cur[0] === start[0] && cur[1] === start[1]) break;
      pts.push(cur);
    }
    // straight runs as one line
    const keep = pts.filter((p, i) => {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
      return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
    });
    loops.push(keep);
  }
  const f = (v) => String(+v.toFixed(3));
  return loops.map((l) => 'M' + l.map((p) => `${f(x0 + p[0] * cell)} ${f(y0 + p[1] * cell)}`).join('L') + 'Z').join('');
}

// --------------------------------------------------------------------- homographies ----

/** Solve A x = b (n × n, row-major arrays) by elimination with pivoting; null if singular. */
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / M[c][c];
      if (k) for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}
/** Apply a homography (9 numbers, row-major) to a point. */
export function applyH(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}
export function invertH(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!det) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
export const mulH = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));

/**
 * The homography taking `src` points to `dst` points (each [[x, y], …], 4 or more), by least
 * squares on normalised points; null if they don't pin one down.
 */
export function fitH(src, dst) {
  if (src.length < 4) return null;
  const norm = (P) => {
    const mx = P.reduce((s, p) => s + p[0], 0) / P.length, my = P.reduce((s, p) => s + p[1], 0) / P.length;
    const d = P.reduce((s, p) => s + Math.hypot(p[0] - mx, p[1] - my), 0) / P.length || 1;
    const k = Math.SQRT2 / d;
    return { T: [k, 0, -k * mx, 0, k, -k * my, 0, 0, 1], P: P.map((p) => [(p[0] - mx) * k, (p[1] - my) * k]) };
  };
  const s = norm(src), t = norm(dst);
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0)), Atb = new Array(8).fill(0);
  const row = (r, v) => {
    for (let i = 0; i < 8; i++) {
      Atb[i] += r[i] * v;
      for (let j = 0; j < 8; j++) AtA[i][j] += r[i] * r[j];
    }
  };
  for (let i = 0; i < s.P.length; i++) {
    const [x, y] = s.P[i], [u, v] = t.P[i];
    row([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    row([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  const h = solve(AtA, Atb);
  if (!h) return null;
  const Tinv = invertH(t.T);
  return Tinv && mulH(mulH(Tinv, [...h, 1]), s.T);
}

// ------------------------------------------------------------------------ detection ----

function hull(P) {
  const p = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo.at(-2), lo.at(-1), q) <= 0) lo.pop();
    lo.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (up.length >= 2 && cross(up.at(-2), up.at(-1), q) <= 0) up.pop();
    up.push(q);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const area = (P) => {
  let s = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
};
const lineDist = (a, b, p) => ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);

/** The four corners of a convex blob's hull: the two farthest apart, then the farthest from that line on each side. */
function quadOf(H) {
  let best = 0, ia = 0, ib = 0;
  for (let i = 0; i < H.length; i++) {
    for (let j = i + 1; j < H.length; j++) {
      const d = (H[i][0] - H[j][0]) ** 2 + (H[i][1] - H[j][1]) ** 2;
      if (d > best) [best, ia, ib] = [d, i, j];
    }
  }
  const a = H[ia], b = H[ib];
  let p = null, q = null, dp = 0, dq = 0;
  for (const h of H) {
    const d = lineDist(a, b, h);
    if (d > dp) [dp, p] = [d, h];
    if (-d > dq) [dq, q] = [-d, h];
  }
  if (!p || !q) return null;
  return [a, p, b, q]; // (round the hull in order)
}
/** Each side: a line through the blob's edge pixels near it; corners where neighbouring lines meet. */
function refine(Q, edge) {
  const lines = [];
  for (let s = 0; s < 4; s++) {
    const a = Q[s], b = Q[(s + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 4) return Q;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    let n = 0, mx = 0, my = 0;
    const pts = [];
    for (const p of edge) {
      const t = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
      if (t < len * 0.12 || t > len * 0.88) continue;
      if (Math.abs(lineDist(a, b, p)) > Math.max(1.5, len * 0.03)) continue;
      pts.push(p);
      mx += p[0];
      my += p[1];
      n++;
    }
    if (n < 4) return Q;
    mx /= n;
    my /= n;
    let sxx = 0, sxy = 0, syy = 0;
    for (const p of pts) {
      const dx = p[0] - mx, dy = p[1] - my;
      sxx += dx * dx;
      sxy += dx * dy;
      syy += dy * dy;
    }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    lines.push({ p: [mx, my], d: [Math.cos(th), Math.sin(th)] });
  }
  const out = [];
  for (let s = 0; s < 4; s++) {
    const L1 = lines[(s + 3) % 4], L2 = lines[s];
    const den = L1.d[0] * L2.d[1] - L1.d[1] * L2.d[0];
    if (Math.abs(den) < 1e-6) return Q;
    const t = ((L2.p[0] - L1.p[0]) * L2.d[1] - (L2.p[1] - L1.p[1]) * L2.d[0]) / den;
    const c = [L1.p[0] + t * L1.d[0], L1.p[1] + t * L1.d[1]];
    if (Math.hypot(c[0] - Q[s][0], c[1] - Q[s][1]) > 4) return Q; // (a line that went astray)
    out.push(c);
  }
  return out;
}

/**
 * Find markers in a picture.
 * @param {Uint8Array} gray  one value a pixel (the shade that tells marker from wall), row by row
 * @param {number} w
 * @param {number} h
 * @param {object} [o]
 * @param {'darker'|'lighter'} [o.shade]  the markers are darker (or lighter) than the wall
 * @param {number} [o.contrast]  how much darker a pixel must be than its surroundings (0–255 steps)
 * @param {number} [o.maxId]  ignore numbers at or past this (not on this wall)
 * @param {Uint8Array} [o.mask]  1 where a pixel is the screen's colour (either shade): only those
 *   count, so the room around the screen and the people in front of it don't skew what's "dark"
 * @returns {{id:number, corners:number[][]}[]}  corners in pixels: the marker's top left, top right, bottom right, bottom left
 */
export function detectMarkers(gray, w, h, o = {}) {
  const C = o.contrast ?? 4, maxId = o.maxId ?? CODES.length, minPx = o.minPx ?? 14;
  const N = w * h;
  // a light blur (noise from compression), turned so the markers are the dark ones
  const g = new Uint8Array(N);
  const flip = o.shade === 'lighter';
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 1) * w, y1 = y * w, y2 = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - 1), x2 = Math.min(w - 1, x + 1);
      const s = gray[y0 + x0] + 2 * gray[y0 + x] + gray[y0 + x2] + 2 * gray[y1 + x0] + 4 * gray[y1 + x] + 2 * gray[y1 + x2] + gray[y2 + x0] + 2 * gray[y2 + x] + gray[y2 + x2];
      const v = (s + 8) >> 4;
      g[y1 + x] = flip ? 255 - v : v;
    }
  }
  // dark against its surroundings (a box around it, from an integral image)
  const mask = o.mask || null;
  const I = new Uint32Array((w + 1) * (h + 1)), Ic = mask ? new Uint32Array((w + 1) * (h + 1)) : null;
  for (let y = 0; y < h; y++) {
    let row = 0, rc = 0;
    for (let x = 0; x < w; x++) {
      const p = y * w + x, m = mask ? mask[p] : 1;
      row += m ? g[p] : 0;
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row;
      if (Ic) {
        rc += m;
        Ic[(y + 1) * (w + 1) + x + 1] = Ic[y * (w + 1) + x + 1] + rc;
      }
    }
  }
  const R = Math.max(7, Math.round(Math.min(w, h) / 24));
  const bin = new Uint8Array(N);
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - R), yb = Math.min(h, y + R + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - R), xb = Math.min(w, x + R + 1);
      const p = y * w + x;
      if (mask && !mask[p]) continue;
      const box = (A) => A[yb * (w + 1) + xb] - A[ya * (w + 1) + xb] - A[yb * (w + 1) + xa] + A[ya * (w + 1) + xa];
      const n = Ic ? box(Ic) : (xb - xa) * (yb - ya);
      bin[p] = n && g[p] < box(I) / n - C ? 1 : 0;
    }
  }
  // joined dark areas
  const lab = new Int32Array(N);
  const stack = new Int32Array(N);
  const found = [];
  let next = 1;
  const maxSide = Math.max(w, h) * 0.7;
  for (let s0 = 0; s0 < N; s0++) {
    if (!bin[s0] || lab[s0]) continue;
    const L = next++;
    let sp = 0, count = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack[sp++] = s0;
    lab[s0] = L;
    const start = s0;
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p - x) / w;
      count++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && bin[p - 1] && !lab[p - 1]) (lab[p - 1] = L), (stack[sp++] = p - 1);
      if (x < w - 1 && bin[p + 1] && !lab[p + 1]) (lab[p + 1] = L), (stack[sp++] = p + 1);
      if (y > 0 && bin[p - w] && !lab[p - w]) (lab[p - w] = L), (stack[sp++] = p - w);
      if (y < h - 1 && bin[p + w] && !lab[p + w]) (lab[p + w] = L), (stack[sp++] = p + w);
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < minPx || bh < minPx || bw > maxSide || bh > maxSide) continue;
    if (bw > bh * 4 || bh > bw * 4) continue;
    if (count < bw * bh * 0.2) continue;
    if (x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1) continue; // (cut off by the edge of the picture)
    found.push({ L, x0, y0, x1, y1, start });
  }
  const out = [];
  const seen = new Set();
  for (const b of found) {
    // its edge pixels (a neighbour outside it)
    const edge = [];
    for (let y = b.y0; y <= b.y1; y++) {
      for (let x = b.x0; x <= b.x1; x++) {
        const p = y * w + x;
        if (lab[p] !== b.L) continue;
        if (lab[p - 1] !== b.L || lab[p + 1] !== b.L || lab[p - w] !== b.L || lab[p + w] !== b.L) edge.push([x + 0.5, y + 0.5]);
      }
    }
    const H0 = hull(edge);
    if (H0.length < 4) continue;
    let Q = quadOf(H0);
    if (!Q) continue;
    const ha = Math.abs(area(H0)), qa = Math.abs(area(Q));
    if (qa < minPx * minPx * 0.5 || qa < ha * 0.85) continue; // (not four-sided)
    // the outermost marker pixels' centres are half a pixel inside its edge: out by that much
    Q = refine(Q, edge);
    const cx = (Q[0][0] + Q[1][0] + Q[2][0] + Q[3][0]) / 4, cy = (Q[0][1] + Q[1][1] + Q[2][1] + Q[3][1]) / 4;
    Q = Q.map(([x, y]) => {
      const d = Math.hypot(x - cx, y - cy) || 1;
      return [x + ((x - cx) / d) * 0.7, y + ((y - cy) / d) * 0.7];
    });
    if (area(Q) < 0) Q.reverse(); // (clockwise on screen, y down)
    const m = readMarker(g, w, h, Q, C);
    if (!m || m.id >= maxId || seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }
  return out;
}

/** Read the cells inside a four-sided outline; the marker it is (and its corners in its own order), or null. */
function readMarker(g, w, h, Q, C) {
  const H = fitH([[0, 0], [CELLS, 0], [CELLS, CELLS], [0, CELLS]], Q);
  if (!H) return null;
  const px = (x, y) => {
    if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return -1;
    const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, i = iy * w + ix;
    return g[i] * (1 - fx) * (1 - fy) + g[i + 1] * fx * (1 - fy) + g[i + w] * (1 - fx) * fy + g[i + w + 1] * fx * fy;
  };
  const cell = (cx, cy) => {
    let s = 0, n = 0;
    for (const dy of [-0.2, 0, 0.2]) {
      for (const dx of [-0.2, 0, 0.2]) {
        const [x, y] = applyH(H, cx + 0.5 + dx, cy + 0.5 + dy);
        const v = px(x, y);
        if (v < 0) return -1;
        s += v;
        n++;
      }
    }
    return s / n;
  };
  const vals = [];
  for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) {
    const v = cell(x, y);
    if (v < 0) return null;
    vals.push(v);
  }
  // the wall just outside it (light), against its ring (dark)
  let light = 0, ln = 0;
  for (let i = 0; i < CELLS; i++) {
    for (const [x, y] of [[i, -1], [i, CELLS], [-1, i], [CELLS, i]]) {
      const v = cell(x, y);
      if (v >= 0) (light += v), ln++;
    }
  }
  if (ln < 12) return null;
  light /= ln;
  let dark = 0, dn = 0;
  for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) if (x === 0 || y === 0 || x === CELLS - 1 || y === CELLS - 1) (dark += vals[y * CELLS + x]), dn++;
  dark /= dn;
  if (light - dark < Math.max(2, C * 0.75)) return null;
  const t = (light + dark) / 2;
  let ringBad = 0;
  for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) if ((x === 0 || y === 0 || x === CELLS - 1 || y === CELLS - 1) && vals[y * CELLS + x] > t) ringBad++;
  if (ringBad > 2) return null;
  let bits = 0;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (vals[(y + 1) * CELLS + x + 1] < t) bits |= 1 << (y * 4 + x);
  for (let id = 0; id < CODES.length; id++) {
    for (let k = 0; k < 4; k++) {
      if (ones(bits ^ TURNS[id][k]) <= 1) {
        // seen turned k quarters clockwise: its own top left is at the corner k along
        const corners = [0, 1, 2, 3].map((i) => Q[(i + k) % 4]);
        return { id, corners };
      }
    }
  }
  return null;
}

/**
 * Where the wall is in the picture: the homography from the wall (cm) to the picture (pixels), from
 * the markers seen, leaving out any that disagree with the rest; null with none that agree.
 * @returns {{H:number[], used:number}|null}
 */
export function fitWall(L, found, tol = 3) {
  const pairs = found.map((m) => ({ m, w: wallCorners(L, m.id) })).filter((p) => p.w);
  if (!pairs.length) return null;
  const err = (H, p) => Math.max(...p.w.map((q, i) => {
    const [x, y] = applyH(H, q[0], q[1]);
    return Math.hypot(x - p.m.corners[i][0], y - p.m.corners[i][1]);
  }));
  // each marker alone gives a guess; the one most of the others agree with wins
  let best = null, bestIn = [];
  for (const p of pairs.slice(0, 40)) {
    const H = fitH(p.w, p.m.corners);
    if (!H) continue;
    // (one marker's guess drifts further out: a marker counts if it's within a quarter of its own size)
    const inl = pairs.filter((q) => err(H, q) < Math.max(tol, 0.25 * Math.hypot(q.m.corners[0][0] - q.m.corners[2][0], q.m.corners[0][1] - q.m.corners[2][1])));
    if (inl.length > bestIn.length) [best, bestIn] = [H, inl];
  }
  if (!best) return null;
  const H = fitH(bestIn.flatMap((p) => p.w), bestIn.flatMap((p) => p.m.corners));
  if (!H) return null;
  return { H, used: bestIn.length };
}
