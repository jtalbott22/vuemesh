// The marker sheet (/markers): a wall's markers laid out, as a cut file, a full-colour print, a
// placement guide and a test pattern on this screen; and the wall's code for the studio.
import { $, themeButton, toast } from '/js/vm.js';
import { makeLayout, layoutCode, outlinePath, cellsOf, CELLS, CODES } from '/js/markers.js';

themeButton($('#themeBtn'));
const SAVE = 'vm_markers_sheet';
const IN = 2.54;
const DEF = { units: 'cm', w: 150, h: 200, shape: 'rect', size: 15, pitch: 35, shade: 'darker', c1: '#00b140', c2: '#009237', mirror: false, roll: 30 };
const fields = ['units', 'w', 'h', 'shape', 'size', 'pitch', 'shade', 'c1', 'c2', 'mirror', 'roll'];
let units = 'cm';
const toCm = (v) => (units === 'in' ? v * IN : v);
const fromCm = (v) => (units === 'in' ? v / IN : v);
const r1 = (v) => String(Math.round(v * 10) / 10);

function load() {
  let s = DEF;
  try {
    s = { ...DEF, ...JSON.parse(localStorage.getItem(SAVE) || '{}') };
  } catch {}
  units = s.units;
  for (const k of fields) {
    const el = $('#' + k);
    if (el.type === 'checkbox') el.checked = !!s[k];
    else if (['w', 'h', 'size', 'pitch', 'roll'].includes(k)) el.value = r1(fromCm(s[k]));
    else el.value = s[k];
  }
}
function read() {
  const v = (id) => +$('#' + id).value;
  return { units, w: toCm(v('w')), h: toCm(v('h')), shape: $('#shape').value, size: toCm(v('size')), pitch: toCm(v('pitch')), shade: $('#shade').value, c1: $('#c1').value, c2: $('#c2').value, mirror: $('#mirror').checked, roll: toCm(v('roll')) };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** The wall as SVG, in mm (cm × 10), in the screen's and markers' colours. */
function wallSvg(L, s, { labels = false, real = false } = {}) {
  const W = L.w * 10, H = L.h * 10, cell = (L.size * 10) / CELLS;
  const shape = L.shape === 'oval' ? `<ellipse cx="${W / 2}" cy="${H / 2}" rx="${W / 2}" ry="${H / 2}" fill="${s.c1}"/>` : `<rect width="${W}" height="${H}" fill="${s.c1}"/>`;
  const marks = L.markers.map((m) => `<path d="${outlinePath(m.id, m.x * 10 / cell, m.y * 10 / cell, 1)}" transform="scale(${cell})" fill="${s.c2}" fill-rule="evenodd"/>`).join('');
  const lab = labels ? L.markers.map((m) => `<text x="${m.x * 10 + L.size * 5}" y="${m.y * 10 + L.size * 10 + cell * 0.9}" font-size="${cell * 0.8}" text-anchor="middle" fill="#000" font-family="system-ui,sans-serif">${m.id}</text>`).join('') : '';
  const size = real ? ` width="${W}mm" height="${H}mm"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"${size} role="img" aria-label="A ${r1(fromCm(L.w))} by ${r1(fromCm(L.h))} ${units} wall with ${L.markers.length} markers">${shape}${marks}${lab}</svg>`;
}
/** Every marker, at full size, packed in rows across the vinyl's width (the wall's order), for a cutter. */
function cutSvg(L, s) {
  const S = L.size * 10, gap = Math.max(6, S / CELLS), roll = s.roll * 10;
  const per = Math.max(1, Math.floor((roll - gap) / (S + gap)));
  const rows = Math.ceil(L.markers.length / per);
  const W = per * (S + gap) + gap, H = rows * (S + gap) + gap, cell = S / CELLS;
  const paths = L.markers.map((m, i) => {
    const x = gap + (i % per) * (S + gap), y = gap + Math.floor(i / per) * (S + gap);
    const d = outlinePath(m.id, 0, 0, cell);
    // (mirrored for heat-transfer vinyl: cut face down, it reads right once pressed)
    const tf = s.mirror ? `translate(${x + S} ${y}) scale(-1 1)` : `translate(${x} ${y})`;
    return `<path id="m${m.id}" d="${d}" transform="${tf}" fill="none" stroke="#000" stroke-width="0.3"/>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!-- VUEMesh wall markers: ${layoutCode(L)}; ${L.markers.length} markers in the wall's order (${L.markers.map((m) => m.id).join(' ')}), ${s.mirror ? 'mirrored for heat-transfer vinyl' : 'not mirrored'} -->\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">\n${paths}\n</svg>\n`;
}
function save(name, text) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

let L = null, s = null;
function render() {
  s = read();
  try {
    localStorage.setItem(SAVE, JSON.stringify(s));
  } catch {}
  const ok = s.w > 0 && s.h > 0 && s.size > 0 && s.pitch > 0;
  L = ok ? makeLayout(s) : null;
  const stats = $('#stats');
  if (!L || !L.markers.length) {
    $('#stage').innerHTML = '';
    stats.innerHTML = '<span class="warn">No markers fit: make the markers smaller or the wall bigger.</span>';
    $('#code').textContent = '—';
    return;
  }
  $('#stage').innerHTML = wallSvg(L, s, { labels: true });
  const minPitch = (s.size * (CELLS + 2)) / CELLS;
  stats.innerHTML = `<b>${L.markers.length}</b> markers, ${L.cols} across × ${L.rows} down, ${r1(fromCm(L.size))} ${units} each, every ${r1(fromCm(L.pitch))} ${units}.`
    + (s.pitch < minPitch ? ` <span class="warn">Spacing raised to ${r1(fromCm(minPitch))} ${units}: each marker needs a cell of plain screen all round.</span>` : '')
    + (L.tooMany ? ` <span class="warn">Only the first ${CODES.length} places get a marker: space them further apart.</span>` : '')
    + ` A camera sees a marker well once it's about 40 pixels across in the picture: at 1080p with the whole ${r1(fromCm(L.w))} ${units} wall in the shot, these are about ${Math.round((L.size / L.w) * 1920 * 0.8)}.`;
  $('#code').textContent = layoutCode(L);
  // the placement guide (printed)
  const u = (v) => `${r1(fromCm(v))} ${units}`;
  $('#guide').innerHTML = `<h1>Wall markers: placement</h1><p>Wall code <b>${esc(layoutCode(L))}</b>. Each marker's top left corner, measured from the wall's top left corner (right, then down). Each pattern is shown the right way up.</p>
    ${wallSvg(L, { ...s, c1: '#e8e8e8', c2: '#333' }, { labels: true })}
    <table><thead><tr><th>Marker</th><th>Column, row</th><th>From the left</th><th>From the top</th></tr></thead><tbody>${L.markers.map((m) => `<tr><td>${m.id}</td><td>${m.col + 1}, ${m.row + 1}</td><td>${u(m.x)}</td><td>${u(m.y)}</td></tr>`).join('')}</tbody></table>
    <div class="pats">${L.markers.map((m) => `<div><svg viewBox="-1 -1 8 8"><rect x="-1" y="-1" width="8" height="8" fill="#fff" stroke="#999" stroke-width=".05"/>${cellsOf(m.id).map((on, i) => (on ? `<rect x="${i % CELLS}" y="${Math.floor(i / CELLS)}" width="1.02" height="1.02" fill="#000"/>` : '')).join('')}</svg>${m.id}</div>`).join('')}</div>`;
}

load();
$('#f').addEventListener('input', (e) => {
  if (e.target.id === 'units') {
    // (the same wall in the other units)
    const cm = read();
    units = e.target.value;
    for (const k of ['w', 'h', 'size', 'pitch', 'roll']) $('#' + k).value = r1(fromCm(cm[k]));
  }
  render();
});
render();
$('#copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('#code').textContent);
    toast('Wall code copied. Paste it in Camera control → KEY.');
  } catch {
    toast('Copy it from the box: ' + $('#code').textContent, 6000);
  }
};
$('#dlCut').onclick = () => L && save(`wall-markers-cut${s.mirror ? '-mirrored' : ''}.svg`, cutSvg(L, s));
$('#dlWall').onclick = () => L && save('wall-markers-full-size.svg', `<?xml version="1.0" encoding="UTF-8"?>\n<!-- VUEMesh wall markers: ${layoutCode(L)} -->\n${wallSvg(L, s, { real: true })}\n`);
$('#print').onclick = () => window.print();
const test = $('#test');
$('#testBtn').onclick = () => {
  if (!L) return;
  test.innerHTML = wallSvg(L, s).replace('<svg ', '<svg preserveAspectRatio="xMidYMid meet" ');
  test.style.background = '#000';
  test.hidden = false;
  test.requestFullscreen?.().catch(() => {});
  test.focus();
};
const closeTest = () => {
  test.hidden = true;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
};
test.onclick = closeTest;
document.addEventListener('keydown', (e) => e.key === 'Escape' && !test.hidden && closeTest());
document.addEventListener('fullscreenchange', () => !document.fullscreenElement && (test.hidden = true));
