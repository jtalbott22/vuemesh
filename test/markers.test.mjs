// Wall markers (public/js/markers.js): the codes stay apart however they're turned, a layout survives
// its code, a vinyl outline closes, and a wall seen at an angle, in two close shades of green, with
// noise and a person standing in front of part of it, is found where it is.
import { CODES, turn, cellsOf, makeLayout, layoutCode, parseLayout, wallCorners, outlinePath, fitH, applyH, invertH, detectMarkers, fitWall, CELLS } from '../public/js/markers.js';

const bad = [];
const ok = (cond, msg) => cond || bad.push(msg);
const ones = (v) => { let n = 0; for (; v; n++) v &= v - 1; return n; };

// codes: at least 4 cells apart, turned or not, and none like itself turned
let minD = 99;
for (let i = 0; i < CODES.length; i++) {
  let t = CODES[i];
  for (let k = 1; k < 4; k++) { t = turn(t); minD = Math.min(minD, ones(CODES[i] ^ t)); }
  for (let j = i + 1; j < CODES.length; j++) {
    let u = CODES[j];
    for (let k = 0; k < 4; k++) { minD = Math.min(minD, ones(CODES[i] ^ u)); u = turn(u); }
  }
}
ok(minD >= 4, `two codes only ${minD} cells apart`);
ok(new Set(CODES).size === 130, 'the codes repeat');

// layouts
const L = makeLayout({ w: 150, h: 200, size: 15, pitch: 30, shape: 'rect', shade: 'darker' });
ok(L.cols === 5 && L.rows === 6 && L.markers.length === 30, `150 × 200 at 30: ${L.cols} × ${L.rows}, ${L.markers.length} markers`);
const back = parseLayout(layoutCode(L));
ok(back && back.markers.length === L.markers.length && back.ox === L.ox, `the layout's code doesn't come back the same: ${layoutCode(L)}`);
ok(parseLayout('nonsense') === null, 'nonsense read as a layout');
const oval = makeLayout({ w: 150, h: 200, size: 15, pitch: 25, shape: 'oval' });
ok(oval.markers.length > 0 && oval.markers.length < oval.cols * oval.rows, 'an oval wall keeps every marker (or none)');

// outline: closed loops only, and it covers the marker cells (count by area)
for (const id of [0, 7, 129]) {
  const d = outlinePath(id);
  ok(/^M/.test(d) && d.split('M').length > 1 && d.split('Z').length === d.split('M').length, `marker ${id}'s outline doesn't close`);
  let a = 0;
  for (const loop of d.split('Z').filter(Boolean)) {
    const pts = loop.replace('M', '').split('L').map((s) => s.split(' ').map(Number));
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  }
  const cells = cellsOf(id).filter(Boolean).length;
  ok(Math.abs(Math.abs(a / 2) - cells) < 1e-9, `marker ${id}'s outline covers ${a / 2}, not ${cells} cells`);
}

// homographies
const sq = [[0, 0], [1, 0], [1, 1], [0, 1]], quad = [[10, 12], [90, 20], [80, 95], [5, 70]];
const Hq = fitH(sq, quad);
ok(sq.every((p, i) => Math.hypot(applyH(Hq, ...p)[0] - quad[i][0], applyH(Hq, ...p)[1] - quad[i][1]) < 1e-6), 'fitH misses its own corners');

// a wall in a picture: 960 × 540, the wall turned and in perspective
const W = 960, H = 540;
const wallToPic = fitH([[0, 0], [L.w, 0], [L.w, L.h], [0, L.h]], [[250, 30], [690, 55], [700, 520], [235, 505]]);
const picToWall = invertH(wallToPic);
function render(shade, occlude) {
  const gray = new Uint8Array(W * H), mask = new Uint8Array(W * H);
  let seed = 7;
  const noise = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32 - 0.5) * 6;
  const wallV = 150, markV = shade === 'lighter' ? 166 : 134; // (16 steps apart: two close greens)
  const cellAt = new Map(L.markers.map((m) => [m.id, cellsOf(m.id)]));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // 2 × 2 samples a pixel, as a camera's sensor would blur an edge
      let s = 0;
      for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const [u, v] = applyH(picToWall, x + dx, y + dy);
        let val = 60; // the room around it
        if (u >= 0 && v >= 0 && u <= L.w && v <= L.h) {
          val = wallV;
          for (const m of L.markers) {
            if (u >= m.x && u < m.x + L.size && v >= m.y && v < m.y + L.size) {
              const cx = Math.floor(((u - m.x) / L.size) * CELLS), cy = Math.floor(((v - m.y) / L.size) * CELLS);
              if (cellAt.get(m.id)[cy * CELLS + cx]) val = markV;
              break;
            }
          }
        }
        s += val;
      }
      let v = s / 4 + noise();
      if (occlude && x > 380 && x < 560 && y > 150) v = 90 + ((x * 7 + y * 3) % 40); // (someone in front)
      gray[y * W + x] = Math.max(0, Math.min(255, Math.round(v)));
      // (the keyer's mask: the screen's colour, either shade, is what it would key out)
      mask[y * W + x] = Math.abs(v - wallV) < 30 ? 1 : 0;
    }
  }
  return { gray, mask };
}
for (const [shade, occlude] of [['darker', false], ['lighter', false], ['darker', true]]) {
  const { gray, mask } = render(shade, occlude);
  const t0 = performance.now();
  const found = detectMarkers(gray, W, H, { shade, maxId: L.cols * L.rows, mask });
  const ms = performance.now() - t0;
  const want = occlude ? 12 : L.markers.length;
  ok(found.length >= want, `${shade}${occlude ? ', someone in front' : ''}: found ${found.length} of ${L.markers.length} markers (wanted ${want}+)`);
  ok(found.every((m) => L.markers.some((x) => x.id === m.id)), `${shade}: a marker that isn't on the wall`);
  const fit = fitWall(L, found);
  ok(!!fit, `${shade}: no wall found`);
  if (fit) {
    let worst = 0;
    for (const p of [[0, 0], [L.w, 0], [L.w, L.h], [0, L.h], [L.w / 2, L.h / 2]]) {
      const a = applyH(fit.H, ...p), b = applyH(wallToPic, ...p);
      worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1]));
    }
    ok(worst < 2.5, `${shade}${occlude ? ', someone in front' : ''}: the wall is ${worst.toFixed(2)} px out`);
    console.log(`ok  ${shade}${occlude ? ', someone in front' : ''}: ${found.length} markers, wall within ${worst.toFixed(2)} px (${ms.toFixed(0)} ms)`);
  }
  // each marker's corners in its own order (its top left first)
  for (const m of found) {
    const wc = wallCorners(L, m.id), p = applyH(wallToPic, ...wc[0]);
    ok(Math.hypot(p[0] - m.corners[0][0], p[1] - m.corners[0][1]) < 3, `${shade}: marker ${m.id} read turned`);
  }
}
// plain wall and noise: nothing
ok(detectMarkers(new Uint8Array(W * H).map((_, i) => 140 + (i * 7919 % 9) - 4), W, H).length === 0, 'markers found in noise');

if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
console.log('ok  wall markers: codes, layouts, outlines, finding a wall');
