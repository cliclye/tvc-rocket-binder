/* =====================================================================
   EasyTVC v0.1 flight computer — detailed procedural model
   Every part is placed from the two reference photos of the real board
   (front: assets/img/easytvc_front.png, back: assets/img/easytvc_board.png),
   converted to board millimetres:  a = mm from the USB-C (+X) edge,
   u = mm up from the bottom (XT30) edge. The board sits in the CAD with its
   front (MCU side) facing +Y, x = 22.5 − a, z = 216 + u (from pcb.stl).
   ===================================================================== */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const D2R = Math.PI / 180, Z0 = 216, T = 1.6;          // board bottom z, thickness
export const FP = (px, py) => [(px - 180) / 17, (1470 - py) / 17];          // front photo → [a,u]
export const BP = (px, py) => [(py - 78) / 16.75, 80 - (px - 129) / 17.4];  // back photo  → [a,u]
const X = a => 22.5 - a, ZZ = u => Z0 + u;
const Y = (side, base, h) => side === 'F' ? T + base + h / 2 : -(base + h / 2);
const W = (side, a, u, y) => new THREE.Vector3(X(a), side === 'F' ? T + y : -y, ZZ(u));

/* ---------------- materials ---------------- */
function mats() {
  const S = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .55, metalness: 0, ...o });
  return {
    mask: new THREE.MeshPhysicalMaterial({ color: 0x4a1677, roughness: .42, clearcoat: .7, clearcoatRoughness: .25 }),
    fr4: S(0xc9b487, { roughness: .8 }),
    tin: S(0xd9dbdd, { metalness: .55, roughness: .3 }),
    gold: S(0xe6b54d, { metalness: .7, roughness: .28 }),
    brass: S(0xd9b25c, { metalness: .6, roughness: .3 }),
    steel: S(0xcfd3d7, { metalness: .5, roughness: .32 }),
    steelDark: S(0x9aa0a6, { metalness: .5, roughness: .4 }),
    alu: S(0xdfe2e5, { metalness: .45, roughness: .3 }),
    ic: S(0x17181a, { roughness: .75 }),
    res: S(0x121212, { roughness: .6 }),
    cer: S(0xbfa07a, { roughness: .6 }),
    white: S(0xf1eee6, { roughness: .6 }),
    plug: S(0xe9e4d6, { roughness: .6 }),
    black: S(0x1d1e20, { roughness: .55 }),
    term: S(0x202226, { roughness: .62 }),
    hole: S(0x060607, { roughness: 1 }),
    xt30: S(0xe7ac26, { roughness: .45 }),
    tact: S(0xbfc2c4, { metalness: .5, roughness: .4 }),
    tan: S(0xcdb38c, { roughness: .7 }),
    ledBody: S(0xf7f6f2, { roughness: .4 }),
    lens: new THREE.MeshPhysicalMaterial({ color: 0xfff6e8, roughness: .08, transmission: .5, transparent: true, opacity: .55 }),
    grn: S(0x2fbf4f, { roughness: .45 }),
    red: S(0xd8261c, { roughness: .45 }), yel: S(0xf0c419, { roughness: .45 }), blu: S(0x2c62d1, { roughness: .45 }), blk: S(0x121212, { roughness: .45 }),
    gry: S(0xb9b8b4, { roughness: .55 }),
    xiao: S(0x16191d, { roughness: .45 }),
    batt: S(0x2b5fae, { roughness: .35, clearcoat: .5 }),
    pick: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }),
  };
}

/* ---------------- geometry kit: everything merges by material ---------------- */
class Kit {
  constructor() { this.g = {}; this.decals = []; this.pads = { F: [], B: [] }; this.th = []; this.picks = []; this.extra = []; }
  add(key, geo, m) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (m) g.applyMatrix4(m);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    (this.g[key] || (this.g[key] = [])).push(g);
  }
  /* axis-aligned box on a board side: sa along a, su along u, h out of the board from `base` */
  box(key, side, a, u, sa, su, h, base = 0) { const g = new THREE.BoxGeometry(sa, h, su); g.translate(X(a), Y(side, base, h), ZZ(u)); this.add(key, g); }
  /* upright cylinder (axis = board normal); rTop is the end away from the board */
  cyl(key, side, a, u, r, h, base = 0, seg = 24, rTop) {
    const g = new THREE.CylinderGeometry(rTop ?? r, r, h, seg); if (side === 'B') g.rotateX(Math.PI);
    g.translate(X(a), Y(side, base, h), ZZ(u)); this.add(key, g);
  }
  /* cylinder lying along u or a, axis at height yc */
  cylAx(key, side, axis, a, u, r, len, yc, seg = 16) {
    const g = new THREE.CylinderGeometry(r, r, len, seg); axis === 'u' ? g.rotateX(Math.PI / 2) : g.rotateZ(Math.PI / 2);
    g.translate(X(a), side === 'F' ? T + yc : -yc, ZZ(u)); this.add(key, g);
  }
  wbox(key, x, y, z, sx, sy, sz) { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(x, y, z); this.add(key, g); }
  tube(key, pts, r, seg = 64, rs = 10) { this.add(key, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, rs)); }
  pad(side, a, u, sa, su, kind = 'tin') { this.pads[side].push([a, u, sa, su, kind]); }
  thr(a, u, r = .55, ring = 1.0) { this.th.push([a, u, r, ring]); }
  pick(name, desc, side, a, u, sa, su, h, base = 0) { this.picks.push({ name, desc, side, a, u, sa, su, h, base }); }
  /* text/graphic decal lying on a surface at height y (board side frame) */
  decal(tex, side, a, u, sa, su, y, rot = 0) {
    const g = new THREE.PlaneGeometry(sa, su);
    if (side === 'F') { g.rotateX(-Math.PI / 2); g.rotateY(Math.PI); } else g.rotateX(Math.PI / 2);
    if (rot) g.rotateY((side === 'F' ? 1 : -1) * rot * D2R);
    g.translate(X(a), side === 'F' ? T + y + .01 : -y - .01, ZZ(u));
    this.decals.push([g, tex]);
  }
}
/* local frame for rotated parts: local y = out of the board, local z = +u */
function frame(side, a, u, rot = 0, lift = 0) {
  const m = new THREE.Matrix4().makeTranslation(X(a), side === 'F' ? T + lift : -lift, ZZ(u));
  if (side === 'B') m.multiply(new THREE.Matrix4().makeRotationZ(Math.PI));
  return m.multiply(new THREE.Matrix4().makeRotationY(rot * D2R));
}
const R = (deg) => new THREE.Matrix4().makeRotationY(deg * D2R);
function fbox(k, key, F, w, h, d, x, y, z) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y + h / 2, z); k.add(key, g, F); }
function fcyl(k, key, F, r, h, x, y, z, seg = 16, rTop) { const g = new THREE.CylinderGeometry(rTop ?? r, r, h, seg); g.translate(x, y + h / 2, z); k.add(key, g, F); }

/* ---------------- canvas helpers ---------------- */
function canvasTex(w, h, draw, px = 32) {
  const c = document.createElement('canvas'); c.width = Math.round(w * px); c.height = Math.round(h * px);
  const g = c.getContext('2d'); g.scale(px, px); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function textTex(w, h, lines, { bg = null, color = '#d9d9d9', font = '600', size = .55, family = 'Helvetica, Arial, sans-serif', align = 'center' } = {}) {
  return canvasTex(w, h, (g) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle';
    const n = lines.length; lines.forEach((l, i) => {
      const s = Array.isArray(l) ? l[1] : size; g.font = `${font} ${s}px ${family}`;
      g.fillText(Array.isArray(l) ? l[0] : l, align === 'center' ? w / 2 : .3, h / 2 + (i - (n - 1) / 2) * size * 1.25);
    });
  }, 64);
}

/* =================== component library =================== */
const CHIP = { '0402': [1.0, .5, .35], '0603': [1.6, .8, .45], '0805': [2.0, 1.25, .7], '1206': [3.2, 1.6, .75], '2512': [6.35, 3.2, .6] };
function chip(k, side, a, u, sz, dir, type = 'R') {
  const [L, Wd, H] = CHIP[sz], e = Math.min(.55, L * .2), la = dir === 'a';
  k.box(type === 'R' ? 'res' : 'cer', side, a, u, la ? L - 2 * e : Wd, la ? Wd : L - 2 * e, type === 'R' ? H - .02 : H);
  if (type === 'R') k.box('cer', side, a, u, la ? L - 2 * e : Wd * .96, la ? Wd * .96 : L - 2 * e, H - .06);  // ceramic sides peeking
  for (const s of [-1, 1]) {
    const da = la ? s * (L / 2 - e / 2) : 0, du = la ? 0 : s * (L / 2 - e / 2);
    k.box('tin', side, a + da, u + du, la ? e : Wd, la ? Wd : e, H);
    k.pad(side, a + (la ? s * (L / 2 - e / 3) : 0), u + (la ? 0 : s * (L / 2 - e / 3)), la ? e * 1.9 : Wd * 1.25, la ? Wd * 1.25 : e * 1.9);
  }
}
/* gull-wing lead pointing along local +x from a body edge at x0 */
function gull(k, F, x0, z, mid, w = .22, t = .15, out = .45, foot = .55) {
  fbox(k, 'tin', F, out, t, w, x0 + out / 2, mid, z);
  fbox(k, 'tin', F, t, mid, w, x0 + out - t / 2, 0.05, z);
  fbox(k, 'tin', F, foot, t, w, x0 + out + foot / 2 - t, 0, z);
}
function sot23(k, side, a, u, rot = 0, six = false) {
  const F = frame(side, a, u, rot);
  fbox(k, 'ic', F, 2.9, .95, 1.3, 0, .08, 0);
  const xs = six ? [-.95, 0, .95] : [-.95, .95];
  for (const x of xs) gull(k, F.clone().multiply(R(90)), .65, x, .45, .38, .12, .3, .45);
  for (const x of six ? [-.95, 0, .95] : [0]) gull(k, F.clone().multiply(R(-90)), .65, x, .45, .38, .12, .3, .45);
  k.pad(side, a, u, rot % 180 ? 2.6 : 3.2, rot % 180 ? 3.2 : 2.6, 'tin');
}
function sod123(k, side, a, u, dir) {
  const la = dir === 'a';
  k.box('ic', side, a, u, la ? 2.7 : 1.6, la ? 1.6 : 2.7, 1.1);
  k.box('white', side, a + (la ? -.95 : 0), u + (la ? 0 : -.95), la ? .35 : 1.62, la ? 1.62 : .35, .02, 1.1);
  for (const s of [-1, 1]) k.box('tin', side, a + (la ? s * 1.65 : 0), u + (la ? 0 : s * 1.65), la ? .7 : .6, la ? .6 : .7, .15);
}
/* JST-XH vertical receptacle: n pins along u, depth along a, opening out of the board */
function xhVert(k, side, a, u, n, wallSide = 1) {
  const L = (n - 1) * 2.5 + 4.9, D = 5.75, H = 7.0, t = .8;
  k.box('white', side, a, u, D, L, 1.6);                                    // floor
  k.box('white', side, a - D / 2 + t / 2, u, t, L, H - 1.6, 1.6);          // long walls
  k.box('white', side, a + D / 2 - t / 2, u, t, L, H - 1.6, 1.6);
  k.box('white', side, a, u - L / 2 + .45, D, .9, H - 1.6, 1.6);           // end walls
  k.box('white', side, a, u + L / 2 - .45, D, .9, H - 1.6, 1.6);
  for (let i = 0; i < n; i++) {                                              // polarising slots in one long wall + pins
    const up = u + (i - (n - 1) / 2) * 2.5;
    k.box('hole', side, a + wallSide * (D / 2 - t / 2), up, t + .02, 1.1, 2.6, H - 2.6);
    k.box('tin', side, a - wallSide * .35, up, .64, .64, 6.2, 0);
    k.thr(a - wallSide * .35, up, .5, .95);
  }
  k.box('white', side, a + wallSide * (D / 2 + .25), u, .5, L * .55, 1.2, 0); // latch ramp
}
function header2x3(k, side, a, u) {
  k.box('black', side, a, u, 5.08, 7.62, 2.5);
  for (let i = -1; i <= 1; i++) for (const s of [-1, 1]) {
    k.box('gold', side, a + s * 1.27, u + i * 2.54, .64, .64, 6.0, 2.5);
    k.cyl('gold', side, a + s * 1.27, u + i * 2.54, .32, .5, 8.5, 4, .1);
    k.thr(a + s * 1.27, u + i * 2.54, .55, 1.0);
  }
}
/* USB-C receptacle built along local +z (opening at the z = L end) */
function usbC(k, M) {
  const Wd = 8.94, Hh = 3.26, L = 7.35, r = Hh / 2;
  const stad = (w, h) => { const s = new THREE.Shape(), rr = h / 2; s.moveTo(-w / 2 + rr, -rr); s.lineTo(w / 2 - rr, -rr); s.absarc(w / 2 - rr, 0, rr, -Math.PI / 2, Math.PI / 2); s.lineTo(-w / 2 + rr, rr); s.absarc(-w / 2 + rr, 0, rr, Math.PI / 2, Math.PI * 1.5); return s; };
  const sh = stad(Wd, Hh); sh.holes.push(stad(Wd - .5, Hh - .5));
  const g = new THREE.ExtrudeGeometry(sh, { depth: L, bevelEnabled: false, curveSegments: 14 }); g.translate(0, r, 0); k.add('steel', g, M);
  const back = new THREE.ShapeGeometry(stad(Wd - .5, Hh - .5), 14); back.translate(0, r, .4); k.add('hole', back, M);
  const tg = new THREE.BoxGeometry(6.6, .7, 4.4); tg.translate(0, r, L - 2.6); k.add('black', tg, M);
  for (let i = 0; i < 12; i++) for (const s of [-1, 1]) { const c = new THREE.BoxGeometry(.25, .04, 3.2); c.translate(-2.75 + i * .5, r + s * .37, L - 2.2); k.add('gold', c, M); }
  for (const x of [-4.3, 4.3]) for (const z of [1.2, 5.8]) { const l = new THREE.BoxGeometry(.6, 1.0, .9); l.translate(x, .1, z); k.add('steel', l, M); }
  const lip = new THREE.BoxGeometry(Wd, .25, 1.0); lip.translate(0, -.12, 1.5); k.add('steel', lip, M);
}
function tact(k, side, a, u) {
  k.box('tact', side, a, u, 5.3, 3.5, .9);
  k.box('white', side, a, u, 4.6, 3.0, .35, .9);
  const g = new THREE.CylinderGeometry(1, 1, .6, 28); g.scale(1.9, 1, 1.15); g.translate(X(a), Y(side, 1.25, .6), ZZ(u)); k.add('tan', g);
  for (const s of [-1, 1]) for (const t of [-1, 1]) k.box('tin', side, a + s * 2.9, u + t * 1.0, .9, .5, .2);
}
function electrolytic(k, side, a, u, tex) {
  const sh = new THREE.Shape(), b = 4.15, c = 1.2;
  sh.moveTo(-b, -b); sh.lineTo(b, -b); sh.lineTo(b, b - c); sh.lineTo(b - c, b); sh.lineTo(-b + c, b); sh.lineTo(-b, b - c); sh.closePath();
  const base = new THREE.ExtrudeGeometry(sh, { depth: 1.3, bevelEnabled: false }); base.rotateX(-Math.PI / 2); base.translate(X(a), T, ZZ(u)); k.add('black', base);
  k.cyl('alu', side, a, u, 4.0, 7.4, 1.3, 48);
  k.cyl('alu', side, a, u, 3.78, .55, 8.7, 48);
  k.cyl('alu', side, a, u, 4.0, 1.1, 9.25, 48, 3.85);
  for (const s of [-1, 1]) { k.box('tin', side, a + s * 4.5, u, 1.4, .7, .25); k.pad(side, a + s * 4.6, u, 2.2, 1.6); }
  k.decal(tex, side, a, u, 7.7, 7.7, 10.36);
}
function screwCap(k, side, a, u, button = false) {
  if (button) { k.cyl('steel', side, a, u, 2.85, 1.0, 0, 40); k.cyl('steel', side, a, u, 2.85, .65, 1.0, 40, 2.2); k.cyl('hole', side, a, u, 1.05, .05, 1.63, 6); }
  else {
    k.cyl('steelDark', side, a, u, 2.75, 2.9, 0, 40); k.cyl('steelDark', side, a, u, 2.75, .15, 2.9, 40, 2.55);
    k.cyl('hole', side, a, u, 1.3, .05, 3.03, 6);
    for (let i = 0; i < 36; i++) { const g = new THREE.BoxGeometry(.25, 2.4, .2); const ang = i / 36 * Math.PI * 2;  // knurl
      g.translate(X(a) + Math.cos(ang) * 2.75, Y(side, .3, 2.4), ZZ(u) + Math.sin(ang) * 2.75); k.add('steelDark', g); }
  }
}

/* =================== the EasyTVC board =================== */
export function buildEasyTVC({ withXiao = true, withWires = true } = {}) {
  const M = mats(), k = new Kit();
  const group = new THREE.Group(); group.name = 'EasyTVC';
  const HOLES = [[3.9, 3.9, 1.95], [41.1, 3.9, 1.95], [12.9, 60, 1.6], [32.3, 60, 1.6], [34.6, 51.0, 1.25]];

  /* --- PCB with rounded corners and real holes --- */
  const s = new THREE.Shape(), rc = 1.2;
  s.moveTo(-22.5 + rc, 0); s.lineTo(22.5 - rc, 0); s.quadraticCurveTo(22.5, 0, 22.5, rc); s.lineTo(22.5, 80 - rc); s.quadraticCurveTo(22.5, 80, 22.5 - rc, 80);
  s.lineTo(-22.5 + rc, 80); s.quadraticCurveTo(-22.5, 80, -22.5, 80 - rc); s.lineTo(-22.5, rc); s.quadraticCurveTo(-22.5, 0, -22.5 + rc, 0);
  HOLES.forEach(([a, u, r]) => { const p = new THREE.Path(); p.absarc(X(a), u, r, 0, Math.PI * 2, true); s.holes.push(p); });
  const pcbG = new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: false, curveSegments: 28 });
  pcbG.rotateX(Math.PI / 2); pcbG.scale(1, -1, 1);  // shape y -> world z, extrude -> world +Y
  pcbG.translate(0, 0, Z0);
  // after the mirror the winding flips; recompute normals so lighting is right
  pcbG.computeVertexNormals();
  const pcb = new THREE.Mesh(pcbG, [M.mask, M.fr4]); pcb.material.forEach(m => m.side = THREE.DoubleSide); group.add(pcb);
  HOLES.forEach(([a, u, r]) => { const p = new THREE.CylinderGeometry(r, r, T, 32, 1, true); p.translate(X(a), T / 2, ZZ(u)); k.add('tin', p); k.pad('F', a, u, r * 2 + 1.2, r * 2 + 1.2, 'ring'); k.pad('B', a, u, r * 2 + 1.2, r * 2 + 1.2, 'ring'); });

  /* ================= FRONT ================= */
  // pyro / switch screw terminals: 4 × 2-pole 5.08 mm blocks, pins measured on the back photo
  const TB = [5.65, 16.95, 27.45, 38.95];
  TB.forEach((ac, bi) => {
    const u0 = 76.6;
    k.box('term', 'F', ac, u0, 10.0, 10.0, 6.2);
    k.box('term', 'F', ac, u0 - 1.0, 10.0, 7.6, 4.4, 6.2);
    k.box('term', 'F', ac + 4.85, u0, .5, 10.4, 9.6);                    // interlock rib
    for (const s2 of [-1, 1]) {
      const ap = ac + s2 * 2.54;
      k.cyl('hole', 'F', ap, u0 - 1.0, 2.0, .06, 10.6, 32);
      k.cyl('steel', 'F', ap, u0 - 1.0, 1.65, .55, 10.25, 32, 1.55);
      const F = frame('F', ap, u0 - 1.0, 30 + bi * 23 + s2 * 17, 10.79); fbox(k, 'hole', F, 3.0, .08, .42, 0, 0, 0);
      k.box('hole', 'F', ap, u0 + 5.01, 3.2, .05, 3.3, 1.4);               // wire entry (faces the nose)
      k.box('steelDark', 'F', ap, u0 + 4.6, 2.8, .8, .25, 1.45);           // clamp cage lip
      k.box('hole', 'F', ap, u0 + 3.1, 3.0, 2.6, .05, 6.2);                // window on the step
      k.thr(ap, 75.1, .65, 1.15);
    }
    k.pick(`${['P1', 'P2', 'P3', 'SW'][bi]} screw terminal`, bi < 3 ? `Pyro channel ${['P1 (PB2)', 'P2 (PA13 — SWD, avoided)', 'P3 (PC3)'][bi]} — 5.08 mm 2-pole block` : 'Switch terminal (function still being tested)', 'F', ac, u0, 10, 10, 10.6);
  });
  // pyro FETs + gate resistors
  [[332, 265], [527, 265], [724, 265]].forEach(([px, py], i) => { const [a, u] = FP(px, py); sot23(k, 'F', a, u, 0, true); k.pick(`U${i + 1} pyro MOSFET`, 'SOT-23-6 low-side switch for the pyro channel', 'F', a, u, 3, 3, 1.1); });
  [[277, 278], [475, 278], [668, 278]].forEach(([px, py]) => { const [a, u] = FP(px, py); chip(k, 'F', a, u, '0603', 'u'); });
  // UART4 port (JST-XH 4) on the USB edge, telemetry port (JST-XH 7) on the far edge
  xhVert(k, 'F', 2.95, 60.6, 4, -1); k.pick('UART4 port — JST-XH 4', 'GND · 5V · RX4 · TX4 (RC input, unused)', 'F', 2.95, 60.6, 5.75, 12.4, 7);
  xhVert(k, 'F', 42.2, 55.0, 7, 1); k.pick('Telemetry port — JST-XH 7', '3.3V · 5V · TX2 · RX2 · SCL2 · SDA2 · GND → XIAO ESP32-C3 on pins 2/3/4/7', 'F', 42.2, 55, 5.75, 19.9, 7);
  // inserted 7-pin plug housing for the XIAO cable
  k.box('plug', 'F', 42.2, 55.0, 4.15, 18.2, 8.2, 1.6);
  for (let i = 0; i < 7; i++) k.box('hole', 'F', 42.2, 55 + (3 - i) * 2.5, 1.2, 1.2, .05, 9.8);
  // USB-C on the +X edge (overhangs ~0.6 mm)
  usbC(k, new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)).setPosition(X(6.75), T, ZZ(48.8)));
  [[-4.3, 1.2], [4.3, 1.2], [-4.3, 5.8], [4.3, 5.8]].forEach(([du, da]) => k.pad('F', 6.75 - da, 48.8 + du, 1.4, 1.6));
  for (let i = 0; i < 12; i++) k.pad('F', 7.4, 48.8 - 2.75 + i * .5, 1.0, .28);
  k.pick('J7 USB-C', 'STM32 ROM DFU — hold BOOT, plug in, flash with read-back', 'F', 3.1, 48.8, 7.4, 9, 3.3);
  // BOOT / RST, PWR LED
  tact(k, 'F', ...FP(255, 757)); k.pick('BOOT button', 'Hold while plugging USB-C to enter DFU', 'F', ...FP(255, 757), 5.3, 3.5, 1.9);
  tact(k, 'F', ...FP(255, 825)); k.pick('RST button', 'MCU reset', 'F', ...FP(255, 825), 5.3, 3.5, 1.9);
  { const [a, u] = FP(250, 885); k.box('ledBody', 'F', a, u, 1.6, .8, .35); k.box('lens', 'F', a, u, 1.2, .7, .25, .35); k.box('tin', 'F', a - .7, u, .25, .8, .4); k.box('tin', 'F', a + .7, u, .25, .8, .4); k.pick('PWR LED', 'Power indicator', 'F', a, u, 1.6, .8, .6); }
  // RGB status LED (5050)
  { const [a, u] = FP(565, 605);
    k.box('ledBody', 'F', a, u, 5.0, 5.0, 1.55);
    k.cyl('lens', 'F', a, u, 1.95, .06, 1.55, 40);
    [['red', -.7], ['grn', 0], ['blu', .7]].forEach(([m, d]) => k.box(m, 'F', a + d, u, .35, .35, .05, 1.5));
    for (const s2 of [-1, 1]) for (const d of [-1.6, 0, 1.6]) { k.box('tin', 'F', a + s2 * 2.65, u + d, .5, .9, .55); k.pad('F', a + s2 * 2.7, u + d, 1.2, 1.1); }
    k.box('hole', 'F', a - 2.1, u + 2.1, .7, .05, .02, 1.55);
    k.pick('Status LED (RGB 5050)', 'PB3 red · PB4 green · PB5 blue — solid green = armed', 'F', a, u, 5, 5, 1.6); }
  // U4: STM32F405RGT6, LQFP-64 rotated 45°
  { const [a, u] = FP(560, 802), F = frame('F', a, u, 45);
    fbox(k, 'ic', F, 10, 1.3, 10, 0, .1, 0);
    fbox(k, 'ic', F, 9.6, .1, 9.6, 0, 1.4, 0);
    fcyl(k, 'black', F, .45, .04, -3.9, 1.5, -3.9, 20);
    for (let sd = 0; sd < 4; sd++) { const Fs = F.clone().multiply(R(sd * 90)); for (let i = 0; i < 16; i++) gull(k, Fs, 5.0, (i - 7.5) * .5, .7); }
    k.decal(textTex(8, 5, [['STM32F405', .95], ['RGT6', .95], ['GH248 VQ', .65], ['CHN 336', .65]], { color: '#8f9296' }), 'F', a, u, 8, 5, 1.5, 45);
    for (let sd = 0; sd < 4; sd++) for (let i = 0; i < 16; i++) { const ang = (45 + sd * 90) * D2R, t = (i - 7.5) * .5, rr = 5.85;
      const pa = a - (rr * Math.cos(ang) + t * Math.sin(ang)), pu = u + (-rr * Math.sin(ang) + t * Math.cos(ang)); k.pad('F', pa, pu, .5, .5); }
    k.pick('U4 · STM32F405RGT6', '168 MHz Cortex-M4F, 1 MB flash, LQFP-64 — runs the 200 Hz control loop', 'F', a, u, 10, 10, 1.5); }
  // W25Q128 flash (SOIC-8)
  { const [a, u] = FP(885, 815), F = frame('F', a, u, 0);
    fbox(k, 'ic', F, 4.9, 1.45, 3.9, 0, .1, 0);
    for (const sd of [90, -90]) { const Fs = F.clone().multiply(R(sd)); for (let i = 0; i < 4; i++) gull(k, Fs, 1.95, (i - 1.5) * 1.27, .75, .42, .2, .45, .6); }
    fcyl(k, 'black', F, .35, .04, 1.7, 1.55, 1.2, 16);
    k.decal(textTex(4.4, 3.2, [['W25Q128', .62], ['JVSIQ', .5]], { color: '#8f9296' }), 'F', a, u, 4.4, 3.2, 1.55);
    k.pick('Dataflash · W25Q128', '16 MB SPI flash on SPI2 (log buffer)', 'F', a, u, 4.9, 6, 1.6); }
  // BMI088 IMU (LGA 3 × 4.5) and barometer (HM1)
  { const [a, u] = FP(562, 992); k.box('ic', 'F', a, u, 3.0, 4.5, .95); k.cyl('white', 'F', a + 1.1, u + 1.8, .2, .02, .95, 12);
    for (let i = 0; i < 7; i++) for (const s2 of [-1, 1]) k.pad('F', a + s2 * 1.45, u - 1.9 + i * .63, .35, .3);
    k.pick('BMI088 IMU', '6-axis accel + gyro on SPI1 — sensor +Z out of this face, +Y toward the terminals', 'F', a, u, 3, 4.5, 1); }
  { const [a, u] = FP(562, 1080); k.box('tin', 'F', a, u, 2.0, 2.5, .3); k.box('steel', 'F', a, u, 1.9, 2.4, .65, .3); k.cyl('hole', 'F', a + .45, u + .6, .17, .02, .95, 12);
    k.pick('HM1 · barometer', 'BMP280-class pressure sensor on I²C (apogee + vertical speed)', 'F', a, u, 2, 2.5, 1); }
  // bulk capacitors C1 / C2 (220 µF 50 V V-chip)
  const capTex = (flip) => canvasTex(8, 8, g => {
    g.fillStyle = '#d6d9dc'; g.beginPath(); g.arc(4, 4, 3.98, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(4, 4, 3.98, 0, 7); g.clip(); g.fillStyle = '#4a4c4e';
    if (flip) g.fillRect(6.2, 0, 2, 8); else g.fillRect(0, 0, 1.8, 8); g.restore();
    g.save(); g.translate(4, 4); if (flip) g.rotate(Math.PI); g.fillStyle = '#3b3d40'; g.textAlign = 'center'; g.font = '600 1.35px Helvetica';
    g.fillText('637aK', .4, -1.3); g.fillText('220', .4, .3); g.fillText('50V', .4, 1.9); g.restore();
    g.strokeStyle = '#b9bcbf'; g.lineWidth = .08; g.beginPath(); g.arc(4, 4, 3.6, 0, 7); g.stroke();
  }, 64);
  electrolytic(k, 'F', ...FP(330, 1172), capTex(false)); k.pick('C1 · 220 µF 50 V', 'Bulk capacitor on the battery rail (absorbs servo current spikes)', 'F', ...FP(330, 1172), 8.3, 8.3, 10.4);
  electrolytic(k, 'F', ...FP(782, 1150), capTex(true)); k.pick('C2 · 220 µF 50 V', 'Bulk capacitor on the servo rail', 'F', ...FP(782, 1150), 8.3, 8.3, 10.4);
  // XT30 battery input (lying flat, mating face at the bottom edge)
  { const ac = 22.6, u0 = .3, u1 = 10.0, Wd = 10.2, H = 5.2, ch = 1.6;
    const sh = new THREE.Shape(); sh.moveTo(-Wd / 2, 0); sh.lineTo(Wd / 2, 0); sh.lineTo(Wd / 2, H - ch); sh.lineTo(Wd / 2 - ch, H); sh.lineTo(-Wd / 2 + ch, H); sh.lineTo(-Wd / 2, H - ch); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: u1 - u0, bevelEnabled: true, bevelSize: .25, bevelThickness: .25, bevelSegments: 2 });
    g.translate(X(ac), T, ZZ(u0)); k.add('xt30', g);
    for (const s2 of [-1, 1]) { // flanges with screw holes
      k.box('xt30', 'F', ac + s2 * 6.4, 5.4, 2.8, 3.0, 1.3); k.cyl('hole', 'F', ac + s2 * 6.7, 5.4, .65, .05, 1.31, 16);
      const ap = ac + s2 * 2.5;                                                   // mating sockets (bottom face)
      k.cylAx('hole', 'F', 'u', ap, u0 - .26, 1.2, .05, 2.4, 24); k.cylAx('gold', 'F', 'u', ap, u0 - .2, .75, .1, 2.4, 20);
      const ah = ac + s2 * 2.8, uh = 15.6;                                         // gold leads bent up into the board
      k.tube('gold', [W('F', ap, u1 - .5, 2.4), W('F', ap, u1 + 1.4, 3.4), W('F', (ap + ah) / 2, 13.2, 4.7), W('F', ah, 15.0, 4.0), W('F', ah, uh, 2.0), W('F', ah, uh, -.2)], .8, 48, 12);
      k.cyl('gold', 'F', ah, uh, 1.3, .9, 0, 24, .9); k.thr(ah, uh, .9, 1.6);
    }
    k.decal(textTex(8, 2.6, [['AMASS', 1.7]], { color: '#c78f10', font: '800' }), 'F', ac, 6.0, 8, 2.6, H + .26, 180);
    k.pick('XT30 battery input', '2S LiPo in (7.4–8.4 V) — through an XT30 extension to the top of the battery bay', 'F', ac, 5.2, 13, 10, 5.3); }
  // servo headers J9 (1,2) and J10 (3,4)
  header2x3(k, 'F', 12.1, 4.7); k.pick('J9 · servo 1 & 2', 'PB0 / PB1 (TIM3) → TVC servos. Header 1 = CAD Servo A (inner), header 2 = CAD Servo B (outer)', 'F', 12.1, 4.7, 5.1, 7.6, 8.5);
  header2x3(k, 'F', 32.6, 4.7); k.pick('J10 · servo 3 & 4', 'PB8 / PB9 (TIM4) — spare', 'F', 32.6, 4.7, 5.1, 7.6, 8.5);
  // mounting screws
  screwCap(k, 'F', 3.9, 3.9); screwCap(k, 'F', 41.1, 3.9); screwCap(k, 'F', 12.9, 60, true); screwCap(k, 'F', 32.3, 60, true);
  k.pick('M3 × 8 socket cap', 'Into heat-set inserts in the FC sled bosses', 'F', 3.9, 3.9, 5.5, 5.5, 3); k.pick('M3 × 8 socket cap', 'Into heat-set inserts in the FC sled bosses', 'F', 41.1, 3.9, 5.5, 5.5, 3);

  /* ================= BACK ================= */
  // through-hole solder joints for every THT pin (both sides show the ring, back gets the fillet)
  // 2512 links R4–R7 and the gold solder-jumper
  [[270, 165, 'a'], [270, 355, 'a'], [270, 540, 'a'], [405, 703, 'u']].forEach(([px, py, d]) => {
    const [a, u] = BP(px, py); chip(k, 'B', a, u, '2512', d);
    k.decal(textTex(2, 2, [['0', 1.6]], { color: '#e8e8e8' }), 'B', a, u, 2, 2, .61, d === 'a' ? 90 : 0); });
  { const [a, u] = BP(290, 742); k.pad('B', a - 1.1, u, 1.9, 4.0, 'gold'); k.pad('B', a + 1.1, u, 1.9, 4.0, 'gold'); }
  // 16 MHz crystal (HC-49 SMD)
  { const [a, u] = BP(640, 245);
    k.box('black', 'B', a, u, 4.9, 11.6, .6);
    const sh = new THREE.Shape(); const L = 10.8, Wd = 4.4, rr = Wd / 2;
    sh.moveTo(-L / 2 + rr, -rr); sh.lineTo(L / 2 - rr, -rr); sh.absarc(L / 2 - rr, 0, rr, -Math.PI / 2, Math.PI / 2); sh.lineTo(-L / 2 + rr, rr); sh.absarc(-L / 2 + rr, 0, rr, Math.PI / 2, Math.PI * 1.5);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 2.9, bevelEnabled: true, bevelSize: .3, bevelThickness: .3, bevelSegments: 3 });
    g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -1, 0)));
    g.translate(X(a), -.6 - .3, ZZ(u)); k.add('steel', g);
    for (const s2 of [-1, 1]) { k.box('tin', 'B', a, u + s2 * 5.6, 2.0, 1.2, .3); k.pad('B', a, u + s2 * 5.6, 2.6, 2.0); }
    k.decal(textTex(9, 3.6, [['16.000', 1.3], ['XXL 4ABA', .8]], { color: '#8d9095' }), 'B', a, u, 3.6, 9, 4.12, 90);
    k.pick('16 MHz crystal (HSE)', 'Clock reference for the STM32 (PLL to 168 MHz)', 'B', a, u, 4.9, 11.6, 4.1); }
  // small passives around the MCU area (from the photo)
  [[550, 318, '0805', 'u', 'C'], [550, 355, '0603', 'u', 'R'], [480, 368, '0805', 'u', 'C'], [480, 405, '0805', 'u', 'C'], [475, 472, '0603', 'u', 'R'], [572, 415, '0603', 'a', 'R'],
   [612, 345, '0603', 'a', 'R'], [646, 345, '0603', 'a', 'R'], [680, 345, '0603', 'a', 'R'], [642, 505, '0805', 'a', 'C'], [682, 505, '0805', 'a', 'C'],
   [420, 190, '0603', 'u', 'R'], [690, 118, '0603', 'u', 'R'], [690, 152, '0603', 'u', 'R'], [634, 135, '0603', 'a', 'R'],
   [555, 632, '0603', 'a', 'R'], [590, 632, '0603', 'a', 'R'],
   [1170, 150, '0603', 'a', 'R'], [1212, 150, '0805', 'a', 'C'], [1315, 150, '0805', 'a', 'C'], [1352, 150, '0805', 'a', 'C'],
   [1345, 390, '0805', 'a', 'C'], [1385, 390, '0805', 'a', 'C'], [1150, 382, '1206', 'a', 'C'],
   [1090, 445, '0603', 'a', 'R'], [1135, 445, '0603', 'a', 'R'], [1175, 445, '0603', 'a', 'R'], [1040, 522, '0603', 'u', 'R'], [1078, 522, '0603', 'a', 'R'],
   [1302, 545, '0805', 'u', 'C'], [1302, 580, '0805', 'u', 'C'], [1302, 615, '0805', 'u', 'C'], [1302, 655, '0805', 'u', 'C'],
   [1215, 765, '0603', 'a', 'R'], [1252, 765, '0603', 'a', 'R']].forEach(([px, py, sz, d, t]) => chip(k, 'B', ...BP(px, py), sz, d, t));
  for (let i = 0; i < 8; i++) chip(k, 'B', ...BP(812 + i * 36.5, 600), '0603', 'a', 'R');   // R20–R27, R29
  [[540, 722], [610, 722]].forEach(([px, py], i) => { sot23(k, 'B', ...BP(px, py), 90); k.pick(`Q${i + 1}`, 'SOT-23 transistor', 'B', ...BP(px, py), 3, 3, 1); });
  sod123(k, 'B', ...BP(1065, 380), 'u'); sod123(k, 'B', ...BP(1110, 532), 'u'); sod123(k, 'B', ...BP(1110, 600), 'u');
  // microSD socket (slot on the +X edge)
  { const [a0, u0] = [6.7, 36.6];
    k.box('black', 'B', a0 + .2, u0, 13.6, 13.4, .45);
    k.box('steel', 'B', a0 - 1.6, u0, 10.0, 13.4, 1.4, .45);
    for (const d of [-4.5, -1.5, 1.5, 4.5]) k.box('steelDark', 'B', a0 - 1.6, u0 + d, 7.5, .35, .04, 1.85);
    k.box('steelDark', 'B', a0 - 6.4, u0, .5, 11.0, .3, 1.55);
    for (let i = 0; i < 8; i++) { k.box('gold', 'B', 10.6, u0 - 4.1 + i * 1.1, 3.2, .55, .25, .45); k.pad('B', 12.6, u0 - 4.1 + i * 1.1, 1.2, .7); }
    for (const s2 of [-1, 1]) { k.box('tin', 'B', a0 - 3, u0 + s2 * 7.0, 2.2, .6, .9); k.box('tin', 'B', a0 + 4, u0 + s2 * 7.0, 2.0, .6, .9); }
    k.decal(textTex(8, 3.4, [['molex', 1.5]], { color: '#a7abb0', font: 'italic 700' }), 'B', a0 - 1.6, u0, 3.4, 8, 1.86, 90);
    k.pick('microSD socket', 'SPI3 — every flight session is logged here; Studio reads it back', 'B', a0, u0, 13.6, 13.4, 1.9); }
  // buzzer
  { const [a, u] = BP(862, 460);
    const sh = new THREE.Shape(), b = 6.5, c = 1.4; sh.moveTo(-b, -b); sh.lineTo(b - c, -b); sh.lineTo(b, -b + c); sh.lineTo(b, b); sh.lineTo(-b, b); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 3.0, bevelEnabled: true, bevelSize: .2, bevelThickness: .2, bevelSegments: 2 }); g.rotateX(Math.PI / 2); g.translate(X(a), -.2, ZZ(u)); k.add('gry', g);
    k.cyl('hole', 'B', a + .3, u - .2, .85, .05, 3.42, 24);
    k.box('tin', 'B', a - 5.2, u + 7.0, 2.4, 1.6, .4); k.box('tin', 'B', a + 5.2, u - 7.0, 2.4, 1.6, .4);
    k.pick('Buzzer', 'PA8 — chirps once a second when armed', 'B', a, u, 13, 13, 3.4); }
  // 7805 regulator (DPAK, U6)
  { const [a, u] = BP(1090, 190);
    k.box('tin', 'B', a - 2.6, u, 2.2, 6.6, .5); k.box('ic', 'B', a + .6, u, 6.1, 6.6, 2.3);
    for (const du of [-2.3, 2.3]) { k.box('tin', 'B', a + 4.6, u + du, 2.2, .8, .5, .2); k.box('tin', 'B', a + 3.75, u + du, .4, .8, 1.0, .2); k.pad('B', a + 4.8, u + du, 2.4, 1.4); }
    k.pad('B', a - 2.4, u, 3.4, 7.2);
    k.decal(textTex(5.6, 5.6, [['7805BG', .9], ['RDS42', .8], ['ON  ◎', .8]], { color: '#8a8d92' }), 'B', a + .6, u, 5.6, 5.6, 2.3, 90);
    k.pick('U6 · 7805 regulator', '5 V linear regulator (DPAK) for logic / servo rail', 'B', a, u, 9, 6.6, 2.3); }
  // IC2 (DFN 3×3), D2 (SMA Schottky)
  { const [a, u] = BP(1340, 262); k.box('ic', 'B', a, u, 3, 3, .85); k.cyl('white', 'B', a - 1.0, u + 1.0, .18, .02, .85, 12);
    for (let i = 0; i < 4; i++) for (const s2 of [-1, 1]) k.pad('B', a + s2 * 1.6, u - .975 + i * .65, .6, .32);
    k.pick('IC2', 'Power-path IC (DFN)', 'B', a, u, 3, 3, .9); }
  { const [a, u] = BP(1372, 705); k.box('ic', 'B', a, u, 2.6, 4.3, 2.1); k.box('gry', 'B', a, u - 1.6, 2.62, .5, .02, 2.1);
    for (const s2 of [-1, 1]) { k.box('tin', 'B', a, u + s2 * 2.45, 1.5, .7, .25); k.box('tin', 'B', a, u + s2 * 2.15, 1.5, .25, 1.0); k.pad('B', a, u + s2 * 2.5, 1.8, 1.6); }
    k.decal(textTex(4, 2.4, [['SS14', .9]], { color: '#9a9da2' }), 'B', a, u + .3, 2.4, 3.6, 2.1, 90);
    k.pick('D2 · SS14 Schottky', 'Reverse-polarity / OR-ing diode on the input', 'B', a, u, 2.6, 4.3, 2.1); }
  // Qwiic (JST-SH 4 right-angle), opening toward the bottom edge
  { const [a, u] = [22.2, 1.2];
    k.box('white', 'B', a, u, 6.0, 4.25, 2.95);
    k.box('hole', 'B', a, u - 2.14, 4.6, .05, 1.5, .7);
    for (let i = 0; i < 4; i++) { k.box('gold', 'B', a - 1.5 + i, u + 2.5, .3, 1.4, .2); k.pad('B', a - 1.5 + i, u + 2.9, .6, 1.4); }
    for (const s2 of [-1, 1]) { k.box('tin', 'B', a + s2 * 3.6, u - .4, 1.2, 1.8, .9); k.pad('B', a + s2 * 3.7, u - .4, 1.6, 2.2); }
    k.pick('Qwiic / STEMMA QT', 'I²C expansion (JST-SH 4)', 'B', a, u, 7, 4.3, 3); }
  // solder fillets for every through-hole pin
  k.th.forEach(([a, u, r, ring]) => { k.cyl('tin', 'B', a, u, ring, .95, 0, 18, r * .9); k.pad('B', a, u, ring * 2.1, ring * 2.1, 'ring'); });
  k.pick('Solder side', 'Through-hole joints for the terminals, JST ports, servo headers and XT30', 'B', 22.5, 40, 45, 80, .1);

  /* ================= silkscreen + copper (canvas textures) ================= */
  const silk = side => canvasTex(45, 80, g => drawSide(g, side, k), 26);
  const texF = silk('F'), texB = silk('B');
  for (const [side, tex] of [['F', texF], ['B', texB]]) {
    const pg = new THREE.PlaneGeometry(45, 80);
    if (side === 'F') { pg.rotateX(-Math.PI / 2); pg.rotateY(Math.PI); pg.translate(0, T + .006, Z0 + 40); }
    else { pg.rotateX(Math.PI / 2); pg.translate(0, -.006, Z0 + 40); }
    group.add(new THREE.Mesh(pg, new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, roughness: .35, clearcoat: .6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 })));
  }

  /* ================= XIAO ESP32-C3 + cable ================= */
  const kx = new Kit();
  if (withXiao) buildXiao(kx);
  if (withWires) buildXiaoCable(kx);

  /* merge */
  for (const [key, list] of Object.entries(k.g)) {
    const mesh = new THREE.Mesh(mergeGeometries(list, false), M[key]); mesh.name = key; group.add(mesh);
  }
  k.decals.forEach(([g, tex]) => group.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: .6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }))));
  const picks = [];
  k.picks.forEach(p => {
    const g = new THREE.BoxGeometry(p.sa + .4, p.h + .2, p.su + .4); g.translate(X(p.a), Y(p.side, p.base, p.h + .2), ZZ(p.u));
    const m = new THREE.Mesh(g, M.pick); m.userData = { name: p.name, desc: p.desc }; group.add(m); picks.push(m);
  });
  const xiao = new THREE.Group(); xiao.name = 'XIAO';
  for (const [key, list] of Object.entries(kx.g)) xiao.add(new THREE.Mesh(mergeGeometries(list, false), M[key]));
  kx.decals.forEach(([g, tex]) => xiao.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: .6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }))));
  kx.xpicks?.forEach(([name, desc, c, s3]) => { const g = new THREE.BoxGeometry(...s3); g.translate(...c); const m = new THREE.Mesh(g, M.pick); m.userData = { name, desc }; xiao.add(m); picks.push(m); });
  group.add(xiao);
  return { group, picks, xiao };
}

/* ---------- silkscreen / copper artwork ---------- */
function drawSide(g, side, k) {
  const front = side === 'F';
  const cx = a => front ? a : 45 - a, cy = u => 80 - u;
  const rnd = (() => { let s = front ? 11 : 29; return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648); })();
  // copper traces under the mask: octilinear routes between pads
  const P = k.pads[side].filter(p => p[4] !== 'ring' && p[4] !== 'gold').map(p => [cx(p[0]), cy(p[1])]);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const route = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.min(Math.abs(dx), Math.abs(dy));
    const m = rnd() < .5 ? [p[0] + Math.sign(dx) * d, p[1] + Math.sign(dy) * d] : [q[0] - Math.sign(dx) * d, q[1] - Math.sign(dy) * d];
    g.beginPath(); g.moveTo(...p); g.lineTo(...m); g.lineTo(...q); g.stroke(); return m; };
  g.strokeStyle = 'rgba(150,80,210,.55)';
  for (let i = 0; i < P.length; i++) {
    if (rnd() < .45) continue;
    const p = P[i]; let best = null, bd = 1e9;
    for (let t = 0; t < 6; t++) { const q = P[Math.floor(rnd() * P.length)]; const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d > 3 && d < 22 && d < bd) { bd = d; best = q; } }
    if (!best) continue;
    g.lineWidth = rnd() < .15 ? .6 : .22; const m = route(p, best);
    if (rnd() < .35) { g.save(); g.fillStyle = '#c9ccd0'; g.beginPath(); g.arc(m[0], m[1], .38, 0, 7); g.fill(); g.fillStyle = '#18101f'; g.beginPath(); g.arc(m[0], m[1], .17, 0, 7); g.fill(); g.restore(); }
  }
  // power planes (thick)
  g.strokeStyle = 'rgba(160,90,220,.45)'; g.lineWidth = 1.4;
  if (front) { route([cx(19.8), cy(15.6)], [cx(8.8), cy(17.6)]); route([cx(25.4), cy(15.6)], [cx(35.3), cy(19.1)]); route([cx(8.8), cy(22)], [cx(8.8), cy(68)]); }
  else { route([cx(19.8), cy(15.6)], [cx(6.4), cy(21)]); route([cx(6.4), cy(28)], [cx(31), cy(36)]); }
  // pads (HASL), gold jumper, rings
  k.pads[side].forEach(([a, u, sa, su, kind]) => {
    const x = cx(a), y = cy(u);
    if (kind === 'ring') { g.fillStyle = '#cfd2d5'; g.beginPath(); g.arc(x, y, sa / 2, 0, 7); g.fill(); return; }
    g.fillStyle = kind === 'gold' ? '#e2b24a' : '#cdd0d3'; g.fillRect(x - sa / 2, y - su / 2, sa, su);
  });
  // silkscreen
  g.fillStyle = '#f2f0ea'; g.strokeStyle = '#f2f0ea'; g.textBaseline = 'middle'; g.textAlign = 'center';
  const T2 = (t, a, u, size, rot = 0, font = '700', fam = 'Helvetica, Arial, sans-serif') => { g.save(); g.translate(cx(a), cy(u)); g.rotate(rot * D2R); g.font = `${font} ${size}px ${fam}`; g.fillText(t, 0, 0); g.restore(); };
  if (front) {
    const L = (t, px, py, s, r = 0, f, fam) => { const [a, u] = FP(px, py); T2(t, a, u, s, r, f, fam); };
    ['P1', 'P2', 'P3', 'SW'].forEach((t, i) => L(t, [212, 410, 606, 803][i], 255, 2.1, 0, '800'));
    ['R1', 'R2', 'R3'].forEach((t, i) => L(t, [250, 448, 642][i], 275, .9, -90));
    ['U1', 'U2', 'U3'].forEach((t, i) => L(t, [335, 530, 727][i], 312, .6));
    g.textAlign = 'left'; ['GND', '5v', 'RX4', 'TX4'].forEach((t, i) => L(t, 297, [360, 408, 452, 497][i], 1.15, 0, '600'));
    g.textAlign = 'right'; ['3.3v', '5v', 'TX2', 'RX2', 'SCL2'].forEach((t, i) => L(t, 838, [385, 433, 475, 520, 563][i], 1.15, 0, '600')); L('SDA2', 838, 628, .8, 0, '600'); L('GND', 838, 655, 1.15, 0, '600');
    g.textAlign = 'center';
    L("Mr Wong's", 565, 410, 2.2, 0, '400', '"Comic Sans MS", "Chalkboard SE", "Marker Felt", cursive');
    L('EasyTVC', 563, 492, 5.0, 0, '600', '"Trebuchet MS", "Gill Sans", Helvetica, sans-serif');
    L('v0.1', 705, 560, 1.05, 0, '600'); L('J7', 318, 618, .95, -90); L('U4', 465, 718, .95, -45);
    g.textAlign = 'left'; L('boot', 307, 760, 1.2, 0, '600'); L('RST', 307, 828, 1.2, 0, '600'); L('PWR', 307, 885, 1.2, 0, '600'); g.textAlign = 'center';
    L('C1', 330, 1025, 1.1); L('C2', 782, 1025, 1.1); L('HM1', 562, 1132, 1.2);
    L('+', 445, 1180, 1.6); L('+', 668, 1083, 1.6); L('−', 467, 1213, 1.6); L('+', 652, 1213, 1.6);
    L('1', 357, 1297, .95); L('2', 403, 1297, .95); L('J9', 440, 1355, .95); L('10', 668, 1355, .95); L('3', 710, 1297, .95); L('4', 755, 1297, .95);
    g.textAlign = 'left'; L('5v', 300, 1375, 1.0, 0, '600'); L('GND', 296, 1415, 1.0, 0, '600'); g.textAlign = 'center';
    L('Brian Wong, 2024', 915, 1080, 1.15, -90, '600');
    g.textAlign = 'center';
    // outlines
    g.lineWidth = .15;
    const box = (a, u, sa, su) => g.strokeRect(cx(a) - sa / 2, cy(u) - su / 2, sa, su);
    [[332, 265], [527, 265], [724, 265]].forEach(([px, py]) => { const [a, u] = FP(px, py); g.beginPath(); g.arc(cx(a) - 1.2, cy(u) + 2.1, .18, 0, 7); g.fill(); });
    { const [a, u] = FP(250, 885); box(a, u, 2.4, 1.4); }
    // rocket logo
    { const [a, u] = FP(415, 935); g.save(); g.translate(cx(a), cy(u)); g.rotate(-40 * D2R); g.lineWidth = .28;
      g.beginPath(); g.moveTo(0, -4); g.bezierCurveTo(2.2, -2, 2.2, 2, 1.3, 3.2); g.lineTo(-1.3, 3.2); g.bezierCurveTo(-2.2, 2, -2.2, -2, 0, -4); g.stroke();
      g.beginPath(); g.arc(0, -.6, .9, 0, 7); g.stroke();
      g.beginPath(); g.moveTo(-1.6, 1.2); g.quadraticCurveTo(-3.4, 2.6, -2.6, 4.4); g.lineTo(-1.2, 3.2); g.stroke();
      g.beginPath(); g.moveTo(1.6, 1.2); g.quadraticCurveTo(3.4, 2.6, 2.6, 4.4); g.lineTo(1.2, 3.2); g.stroke();
      g.beginPath(); g.moveTo(-1, 3.4); g.quadraticCurveTo(0, 6.5, 1, 3.4); g.stroke(); g.restore(); }
  } else {
    const L = (t, px, py, s, r = 0, f = '700') => { const [a, u] = BP(px, py); T2(t, a, u, s, r, f); };
    // photo-horizontal text runs along u (rot 90 on this canvas); photo-vertical reads along a (rot 0)
    [['R6', 318, 165], ['R5', 318, 355], ['R4', 318, 540]].forEach(([t, x, y]) => L(t, x, y, 1.3, 0));
    [['R7', 415, 662], ['R8', 432, 165], ['C4', 437, 368], ['C3', 437, 405], ['C5', 512, 320], ['R12', 548, 385], ['R9', 476, 446], ['Q1', 540, 682], ['Q2', 612, 682],
     ['R19', 690, 88], ['U6', 1080, 120], ['C8', 1150, 412], ['R28', 1040, 503], ['C13', 1352, 545], ['C12', 1352, 580], ['C11', 1352, 615], ['C10', 1352, 655], ['D2', 1360, 752]]
      .forEach(([t, x, y]) => L(t, x, y, 1.05, 90));
    [['R11', 574, 452], ['R14', 612, 385], ['R15', 646, 385], ['R17', 680, 385], ['C6', 642, 455], ['C7', 682, 455], ['R10', 556, 580], ['R13', 591, 580],
     ['R34', 1170, 100], ['C9', 1212, 100], ['C14', 1302, 165], ['C16', 1352, 165], ['IC2', 1290, 262], ['C15', 1345, 342], ['C17', 1385, 342],
     ['R30', 1080, 470], ['R32', 1135, 470], ['R33', 1175, 470], ['R31', 1078, 560], ['R35', 1215, 722], ['R36', 1252, 722]]
      .forEach(([t, x, y]) => L(t, x, y, 1.05, 0));
    for (let i = 0; i < 8; i++) L(['R20', 'R21', 'R22', 'R23', 'R24', 'R25', 'R27', 'R29'][i], 812 + i * 36.5, 652, 1.0, 0);
    L('v0.1', 1158, 770, 1.3, 90); L('Brian Wong, 2024', 1340, 805, 1.35, 90);
    L('qwiic', 1402, 448, 1.4, 0, '800');
    g.lineWidth = .15; { const [a, u] = BP(1372, 705); g.strokeRect(cx(a) - 1.9, cy(u) - 3.1, 3.8, 6.2); }
    g.fillStyle = '#e2b24a'; { const [a, u] = BP(290, 742); g.fillRect(cx(a) - 2.1, cy(u) - 2, 2, 4); g.fillRect(cx(a) + .1, cy(u) - 2, 2, 4); }
  }
  // drill holes punched through the artwork
  g.globalCompositeOperation = 'destination-out';
  [[3.9, 3.9, 1.95], [41.1, 3.9, 1.95], [12.9, 60, 1.6], [32.3, 60, 1.6], [34.6, 51.0, 1.25]].forEach(([a, u, r]) => { g.beginPath(); g.arc(cx(a), cy(u), r, 0, 7); g.fill(); });
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#0b0b0c'; k.th.forEach(([a, u, r]) => { g.beginPath(); g.arc(cx(a), cy(u), r * .55, 0, 7); g.fill(); });
}

/* ---------- XIAO ESP32-C3 (CAD box: x ±8.9, y −13.6…−12.4, z 285…306) ---------- */
function buildXiao(k) {
  const yF = -12.4, zc = 295.5;
  k.wbox('xiao', 0, -13.0, zc, 17.8, 1.2, 21);
  for (const sx of [-1, 1]) for (let i = 0; i < 7; i++) {
    const z = 287.87 + i * 2.54;
    const c = new THREE.CylinderGeometry(.62, .62, 1.22, 18); c.translate(sx * 8.9, -13.0, z); k.add('gold', c);
    const h = new THREE.CylinderGeometry(.36, .36, 1.24, 14); h.translate(sx * 8.9, -13.0, z); k.add('hole', h);
    k.wbox('gold', sx * 8.2, yF + .02, z, 1.1, .04, 1.3);
    // male header (on the far side), pins and plastic
    k.wbox('gold', sx * 7.62, -18.4, z, .64, 9.6, .64);
    const tip = new THREE.CylinderGeometry(.05, .32, .6, 4); tip.rotateX(Math.PI); tip.translate(sx * 7.62, -23.5, z); k.add('gold', tip);
    const sj = new THREE.CylinderGeometry(.35, .8, .7, 14); sj.translate(sx * 7.62, yF + .35, z); k.add('tin', sj);
  }
  for (const sx of [-1, 1]) k.wbox('black', sx * 7.62, -14.85, 295.49, 2.5, 2.5, 17.78);
  // USB-C (opening up the rocket, +z)
  usbC(k, new THREE.Matrix4().makeTranslation(0, yF, 300.15));
  // RF shield with markings
  k.wbox('steel', 0, yF + 1.2, 292.0, 10.4, 2.4, 10.4);
  k.wbox('steelDark', 0, yF + 2.41, 292, 9.8, .02, .3);
  k.decals.push([(() => { const g = new THREE.PlaneGeometry(9.6, 9.6); g.rotateX(-Math.PI / 2); g.rotateY(Math.PI); g.translate(0, yF + 2.42, 292); return g; })(),
    textTex(9.6, 9.6, [['XIAO', 1.7], ['ESP32C3', 1.25], ['', .6], ['Seeed Studio', .75]], { color: '#6f7479', font: '800' })]);
  // U.FL antenna connector, buttons, LEDs, passives
  k.wbox('white', -6.2, yF + .3, 287.6, 2.6, .6, 2.6); const uf = new THREE.CylinderGeometry(.95, .95, .7, 24); uf.translate(-6.2, yF + .95, 287.6); k.add('gold', uf);
  for (const sx of [-1, 1]) { k.wbox('tact', sx * 5.8, yF + .35, 303.7, 2.6, .7, 1.7); k.wbox('white', sx * 5.8, yF + .8, 303.7, 1.4, .3, .9); }
  [[-5.8, 298.6], [5.8, 298.6]].forEach(([x, z]) => { k.wbox('ledBody', x, yF + .2, z, 1.0, .4, .5); });
  [[3.6, 297.8], [4.9, 297.8], [-3.6, 297.8], [-6.6, 291], [6.6, 291], [6.6, 293.5], [-6.6, 294.2]].forEach(([x, z], i) => { k.wbox(i % 2 ? 'cer' : 'res', x, yF + .2, z, .5, .35, 1.0); k.wbox('tin', x, yF + .2, z - .45, .5, .36, .12); k.wbox('tin', x, yF + .2, z + .45, .5, .36, .12); });
  // two XH-2 plugs on the header pins: (5V, GND) and (D2, D3)
  [[-7.62, 301.84], [7.62, 296.76]].forEach(([x, z]) => { k.wbox('plug', x, -20.2, z, 4.15, 5.6, 4.9); k.wbox('hole', x, -23.01, z - 1.25, 1.1, .02, 1.1); k.wbox('hole', x, -23.01, z + 1.25, 1.1, .02, 1.1); });
  (k.xpicks || (k.xpicks = [])).push(['XIAO ESP32-C3', 'Wireless telemetry bridge (DroneBridge) on USART2 — 5V, GND, D2 ← TX2, D3 ← RX2', [0, -13, 295.5], [18.4, 3.4, 21.6]]);
}
/* XH-7 (front, a 42.2) → around the board edge → XIAO plugs.  pin u: 3.3V 62.5 … GND 47.5 */
function buildXiaoCable(k) {
  const wires = [['red', 60.0, -7.62, 303.11, 0], ['yel', 57.5, 7.62, 298.03, 1], ['blu', 55.0, 7.62, 295.49, 2], ['blk', 47.5, -7.62, 300.57, 3]];
  wires.forEach(([m, u, xt, zt, i]) => {
    const zs = Z0 + u, x0 = X(42.2) + (i - 1.5) * .25;
    k.tube(m, [new THREE.Vector3(x0, T + 9.6, zs), new THREE.Vector3(x0, T + 12.5 + i * .3, zs), new THREE.Vector3(-25.5 - i * .9, 11 - i * .5, zs + 1 + i),
      new THREE.Vector3(-30.5 - i * .7, 1, zs + 6 + i * 2), new THREE.Vector3(-29 - i * .6, -11, (zs + zt) / 2 + 4), new THREE.Vector3(-18 + i * 2, -25.5 - i * .4, zt + 2),
      new THREE.Vector3(xt, -27.5, zt), new THREE.Vector3(xt, -23, zt)], .62, 90, 10);
  });
  (k.xpicks || (k.xpicks = [])).push(['XIAO cable', 'Pre-crimped XH wires: board pins 2/3/4/7 → XIAO 5V, D2, D3, GND (two 2-pin plugs on the XIAO header)', [-28, -2, 286], [8, 30, 30]]);
}

/* ---------- OVONIC 2S 450 mAh pack in the battery sled ---------- */
export function buildBattery() {
  const M = mats(), grp = new THREE.Group(), k = new Kit();
  const pack = new THREE.Mesh(new RoundedBoxGeometry(16.5, 13.5, 62, 4, 1.4), M.batt); pack.position.set(0, -6, 373); grp.add(pack);
  const lab = canvasTex(16.5, 62, (g, w, h) => {
    g.fillStyle = '#f4f4f2'; g.fillRect(1.2, 6, w - 2.4, 50);
    g.fillStyle = '#1d3f7a'; g.fillRect(1.2, 6, w - 2.4, 9);
    g.save(); g.translate(w / 2, 31); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#1d3f7a'; g.font = '900 3.4px Helvetica'; g.fillText('OVONIC', -2, -3.6);
    g.fillStyle = '#d23c2a'; g.font = '800 2.6px Helvetica'; g.fillText('450mAh 2S1P', -2, 0);
    g.fillStyle = '#333'; g.font = '600 1.7px Helvetica'; g.fillText('7.4V  80C  LiPo  3.33Wh', -2, 3.2); g.restore();
    g.fillStyle = '#fff'; g.font = '700 2.2px Helvetica'; g.textAlign = 'center'; g.fillText('2S', w / 2, 11);
  }, 30);
  const lg = new THREE.PlaneGeometry(16.5, 62); lg.rotateX(-Math.PI / 2); lg.rotateY(Math.PI); lg.translate(0, .78, 373);
  grp.add(new THREE.Mesh(lg, new THREE.MeshStandardMaterial({ map: lab, transparent: true, roughness: .4 })));
  // main leads (red / black silicone) to an XT30 female, balance lead to a JST-XH 3
  [['red', -3], ['blk', 3]].forEach(([m, x]) => k.tube(m, [new THREE.Vector3(x, -2, 403.5), new THREE.Vector3(x, -2, 408), new THREE.Vector3(x * 1.3 + 4, 6, 412), new THREE.Vector3(10 + x * .4, 12, 409)], .85, 40, 10));
  k.wbox('xt30', 11, 14, 407, 10.4, 5.2, 8);
  ['blk', 'red', 'red'].forEach((m, i) => k.tube(m, [new THREE.Vector3(-5 + i * .9, -10, 403.5), new THREE.Vector3(-5 + i * .9, -11, 408), new THREE.Vector3(-12 + i * .9, -14, 411), new THREE.Vector3(-16 + i * .9, -10, 406)], .45, 30, 8));
  k.wbox('white', -15.1, -10, 403.5, 7.4, 5.75, 5);
  for (const [key, list] of Object.entries(k.g)) grp.add(new THREE.Mesh(mergeGeometries(list, false), M[key]));
  return grp;
}
