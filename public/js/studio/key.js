// Studio, part 32 of 32: the chroma key, and backgrounds pinned to a marked wall.
// Loads after overdub.js: that import comes first, so the parts run in order (see ../studio.js).
//
// Any camera can be keyed (Camera control → KEY): its green or blue screen taken out on the
// program, the preview and the corner picture, with a background behind (a picture or a video).
// The background fills the picture, or is pinned to the wall: markers cut in a second shade of the
// screen's colour (made at /markers) tell the studio where the wall is in each picture, so the
// background moves with the wall as the camera pans, tilts and zooms, while both shades key out.
//
// In time with the picture: each camera's frames wait here for the program's picture delay (see
// picsync.js), so the markers are looked for in each frame as it arrives, and by the time a frame
// goes on air, where the wall was in it is known; between two looks, the wall is where it was
// between them. Looking happens in a worker (markers-worker.js), as often as it keeps up.
// The cameras' own recordings stay as they were: the key is on the program (and its recording).
import './overdub.js';
import { toast } from '/js/vm.js';
import { Keyer, bgSize, coverMatrix } from '/js/keyer.js';
import { parseLayout, fitH, applyH, invertH, mulH } from '/js/markers.js';
import { live, note } from './core.js';
import { buffers } from './picsync.js';

const SAVE_KEY = 'vm_keys';
const DETECT_W = 960; // (pictures are shrunk to this width to look for markers)
export const KEY_DEFAULTS = { on: false, k1: [0, 177, 64], k2: null, sim: 0.1, soft: 0.06, spill: 0.5, anchor: 'fill', layout: '', zoom: 1 };
const camKey = (l) => l?.cid || l?.deviceId || l?.deviceLabel || l?.name || '';
function saved() {
  try {
    return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
  } catch {
    return {};
  }
}
var state = new Map(); // peer → that camera's key settings (var: the program can ask before this line runs)
var run = new Map(); // peer → { keyer, results, pending, sent, quads, status, … }

/** A camera's key settings (remembered on this computer, by camera). */
export function keyOf(peer) {
  let s = state.get(peer);
  if (!s) {
    s = { ...KEY_DEFAULTS, ...(saved()[camKey(live.get(peer))] || {}), on: false }; // (never on air keyed by surprise)
    state.set(peer, s);
  }
  return s;
}
export function setKey(peer, fields) {
  const s = Object.assign(keyOf(peer), fields);
  const all = saved(), k = camKey(live.get(peer));
  if (k) {
    const { on, ...keep } = s; // (on/off isn't remembered: a key is turned on for a show)
    void on;
    all[k] = keep;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(all));
    } catch {}
  }
  if ('layout' in fields || 'anchor' in fields) {
    const r = run.get(peer);
    if (r) Object.assign(r, { results: [], quads: [], status: '' });
  }
  return s;
}

// ------------------------------------------------------------------ backgrounds ----
// Kept in this browser (IndexedDB, by camera) so a reload keeps them.
const BG_DB = 'vm_keybg';
function bgDb() {
  return new Promise((ok, no) => {
    const r = indexedDB.open(BG_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('bg');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function bgSave(k, blob) {
  try {
    const db = await bgDb();
    db.transaction('bg', 'readwrite').objectStore('bg').put(blob, k);
  } catch {}
}
async function bgLoad(k) {
  try {
    const db = await bgDb();
    return await new Promise((ok) => {
      const q = db.transaction('bg').objectStore('bg').get(k);
      q.onsuccess = () => ok(q.result || null);
      q.onerror = () => ok(null);
    });
  } catch {
    return null;
  }
}
var bgs = new Map(); // peer → { el, name, url }
function bgElement(blob) {
  const url = URL.createObjectURL(blob);
  if (/^video\//.test(blob.type)) {
    const v = Object.assign(document.createElement('video'), { src: url, muted: true, loop: true, playsInline: true, autoplay: true });
    v.play().catch(() => {});
    return { el: v, url };
  }
  const img = new Image();
  img.src = url;
  return { el: img, url };
}
/** Put a picture or video file behind a camera's key. */
export function setBackground(peer, file) {
  if (!file || !/^(image|video)\//.test(file.type)) return toast('A background is a picture or a video file.');
  const old = bgs.get(peer);
  if (old) {
    old.el.pause?.();
    URL.revokeObjectURL(old.url);
  }
  bgs.set(peer, { ...bgElement(file), name: file.name });
  bgSave(camKey(live.get(peer)), file);
  note(`Key background for ${live.get(peer)?.name || 'a camera'}: ${file.name}`);
}
export const backgroundName = (peer) => bgs.get(peer)?.name || '';
var bgAsked = new Set();
function bgOf(peer) {
  const b = bgs.get(peer);
  if (b) return b.el;
  const k = camKey(live.get(peer));
  if (k && !bgAsked.has(k)) {
    bgAsked.add(k);
    bgLoad(k).then((blob) => {
      if (blob && !bgs.has(peer)) bgs.set(peer, { ...bgElement(blob), name: blob.name || 'saved background' });
    });
  }
  return null;
}

// ------------------------------------------------------------- finding the wall ----
var worker = null;
function workerOf() {
  if (worker === null) {
    try {
      worker = new Worker('/js/markers-worker.js', { type: 'module' });
      worker.onmessage = (e) => landed(e.data);
      worker.onerror = (e) => console.warn('key: markers worker', e.message);
    } catch {
      worker = false;
    }
  }
  return worker || null;
}
var busy = null, nextId = 1; // (one picture in the worker at a time)
var stamps = new WeakMap(); // a camera's frame → when it was taken (performance.now)
const WALL = (L) => [[0, 0], [L.w, 0], [L.w, L.h], [0, L.h]];
function landed(d) {
  const job = busy;
  busy = null;
  if (!job || job.id !== d.id) return;
  const r = run.get(job.peer), L = r?.layout;
  if (!r || !L) return;
  r.quads = d.quads || [];
  r.used = d.used || 0;
  if (d.error && d.error !== 'no layout') console.warn('key: markers', d.error);
  if (!d.H) {
    r.status = r.results.length ? 'held' : 'searching';
    return;
  }
  // the wall's corners in the picture (0–1), smoothed: still when the camera is, quick when it moves
  let corners = WALL(L).map(([x, y]) => applyH(d.H, x, y));
  const prev = r.results.at(-1);
  if (prev && job.ts > prev.ts) {
    const moved = Math.max(...corners.map((c, i) => Math.hypot(c[0] - prev.c[i][0], c[1] - prev.c[i][1])));
    const k = Math.min(1, 0.3 + moved / 0.01);
    corners = corners.map((c, i) => [prev.c[i][0] + (c[0] - prev.c[i][0]) * k, prev.c[i][1] + (c[1] - prev.c[i][1]) * k]);
  }
  r.results.push({ ts: job.ts, c: corners });
  r.results.sort((a, b) => a.ts - b.ts);
  if (r.results.length > 90) r.results.splice(0, r.results.length - 90); // (a few seconds' worth)
  r.status = 'locked';
}
function look(peer, r, s) {
  if (busy || !r.layout) return;
  const w = workerOf();
  if (!w) return;
  // the newest frame not yet looked at (it goes on air a picture delay from now)
  const b = buffers.get(peer);
  let src = null, ts = 0;
  if (b?.frames.length) {
    for (const f of b.frames) stamps.set(f.bmp, f.ts);
    const f = b.frames.at(-1);
    if (f.bmp === r.sent) return;
    src = f.bmp;
    ts = f.ts;
    r.sent = f.bmp;
  } else {
    // (no frames held back for this camera: its video element, as it is now)
    const v = live.get(peer)?.video;
    if (!(v?.readyState >= 2) || performance.now() - (r.sentAt || 0) < 50) return;
    src = v;
    ts = performance.now();
  }
  r.sentAt = performance.now();
  const sw = src.width || src.videoWidth, sh = src.height || src.videoHeight;
  if (!sw || !sh) return;
  const scale = Math.min(1, DETECT_W / sw);
  const job = (busy = { id: nextId++, peer, ts });
  createImageBitmap(src, { resizeWidth: Math.round(sw * scale), resizeHeight: Math.round(sh * scale), resizeQuality: 'medium' })
    .then((bmp) => {
      if (busy !== job) return bmp.close();
      w.postMessage({ id: job.id, bmp, k1: s.k1, k2: s.k2, reach: s.sim + s.soft + 0.06, layoutCode: s.layout }, [bmp]);
    })
    .catch(() => busy === job && (busy = null));
}
/** Where the wall was (its corners, 0–1) in a frame taken at `ts`: between the two looks either side, or the last. */
function wallAt(r, ts) {
  const R = r.results;
  if (!R.length) return null;
  if (ts == null) return R.at(-1).c;
  let i = R.findIndex((x) => x.ts >= ts);
  if (i < 0) return R.at(-1).c;
  if (i === 0 || R[i].ts === ts) return R[i].c;
  const a = R[i - 1], b = R[i], t = (ts - a.ts) / (b.ts - a.ts || 1);
  return a.c.map((p, j) => [p[0] + (b.c[j][0] - p[0]) * t, p[1] + (b.c[j][1] - p[1]) * t]);
}

// ---------------------------------------------------------------------- keying ----

/**
 * A camera's frame keyed, if its key is on (else the frame as it was). The canvas returned is
 * reused: draw it straight away. `o.matte`: the key's matte (white kept, black keyed), for checking it.
 */
export function keyedPic(peer, frame, o = {}) {
  const s = state.get(peer);
  if (!frame || !s || !(s.on || o.preview)) return frame;
  let r = run.get(peer);
  if (!r) {
    r = { keyer: null, results: [], quads: [], status: '', failed: false };
    run.set(peer, r);
  }
  if (r.failed) return frame;
  try {
    if (!r.keyer) {
      r.keyer = new Keyer();
      if (r.keyer.cpu) toast("This computer's browser has no graphics acceleration (WebGL): the key is worked out on the processor, at a lower resolution.", 6000);
    }
  } catch (err) {
    r.failed = true;
    console.warn('key: no WebGL', err);
    toast("This computer's browser can't key (no WebGL): the camera goes on air as it is.");
    return frame;
  }
  const bg = bgOf(peer), bs = bgSize(bg);
  const fw = frame.displayWidth || frame.videoWidth || frame.width, fh = frame.displayHeight || frame.videoHeight || frame.height;
  if (!fw || !fh) return frame;
  let bgm = bs ? coverMatrix(bs.w / bs.h, fw / fh, s.zoom) : null;
  if (s.anchor === 'wall') {
    if (r.layoutCode !== s.layout) {
      r.layoutCode = s.layout;
      r.layout = parseLayout(s.layout);
      r.results = [];
      r.status = r.layout ? 'searching' : 'no layout';
    }
    look(peer, r, s);
    const c = r.layout && wallAt(r, stamps.get(frame));
    if (c && bs) {
      // picture → wall (cm) → background
      const H = fitH(WALL(r.layout), c), Hi = H && invertH(H);
      if (Hi) {
        const L = r.layout;
        const toBox = [1 / L.w, 0, 0, 0, 1 / L.h, 0, 0, 0, 1];
        bgm = mulH(mulH(coverMatrix(bs.w / bs.h, L.w / L.h, s.zoom), toBox), Hi);
      }
    }
  }
  return r.keyer.render(frame, { k1: s.k1, k2: s.k2, sim: s.sim, soft: s.soft, spill: s.spill, bg, bgm, matte: !!o.matte }) || frame;
}

/** What the key sees, for Camera control: the markers found (0–1 corners), the wall, and how it's going. */
export function keySeen(peer) {
  const r = run.get(peer), s = state.get(peer);
  if (!r || !s || s.anchor !== 'wall') return null;
  const c = r.results.at(-1)?.c || null;
  return { quads: r.quads || [], wall: c, used: r.used || 0, status: r.status || (s.layout ? 'searching' : 'no layout') };
}

/** The average colour around (u, v) (0–1 of the frame) in a camera's picture, as [r, g, b]. */
const pickCv = document.createElement('canvas');
export function sampleColor(frame, u, v) {
  const fw = frame.videoWidth || frame.width, fh = frame.videoHeight || frame.height;
  if (!fw || !fh) return null;
  const R = 5, x = Math.max(0, Math.min(fw - 2 * R, Math.round(u * fw) - R)), y = Math.max(0, Math.min(fh - 2 * R, Math.round(v * fh) - R));
  Object.assign(pickCv, { width: 2 * R, height: 2 * R });
  const g = pickCv.getContext('2d', { willReadFrequently: true });
  g.drawImage(frame, x, y, 2 * R, 2 * R, 0, 0, 2 * R, 2 * R);
  const d = g.getImageData(0, 0, 2 * R, 2 * R).data, n = d.length / 4, sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += d[i + c];
  return sum.map((t) => Math.round(t / n));
}

// a camera that leaves: its keyer goes (its settings stay, by camera)
setInterval(() => {
  for (const peer of [...run.keys()]) if (!live.has(peer)) run.delete(peer);
  for (const peer of [...state.keys()]) if (!live.has(peer)) state.delete(peer);
}, 5000);
