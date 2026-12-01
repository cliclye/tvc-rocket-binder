import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { buildEasyTVC, buildBattery } from './board.js?v=17';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { runTrajectory } from './sim.js?v=17';

const D2R = Math.PI / 180;
const loader = new STLLoader();
const cache = {};
export function loadSTL(name) {
  if (!cache[name]) cache[name] = new Promise((res, rej) =>
    loader.load('assets/stl/' + name + '.stl', g => res(g), undefined, rej));
  return cache[name];
}

/* ---------- materials ---------- */
export const COL = {
  petg: 0xdfe2e3, petgDark: 0x9aa3a8, kraft: 0xc9a27a, motorTube: 0xe8846b, f15: 0xcfb787,
  servo: 0x2f3e4c, horn: 0xf4f4f2, rod: 0x6a4cff, pcb: 0x5b2a86, xiao: 0x2a7b3f, chute: 0xe0663a,
  nomex: 0xd8c45a, kevlar: 0xe3b23c, steel: 0xb8bdc2, battery: 0x3b6fb6, black: 0x30353a
};
function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.05, ...opts });
}
function addEdges(mesh, opacity = 0.22, angle = 35) {
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, angle),
    new THREE.LineBasicMaterial({ color: 0x1c2024, transparent: true, opacity }));
  e.raycast = () => {};
  mesh.add(e);
  return mesh;
}
function stlMesh(geo, color, opts) {
  const m = new THREE.Mesh(geo, mat(color, opts));
  return addEdges(m);
}
/* revolve a (r,z) profile around CAD z */
function lathe(pts, color, opts, seg = 72) {
  const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg);
  g.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, mat(color, { side: THREE.DoubleSide, ...opts }));
  return addEdges(m, 0.18, 40);
}
function tube(ro, ri, z0, z1, color, opts) {
  return lathe([[ri, z0], [ro, z0], [ro, z1], [ri, z1], [ri, z0]], color, opts);
}
function box(sx, sy, sz, cx, cy, cz, color) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat(color));
  m.position.set(cx, cy, cz);
  return addEdges(m, 0.3);
}

/* ---------- renderer helper ---------- */
function makeView(canvas, { fov = 30, near = 1, far = 20000, bloom = false, bg = null } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  if (bg !== null) scene.background = new THREE.Color(bg);
  const camera = new THREE.PerspectiveCamera(fov, 1, near, far);
  let composer = null, bloomPass = null;
  if (bloom) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.9, 0.5, 1.15);
    composer.addPass(bloomPass); composer.addPass(new OutputPass());
  }
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d4c8, 0.7));
  const d1 = new THREE.DirectionalLight(0xffffff, 1.3); d1.position.set(400, 800, 600); scene.add(d1);
  const d2 = new THREE.DirectionalLight(0xffffff, 0.6); d2.position.set(-600, -200, -400); scene.add(d2);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = true;
  let visible = true, frameFns = [];
  new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(canvas);
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
      if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); }
    }
  }
  function loop(t) {
    requestAnimationFrame(loop);
    if (!visible) return;
    resize();
    frameFns.forEach(f => f(t));
    controls.update();
    composer ? composer.render() : renderer.render(scene, camera);
  }
  requestAnimationFrame(loop);
  return { renderer, scene, camera, controls, bloomPass, onFrame: f => frameFns.push(f) };
}

/* CAD frame (z up, mm) -> three (y up) */
function cadRoot() {
  const g = new THREE.Group();
  g.rotation.x = -Math.PI / 2;
  return g;
}

/* ================================================================
   Gimbal kinematics — port of pose_mats() in CAD/v57lib.py
   ================================================================ */
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const PX = V(0, 0, 57.2), PY = V(0, 0, 57.4);
const HA0 = V(17.47, -30.26, 18.74), SA = V(17.47, -30.26, 27.74), QA0 = V(22.45, 0.0, 14.4);
const HB0 = V(-30.17, -14.85, 98.49), SB = V(-30.17, -14.85, 89.49), QB0 = V(-0.5, -26.2, 98.85);
function rotAbout(axis, deg, c) {
  const r = axis === 'x' ? new THREE.Matrix4().makeRotationX(deg * D2R) : new THREE.Matrix4().makeRotationY(deg * D2R);
  return new THREE.Matrix4().makeTranslation(c.x, c.y, c.z).multiply(r).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
}
const T = v => new THREE.Matrix4().makeTranslation(v.x, v.y, v.z);
function seq(...ms) { const r = new THREE.Matrix4(); ms.forEach(m => r.premultiply(m)); return r; } // first applied first
function solve(errFn) {
  let min = 1e9; const s = [];
  for (let i = -700; i <= 700; i++) { const a = i * 0.1, e = errFn(a); s.push([a, e]); if (e < min) min = e; }
  let best = null;
  for (const [a, e] of s) if (e < min + 0.03 && (!best || Math.abs(a) < Math.abs(best[0]))) best = [a, e];
  return best;
}
export function gimbalPose(ax, ay) {
  const Mx = rotAbout('x', ax, PX), My = rotAbout('y', ay, PY);
  const QA = QA0.clone().applyMatrix4(Mx);
  const LAL = Math.hypot(QA0.y - HA0.y, QA0.z - HA0.z);
  const HAof = ph => { const a = (-90 + ph) * D2R; return V(SA.x, SA.y + 9 * Math.cos(a), SA.z + 9 * Math.sin(a)); };
  const [ph, eA] = solve(ph => { const H = HAof(ph); return Math.abs(Math.hypot(QA.y - H.y, QA.z - H.z) - LAL); });
  const HA = HAof(ph);
  const al = (Math.atan2(QA.z - HA.z, QA.y - HA.y) - Math.atan2(QA0.z - HA0.z, QA0.y - HA0.y)) / D2R;
  const QB = QB0.clone().applyMatrix4(My);
  const LBL = Math.hypot(QB0.x - HB0.x, QB0.z - HB0.z);
  const HBof = ps => { const a = ps * D2R; return V(SB.x + 9 * Math.sin(a), SB.y, SB.z + 9 * Math.cos(a)); };
  const [ps, eB] = solve(ps => { const H = HBof(ps); return Math.abs(Math.hypot(QB.x - H.x, QB.z - H.z) - LBL); });
  const HB = HBof(ps);
  const be = (Math.atan2(QB.x - HB.x, QB.z - HB.z) - Math.atan2(QB0.x - HB0.x, QB0.z - HB0.z)) / D2R;
  return {
    ph, ps, eA, eB,
    motor: seq(Mx, My), inner: My,
    hornA: seq(rotAbout('x', ph, SA), My), hornB: rotAbout('y', ps, SB),
    rodA: seq(rotAbout('x', al, HA0), T(HA.clone().sub(HA0)), My),
    rodB: seq(rotAbout('y', be, HB0), T(HB.clone().sub(HB0))),
  };
}

/* ---------- build the TVC mount (real meshes) ---------- */
async function buildTVC() {
  const names = ['outer', 'inner', 'motor', 'f15', 'hornA', 'hornB', 'rodA', 'rodB', 'servoA', 'servoB'];
  const geos = await Promise.all(names.map(loadSTL));
  const g = {}; names.forEach((n, i) => g[n] = geos[i]);
  const parts = {
    outer: stlMesh(g.outer, COL.petg),
    inner: stlMesh(g.inner, COL.petgDark),
    servoA: stlMesh(g.servoA, COL.servo),
    servoB: stlMesh(g.servoB, COL.servo),
    motor: stlMesh(g.motor, COL.motorTube),
    f15: stlMesh(g.f15, COL.f15),
    hornA: stlMesh(g.hornA, COL.horn),
    hornB: stlMesh(g.hornB, COL.horn),
    rodA: stlMesh(g.rodA, COL.rod),
    rodB: stlMesh(g.rodB, COL.rod),
  };
  const grp = new THREE.Group();
  Object.values(parts).forEach(m => grp.add(m));
  const moving = ['inner', 'servoA', 'motor', 'f15', 'hornA', 'hornB', 'rodA', 'rodB'];
  moving.forEach(k => parts[k].matrixAutoUpdate = false);
  function setPose(ax, ay) {
    const p = gimbalPose(ax, ay);
    parts.motor.matrix.copy(p.motor); parts.f15.matrix.copy(p.motor);
    parts.inner.matrix.copy(p.inner); parts.servoA.matrix.copy(p.inner);
    parts.hornA.matrix.copy(p.hornA); parts.hornB.matrix.copy(p.hornB);
    parts.rodA.matrix.copy(p.rodA); parts.rodB.matrix.copy(p.rodB);
    moving.forEach(k => parts[k].matrixWorldNeedsUpdate = true);
    return p;
  }
  setPose(0, 0);
  return { grp, parts, setPose };
}

/* ================================================================
   HERO: whole rocket
   ================================================================ */
export async function initHero(canvas, { onReady, calloutsEl, linesEl, onLaunch }) {
  const v = makeView(canvas, { fov: 26, far: 200000, bloom: true, bg: 0x04060e });
  const { scene, camera, controls } = v;
  /* deep-space stage: rim light, starfield, nebula glows */
  const rim = new THREE.DirectionalLight(0x7d8bff, 2.2); rim.position.set(-900, 300, -1200); scene.add(rim);
  const warm = new THREE.DirectionalLight(0xffb48a, 0.9); warm.position.set(900, -400, 600); scene.add(warm);
  const space = new THREE.Group(); scene.add(space);
  { const N = 5000, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = 30000 + Math.random() * 30000, q = Math.sqrt(1 - u * u);
      pos.set([r * q * Math.cos(th), r * u, r * q * Math.sin(th)], i * 3);
      const t = Math.random(), c = t < .08 ? [1, .75, .55] : t < .2 ? [.7, .78, 1] : [1, 1, 1], b = .45 + Math.random() * .55; col.set(c.map(x => x * b), i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    space.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: .95, depthWrite: false })));
    const tex = glowTex();
    [[0x6a4cff, -14000, 5000, -30000, 26000, .22], [0xff5a1f, 16000, -6000, -32000, 22000, .14], [0x2a8cff, 2000, 12000, -36000, 30000, .12]].forEach(([c, x, y, z, s2, o]) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: c, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending })); sp.position.set(x, y, z); sp.scale.setScalar(s2); space.add(sp); });
  }
  const tilt = new THREE.Group(); tilt.rotation.z = -1.22; scene.add(tilt);
  const root = cadRoot(); tilt.add(root);
  const cad = new THREE.Group(); cad.position.z = -500; root.add(cad);

  const groups = {}; const mk = (k, off) => { const gg = new THREE.Group(); gg.userData.off = off; groups[k] = gg; cad.add(gg); return gg; };
  const tvcG = mk('tvc', -150), baffleG = mk('baffle', -80), lowerG = mk('lower', 0), avG = mk('avionics', 40),
    batG = mk('battery', 120), coupG = mk('coupler', 210), upperG = mk('upper', 280), pistonG = mk('piston', 330),
    chuteG = mk('chute', 400), noseG = mk('nose', 520);

  const tubeMats = [];
  const [tubeGeo, sledGeo, capGeo, tvc] = await Promise.all([
    loadSTL('tube'), loadSTL('sled57'), loadSTL('cap'), buildTVC()]);

  const lower = stlMesh(tubeGeo, COL.kraft, { side: THREE.DoubleSide }); lowerG.add(lower); tubeMats.push(lower.material);
  tvcG.add(tvc.grp);
  baffleG.add(tube(37.0, 0.01, 124, 128, COL.black));
  avG.add(stlMesh(sledGeo, COL.petg));
  avG.add(stlMesh(capGeo, COL.petgDark));
  avG.add(buildEasyTVC().group);
  // battery sled
  batG.add(tube(37.0, 33.5, 332, 336, COL.petg));
  batG.add(tube(37.0, 33.5, 410, 414, COL.petg));
  batG.add(box(8, 4, 82, 0, -31, 373, COL.petg));
  batG.add(buildBattery());
  // rail buttons (45°, z 212 / 416)
  [212, 416].forEach(z => {
    const b = lathe([[0.01, 0], [5.5, 0], [5.5, 2], [3.5, 2], [3.5, 5], [5.5, 5], [5.5, 7], [0.01, 7]], COL.black, {}, 24);
    b.rotation.y = Math.PI / 2;                      // button axis (z) -> radial x
    const h = new THREE.Group(); h.add(b); h.rotation.z = Math.PI / 4;
    h.position.set(Math.cos(Math.PI / 4) * 38.1, Math.sin(Math.PI / 4) * 38.1, z); lowerG.add(h);
  });
  // coupler + BPS bulkhead
  coupG.add(tube(37.15, 36.15, 417.2, 519.2, 0xa88560));
  coupG.add(lathe([[0.01, 494.2], [36.0, 494.2], [36.0, 519.2], [29.3, 519.2], [29.3, 504.2], [0.01, 504.2]], 0x4a5560));
  [-18, 18].forEach(y => { const w = tube(5, 3.65, 504.2, 516, 0x6c7780); w.position.y = y; coupG.add(w); });
  const ub = new THREE.Mesh(new THREE.TorusGeometry(15.25, 2.2, 10, 30, Math.PI), mat(COL.steel, { metalness: .6, roughness: .3 }));
  ub.rotation.x = Math.PI / 2; ub.position.z = 519.2; coupG.add(ub);
  // upper tube
  const upper = tube(38.1, 37.21, 467.2, 880, COL.kraft); upperG.add(upper); tubeMats.push(upper.material);
  // piston
  pistonG.add(lathe([[35.6, 519.2], [37.0, 519.2], [37.0, 621.2], [0.01, 621.2], [0.01, 617.2], [35.6, 617.2]], COL.petg));
  // chute in nomex, kevlar
  chuteG.add(lathe([[0.01, 627], [30, 627], [32, 640], [32, 730], [30, 743], [0.01, 743]], COL.chute));
  chuteG.add(tube(32.6, 32.2, 632, 738, COL.nomex, { transparent: true, opacity: .55 }));
  const kv = []; for (let i = 0; i <= 60; i++) { const z = 621 + i * 3.6; kv.push(new THREE.Vector3(Math.cos(i * .9) * 6 + (i < 35 ? 30 : 0), Math.sin(i * .9) * 6, z)); }
  chuteG.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(kv), 200, 0.9, 6), mat(COL.kevlar)));
  // nose: shoulder + 115 elliptical
  const np = [[0.01, 830], [37.1, 830], [37.1, 880], [38.1, 880]];
  for (let i = 1; i <= 30; i++) { const h = 117.6 * i / 30; np.push([Math.max(0.01, 38.1 * Math.sqrt(Math.max(0, 1 - (h / 117.6) ** 2))), 880 + h]); }
  noseG.add(lathe(np, 0x2c3238));
  const eye = new THREE.Mesh(new THREE.TorusGeometry(6, 1.6, 10, 24), mat(COL.steel, { metalness: .6, roughness: .3 }));
  eye.rotation.y = Math.PI / 2; eye.position.z = 822; noseG.add(eye);

  /* callouts */
  const C = [
    { k: 'tvc', z: 60, t: 'TVC MOUNT', d: 'Two-axis K-9 V8 gimbal, MG90D servos, printed pushrods, ±6°.', href: '#s-tvc' },
    { k: 'avionics', z: 262, t: 'AVIONICS', d: 'EasyTVC STM32F405 + BMI088 on an upright sled; XIAO ESP32-C3 radio.', href: '#s-avionics' },
    { k: 'battery', z: 373, t: 'BATTERY BAY', d: '2S 450 mAh LiPo on XT30; upper section lifts off to plug in.', href: '#s-avionics' },
    { k: 'coupler', z: 505, t: 'PYRO BULKHEAD', d: 'BPS.space-style charge wells in the service coupler.', href: '#s-recovery' },
    { k: 'chute', z: 690, t: 'PARACHUTE', d: '30″ nylon in Nomex behind a printed piston; 6.3 m/s descent.', href: '#s-recovery' },
    { k: 'nose', z: 930, t: 'NOSE CONE', d: '115 mm ellipse, 1.6 mm wall, forged eye-bolt plug.', href: '#s-airframe' },
  ];
  C.forEach((c, i) => {
    const el = document.createElement('a'); el.className = 'callout'; el.href = c.href;
    el.innerHTML = `<h5>${c.t}</h5><p>${c.d}</p>`; calloutsEl.appendChild(el); c.el = el; c.side = i % 2 ? 1 : -1;
    el.addEventListener('mouseenter', () => setActive(c.k)); el.addEventListener('mouseleave', () => setActive(null));
  });
  const ns = 'http://www.w3.org/2000/svg';
  C.forEach(c => { c.line = document.createElementNS(ns, 'line'); c.dot = document.createElementNS(ns, 'circle'); c.dot.setAttribute('r', 4.5);
    linesEl.append(c.line, c.dot); });

  let active = null;
  function setActive(k) {
    active = k;
    Object.entries(groups).forEach(([gk, gg]) => gg.traverse(o => { if (o.isMesh && o.material.emissive) { o.material.emissive.setHex(gk === k ? 0xff5a1f : 0x000000); o.material.emissiveIntensity = gk === k ? .55 : 0; } }));
    C.forEach(c => c.el.classList.toggle('active', c.k === k));
  }
  // hover parts in 3D
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  canvas.addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(Object.values(groups).filter(g => g !== groups.lower && g !== groups.upper || state.x > .5), true)[0];
    let k = null; if (hit) { let o = hit.object; while (o && !Object.values(groups).includes(o)) o = o.parent; if (o) k = Object.keys(groups).find(n => groups[n] === o); }
    if (k === 'lower' || k === 'upper' || k === 'baffle' || k === 'piston') k = k === 'piston' ? 'chute' : (k === 'baffle' ? 'tvc' : null);
    if (k !== active) setActive(k);
  });

  const state = { explode: 0, xray: false, x: 0, spin: false, intro: 0, introOn: true, launch: -1 };
  camera.position.set(0, 140, 1550); controls.target.set(0, 0, 0); controls.update();
  const home = camera.position.clone();
  const tmp = new THREE.Vector3();
  const order = ['tvc', 'baffle', 'lower', 'avionics', 'battery', 'coupler', 'upper', 'piston', 'chute', 'nose'];

  /* launch pad + 1010 rail (only during a launch) */
  const pad = new THREE.Group(); pad.visible = false; scene.add(pad);
  { const plate = new THREE.Mesh(new THREE.CylinderGeometry(340, 380, 30, 64), mat(0x2b2f3a, { metalness: .6, roughness: .45 })); plate.position.y = -521; pad.add(plate);
    const blast = new THREE.Mesh(new THREE.CylinderGeometry(120, 120, 4, 48), mat(0x111111, { roughness: .9 })); blast.position.y = -505.5; pad.add(blast);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(25.4, 1700, 25.4), mat(0xc4c8cc, { metalness: .8, roughness: .3 })); rail.position.set(42, 300, -42); pad.add(rail);
    for (let i = 0; i < 3; i++) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 900, 12), mat(0x5b6070, { metalness: .6 })); const a = i * 2.094;
      leg.position.set(Math.cos(a) * 420, -900, Math.sin(a) * 420); leg.lookAt(0, -520, 0); leg.rotateX(Math.PI / 2); pad.add(leg); } }

  /* exhaust (additive, blooms) + smoke (lingers as a trail) — world space */
  const tex = glowTex();
  function pSystem(N, size, blending, opacity) {
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), P = [];
    for (let i = 0; i < N; i++) P.push({ a: false });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size, map: tex, vertexColors: true, transparent: true, opacity, depthWrite: false, blending }));
    pts.frustumCulled = false; scene.add(pts);
    return { P, g, pos, col, pts };
  }
  const fire = pSystem(2600, 46, THREE.AdditiveBlending, 1), smoke = pSystem(1800, 150, THREE.NormalBlending, .5);
  const nozzleLight = new THREE.PointLight(0xff8a3a, 0, 4000, 1.4); scene.add(nozzleLight);
  function emit(sys, n, o, dir, spd, spread, life, kind) {
    for (const p of sys.P) { if (n <= 0) break; if (p.a) continue; n--;
      const r = () => (Math.random() - .5) * 2;
      p.a = true; p.k = kind; p.t = 0; p.life = life * (.6 + Math.random() * .8);
      p.x = o.x + r() * 6; p.y = o.y + r() * 6; p.z = o.z + r() * 6;
      const s2 = spd * (.7 + Math.random() * .6);
      p.vx = dir.x * s2 + r() * spread; p.vy = dir.y * s2 + r() * spread; p.vz = dir.z * s2 + r() * spread; }
  }
  function stepSys(sys, dt, fn) {
    let n = 0;
    for (const p of sys.P) { if (!p.a) continue; p.t += dt; if (p.t > p.life) { p.a = false; continue; }
      fn(p, dt); sys.pos.set([p.x, p.y, p.z], n * 3); const k = p.t / p.life;
      if (sys === fire) { const c = k < .12 ? [1, .97, .85] : k < .35 ? [1, .72, .25] : [1 - k * .6, .32 * (1 - k), .05]; const f = (1 - k) * 1.25; sys.col.set([c[0] * f, c[1] * f, c[2] * f], n * 3); }
      else { const gcol = .35 + .3 * k, f = Math.min(1, (1 - k) * 1.6) * Math.min(1, p.t * 4); sys.col.set([gcol * f + .02, gcol * f + .02, gcol * f + .03], n * 3); }
      n++; }
    sys.g.setDrawRange(0, n); sys.g.attributes.position.needsUpdate = sys.g.attributes.color.needsUpdate = true;
  }
  const traj = runTrajectory();
  const sampleTraj = t => { const P = traj.pts; let i = Math.min(P.length - 1, Math.max(0, Math.round(t / (P[1].t - P[0].t)))); return P[i]; };

  /* launch timeline (s): 0–1.1 swing upright onto the pad · 1.1–2.6 countdown · 2.6 ignition · ascent · 8.6 reset */
  const T_IGN = 2.6, T_END = 8.6;
  window.__hero = { state, camera, controls, tilt };
  let lastNow = performance.now(), shake = 0, mouseX = 0, mouseY = 0;
  addEventListener('pointermove', e => { mouseX = e.clientX / innerWidth - .5; mouseY = e.clientY / innerHeight - .5; }, { passive: true });
  const nozW = new THREE.Vector3(), axisW = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

  v.onFrame(now => {
    const dt = Math.min(.05, (now - lastNow) / 1000); lastNow = now;
    space.rotation.y += dt * .004;
    // intro: parts fly in and assemble
    if (state.introOn) { state.intro = Math.min(1, state.intro + dt / 2.6); if (state.intro >= 1) state.introOn = false; }
    const e = state.explode;
    order.forEach((k, i) => {
      const g = groups[k]; const loc = state.introOn ? Math.max(0, Math.min(1, state.intro * 1.75 - i * .075)) : 1;
      const ez = 1 - Math.pow(1 - loc, 3), sign = i < 3 ? -1 : 1;
      g.position.z = g.userData.off * e + (1 - ez) * sign * (1400 + i * 220);
      g.rotation.z = (1 - ez) * (i % 2 ? 2.4 : -2.4);
      g.position.x = (1 - ez) * (i % 2 ? 260 : -260);
    });
    const xr = state.xray ? 1 : Math.min(1, e * 1.6); state.x = xr;
    tubeMats.forEach(m => { m.transparent = xr > 0.01; m.opacity = 1 - 0.85 * xr; m.depthWrite = xr < 0.5; });

    // launch sequence
    let calloutsOn = state.launch < 0 && !state.introOn;
    if (state.launch >= 0) {
      const t = state.launch += dt; controls.enabled = false;
      const upr = Math.min(1, t / 1.1), ue = upr * upr * (3 - 2 * upr);
      tilt.rotation.z = -1.22 * (1 - ue); tilt.rotation.y *= .9; tilt.rotation.x = 0;
      pad.visible = true;
      const ts = t - T_IGN; let alt = 0, vel = 0, thr = 0, st = t < 1.1 ? 'PAD' : 'ARMED';
      if (ts >= 0) {
        const s2 = sampleTraj(ts); alt = s2.h; vel = s2.v; thr = s2.F; st = ts < 0.29 ? 'IGNITION' : ts < 3.45 ? 'BOOST' : 'COAST';
      }
      // TVC: gimbal works against gusts (visual wiggle that dies away), rocket stays almost vertical
      const gim = ts > 0 ? Math.sin(ts * 8.3) * 2.6 * Math.exp(-ts * .35) + Math.sin(ts * 3.1) * 1.1 : 0;
      const gim2 = ts > 0 ? Math.cos(ts * 6.7) * 2.0 * Math.exp(-ts * .4) : 0;
      tvc.setPose(gim, gim2);
      tilt.rotation.z += ts > 0 ? -gim * .0035 : 0; tilt.rotation.x = ts > 0 ? gim2 * .003 : 0;
      tilt.position.y = alt * 1000;
      // exhaust
      root.updateMatrixWorld(true);
      nozW.set(0, 0, -505); root.localToWorld(nozW);
      axisW.set(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion())).normalize();
      const plume = axisW.clone().negate().applyAxisAngle(new THREE.Vector3(0, 0, 1), gim * Math.PI / 180 * 1.6).applyAxisAngle(new THREE.Vector3(1, 0, 0), gim2 * Math.PI / 180 * 1.6);
      if (ts > -0.15 && thr > 0.5 || (ts > -0.15 && ts < 0.3)) {
        const k = ts < 0.3 ? Math.max(.25, (ts + .15) / .45) : Math.min(1.2, thr / 15);
        emit(fire, Math.round(4200 * k * dt), nozW, plume, 2600 * k + 400, 160, .32, 'f');
        emit(smoke, Math.round((alt < 3 ? 1300 : 480) * k * dt), nozW, plume, 900 * k, 380, alt < 3 ? 3.2 : 2.4, 's');
        nozzleLight.position.copy(nozW).addScaledVector(plume, 160); nozzleLight.intensity = (2.2e6 + Math.random() * 1.2e6) * k;
        shake = Math.max(shake, (ts < 1.2 ? 16 : 7) * Math.min(1, k));
      } else nozzleLight.intensity *= .85;
      if (ts > -0.1 && ts < 0.6 && alt < .5) emit(smoke, Math.round(1500 * dt), new THREE.Vector3(nozW.x, -505, nozW.z), new THREE.Vector3(0, .05, 0), 0, 2400, 2.6, 's');  // ground billow
      // camera: swing to a low side shot, then chase the rocket
      const tgt = new THREE.Vector3(0, Math.max(0, alt * 1000 - 200) + 120, 0);
      const camWant = new THREE.Vector3(1250 + Math.min(alt, 30) * 40, -260 + Math.max(0, alt * 1000 - 600), 2300 + Math.min(alt, 40) * 90);
      const follow = ts < 4.6 ? 1 : Math.max(0, 1 - (ts - 4.6) * .7);
      if (follow < 1) { tgt.y = state.frozenY ?? tgt.y; camWant.y = state.frozenCY ?? camWant.y; } else { state.frozenY = tgt.y; state.frozenCY = camWant.y; }
      const lk = ts < 0.25 ? 1 - Math.exp(-dt * 3.2) : 1;   // smooth swing, then locked chase
      controls.target.lerp(tgt, lk); camera.position.lerp(camWant, lk);
      shake *= .9; camera.position.x += (Math.random() - .5) * shake; camera.position.y += (Math.random() - .5) * shake;
      onLaunch && onLaunch({ t, ts, alt, vel, thr, st, gim: Math.hypot(gim, gim2), count: t >= 1.1 && t < T_IGN ? Math.ceil(T_IGN - t) : 0 });
      if (t >= T_END) { // reset and re-assemble
        state.launch = -1; tilt.position.set(0, 0, 0); tilt.rotation.set(0, 0, -1.22); pad.visible = false; tvc.setPose(0, 0);
        state.intro = 0; state.introOn = true; state.frozenY = state.frozenCY = undefined;
        camera.position.copy(home); controls.target.set(0, 0, 0); controls.enabled = true; onLaunch && onLaunch(null);
      }
    } else {
      // idle: gentle parallax float
      if (!state.spin) { tilt.rotation.x += ((mouseY * .18) - tilt.rotation.x) * .04; tilt.rotation.y += ((mouseX * .35) - tilt.rotation.y) * .04; }
      else tilt.rotation.y += 0.004;
      tilt.position.y = Math.sin(now / 1400) * 14;
    }
    stepSys(fire, dt, (p, d) => { p.x += p.vx * d; p.y += p.vy * d; p.z += p.vz * d; p.vx *= .985; p.vy *= .985; p.vz *= .985; });
    stepSys(smoke, dt, (p, d) => { p.x += p.vx * d; p.y += p.vy * d + 60 * d; p.z += p.vz * d; p.vx *= .955; p.vy *= .955; p.vz *= .955; });

    // callouts
    calloutsEl.style.opacity = linesEl.style.opacity = calloutsOn ? 1 : 0;
    const W = canvas.clientWidth, H = canvas.clientHeight;
    linesEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const proj = (z, grp) => { tmp.set(0, 0, z + grp.position.z - 500); root.localToWorld(tmp); tmp.project(camera); return [(tmp.x + 1) / 2 * W, (1 - tmp.y) / 2 * H]; };
    if (calloutsOn) C.forEach(c => {
      const g = groups[c.k]; const a = proj(c.z, g), b = proj(c.z + 60, g);
      let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1; let nx = -dy / L, ny = dx / L; if (ny > 0) { nx = -nx; ny = -ny; }
      let lx = a[0] + nx * 170 * c.side, ly = a[1] + ny * 170 * c.side;
      lx = Math.max(110, Math.min(W - 110, lx)); ly = Math.max(30, Math.min(H - 50, ly));
      const left = lx < a[0];
      c.el.className = 'callout' + (left ? ' l' : '') + (c.k === active ? ' active' : '');
      c.el.style.left = (left ? lx - 210 : lx) + 'px'; c.el.style.top = (ly - 12) + 'px';
      const col = c.k === active ? '#ff5a1f' : 'rgba(170,180,220,.45)';
      c.line.setAttribute('x1', a[0]); c.line.setAttribute('y1', a[1]); c.line.setAttribute('x2', lx + (left ? 6 : -6)); c.line.setAttribute('y2', ly);
      c.line.setAttribute('stroke', col); c.line.setAttribute('stroke-width', c.k === active ? 1.6 : 1);
      c.dot.setAttribute('cx', a[0]); c.dot.setAttribute('cy', a[1]); c.dot.setAttribute('fill', c.k === active ? '#ff5a1f' : '#0b0f1f'); c.dot.setAttribute('stroke', c.k === active ? '#ff5a1f' : '#9aa6d8'); c.dot.setAttribute('stroke-width', 1.5);
    });
  });
  onReady && onReady();
  return {
    setExplode: e => state.explode = e,
    toggleXray: () => (state.xray = !state.xray),
    toggleSpin: () => (state.spin = !state.spin),
    reset: () => { if (state.launch >= 0) return; camera.position.copy(home); controls.target.set(0, 0, 0); tilt.rotation.set(0, 0, -1.22); state.intro = 0; state.introOn = true; },
    launch: () => { if (state.launch >= 0) return false; state.explode = 0; state.xray = false; state.launch = 0; return true; },
    get launching() { return state.launch >= 0; },
  };
}

/* ================================================================
   TVC viewer
   ================================================================ */
export async function initTVC(canvas) {
  const v = makeView(canvas, { fov: 28 });
  const root = cadRoot(); v.scene.add(root);
  const cad = new THREE.Group(); cad.position.z = -58; root.add(cad);
  const [tvc, tubeGeo] = await Promise.all([buildTVC(), loadSTL('tube')]);
  cad.add(tvc.grp);
  const t = new THREE.Mesh(tubeGeo, mat(COL.kraft, { transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide }));
  const clip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 150); t.material.clippingPlanes = [clip];
  v.renderer.localClippingEnabled = true;
  cad.add(t);
  v.camera.position.set(190, 120, 230); v.controls.target.set(0, 0, 0);
  return { setPose: tvc.setPose, parts: tvc.parts, onFrame: v.onFrame, tube: t, setSteer: on => { v.controls.enabled = !on; } };
}

/* ================================================================
   Avionics sled viewer
   ================================================================ */
export async function initAvionics(canvas, { onHover } = {}) {
  const v = makeView(canvas, { fov: 28 });
  const root = cadRoot(); v.scene.add(root);
  const cad = new THREE.Group(); cad.position.z = -256; root.add(cad);
  const [sled, cap, cs] = await Promise.all(['sled57', 'cap', 'capscrew'].map(loadSTL));
  const sledM = stlMesh(sled, COL.petg), capM = stlMesh(cap, COL.rod), csM = stlMesh(cs, COL.steel);
  const board = buildEasyTVC();
  cad.add(sledM, capM, csM, board.group);
  const VIEWS = {
    sled: { cam: [170, 90, 180], tgt: [0, 0, 0], sled: true, xiao: true },
    front: { cam: [0, 185, 0.01], tgt: [0, 0, 0], sled: false, xiao: false, up: 'z' },
    back: { cam: [0, -185, 0.01], tgt: [0, 0, 0], sled: false, xiao: false, up: 'z' },
    xiao: { cam: [60, -70, 75], tgt: [0, -12, 40], sled: false, xiao: true },
  };
  // camera up must follow CAD z (world -z after the root rotation is world y)
  function setView(name) {
    const V = VIEWS[name]; sledM.visible = capM.visible = csM.visible = V.sled; board.xiao.visible = V.xiao;
    const P = new THREE.Vector3(...V.cam), Tg = new THREE.Vector3(...V.tgt);
    // VIEWS are in CAD coordinates around the board centre; convert to world
    const toW = p => new THREE.Vector3(p.x, p.z, -p.y);
    v.camera.position.copy(toW(P)); v.controls.target.copy(toW(Tg)); v.controls.autoRotate = name === 'sled';
    v.controls.update();
  }
  setView('sled');
  canvas.addEventListener('pointerdown', () => v.controls.autoRotate = false);
  // hover → part name
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  canvas.addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(mouse, v.camera);
    const hits = ray.intersectObjects(board.picks.filter(p => p.parent.visible), false);
    onHover && onHover(hits.length ? hits.sort((x, y) => (x.object.userData.name === 'Solder side') - (y.object.userData.name === 'Solder side') || x.distance - y.distance)[0].object.userData : null, e);
  });
  canvas.addEventListener('pointerleave', () => onHover && onHover(null));
  return { setView };
}

/* ================================================================
   Recovery bay — animated ejection sequence (cutaway, CAD mm, z up)
   ================================================================ */
function halfLathe(pts, color, opts = {}, seg = 48) {
  const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg, 0, Math.PI);
  g.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, mat(color, { side: THREE.DoubleSide, ...opts }));
  return addEdges(m, 0.16, 40);
}
function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
const ease = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);
const easeIn = t => t < 0 ? 0 : t > 1 ? 1 : t * t;
const seg01 = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
const lerp = (a, b, t) => a + (b - a) * t;

export const REC_STEPS = [
  { t: 0.0, k: 'COAST', title: 'Coast to apogee', d: 'Motor burnt out. The flight FSM watches the barometer for vertical speed ≤ 0 (or the 5.8 s failsafe timer).' },
  { t: 1.2, k: 'APOGEE', title: 'P1 fires', d: 'At apogee the board drives pyro P1 for 1 s. The e-match in well A lights the FFFF black powder.' },
  { t: 1.35, k: 'PRESSURE', title: 'Chamber pressurises', d: 'Hot gas fills the sealed ≈400 cm³ chamber between the BPS bulkhead and the piston. 8–12 psi × 43.5 cm² ≈ 240–360 N on the piston.' },
  { t: 1.75, k: 'PUSH', title: 'Piston drives the stack', d: 'The printed piston shoves the chute and nose up the tube. The gas never touches the chute — no wadding needed.' },
  { t: 2.3, k: 'SEPARATE', title: 'Nose separates', d: 'After 50 mm the nose shoulder clears the tube: nose leaves at ≈9–11 m/s, piston at ≈15–19 m/s, still tethered 40 cm up the Kevlar.' },
  { t: 3.3, k: 'DEPLOY', title: 'Chute deploys', d: 'The pack leaves the tube, the Nomex blanket unrolls off it and stays tied on the cord, and the 30″ nylon canopy pulls out, line-stretches and inflates. The Kevlar cord takes the snatch load from the U-bolt.' },
  { t: 4.7, k: 'BACKUP', title: 'Backup P3 fires', d: 'Well B (≈25 % larger) fires on P3 about 1.5 s after P1 regardless — here into an already-empty tube, harmless.' },
  { t: 5.3, k: 'DESCENT', title: 'Descent', d: 'Rocket, nose and piston come down together on the cord at ≈6.3 m/s.' },
];
export const REC_END = 7.5;

export async function initRecovery(canvas, { onStep } = {}) {
  const v = makeView(canvas, { fov: 30, far: 40000 });
  const { scene, camera, controls, renderer } = v;
  const root = cadRoot(); scene.add(root);
  const cad = new THREE.Group(); root.add(cad);

  /* static airframe (cut in half so the inside shows) */
  const body = new THREE.Group(); cad.add(body);
  body.add(halfLathe([[37.21, 330], [38.1, 330], [38.1, 880], [37.21, 880]], COL.kraft, { transparent: true, opacity: .92 }));
  body.add(halfLathe([[36.15, 417.2], [37.15, 417.2], [37.15, 519.2], [36.15, 519.2]], 0xa88560));
  // BPS bulkhead: cup with floor + two charge wells
  body.add(halfLathe([[0.01, 494.2], [36.0, 494.2], [36.0, 519.2], [29.3, 519.2], [29.3, 504.2], [0.01, 504.2]], 0x4a5560));
  const wells = [-18, 18].map((y, i) => {
    const g = new THREE.Group(); g.position.set(0, y, 0); body.add(g);
    const w = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 13, 24, 1, true), mat(0x6c7780, { side: THREE.DoubleSide })); w.rotation.x = Math.PI / 2; w.position.z = 510.7; g.add(w);
    const bp = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, i ? 9 : 7.2, 20), mat(0x2b2b2b, { roughness: 1 })); bp.rotation.x = Math.PI / 2; bp.position.z = 504.2 + (i ? 4.5 : 3.6); g.add(bp);
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 8), mat(0x9b2a1d, { emissive: 0xff7a1a, emissiveIntensity: 0 })); head.position.z = 506; g.add(head);
    const wire = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 506), new THREE.Vector3(0, 0, 494), new THREE.Vector3(i ? 6 : -6, 0, 470), new THREE.Vector3(i ? 14 : -14, i ? 6 : -6, 430)]), 30, .7, 6), mat(i ? 0x2c62d1 : 0xd8261c));
    g.add(wire);
    return { g, bp, head };
  });
  const ubolt = new THREE.Mesh(new THREE.TorusGeometry(15.25, 2.2, 10, 30, Math.PI), mat(COL.steel, { metalness: .5, roughness: .3 })); ubolt.rotation.x = Math.PI / 2; ubolt.position.z = 519.2; body.add(ubolt);
  // avionics hint below
  body.add(halfLathe([[33.5, 332], [37, 332], [37, 336], [33.5, 336]], COL.petg));
  body.add(halfLathe([[33.5, 410], [37, 410], [37, 414], [33.5, 414]], COL.petg));
  const batt = new THREE.Mesh(new THREE.BoxGeometry(16.5, 13.5, 62), mat(COL.battery)); batt.position.set(0, -6, 373); body.add(batt);

  /* moving stack */
  const piston = new THREE.Group(); cad.add(piston);
  piston.add(lathe([[35.6, 0], [37.0, 0], [37.0, 102], [0.01, 102], [0.01, 98], [35.6, 98]], COL.petg));
  const bundle = new THREE.Group(); cad.add(bundle);
  const chuteCyl = lathe([[0.01, 0], [30, 0], [32, 13], [32, 103], [30, 116], [0.01, 116]], COL.chute); bundle.add(chuteCyl);
  // Nomex blanket: a real 207 × 106 mm sheet wrapped round the pack; it unrolls on deployment
  const NW = 207, NH = 106, nomexGeo = new THREE.PlaneGeometry(NW, NH, 48, 6), nomexBase = nomexGeo.attributes.position.array.slice();
  const nomexG = new THREE.Group(); cad.add(nomexG);
  const nomex = new THREE.Mesh(nomexGeo, mat(COL.nomex, { side: THREE.DoubleSide, roughness: .85 })); nomexG.add(nomex);
  let lastWrap = -1;
  function wrapNomex(c, flutter = 0) {           // c = 1: wrapped round the pack (r 33); c = 0: flat sheet
    if (Math.abs(c - lastWrap) < 1e-4 && !flutter) return; lastWrap = c;
    const p = nomexGeo.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) {
      const x = nomexBase[i], y = nomexBase[i + 1], wv = flutter * Math.sin(x * .05 + y * .03 + flutter * 40) * 6;
      if (c < 1e-3) { p[i] = x; p[i + 1] = -33 + wv; p[i + 2] = y; }
      else { const R = 33.2 / c, th = x / R; p[i] = Math.sin(th) * R; p[i + 1] = -33.2 + R * (1 - Math.cos(th)) + wv; p[i + 2] = y; }
    }
    nomexGeo.attributes.position.needsUpdate = true; nomexGeo.computeVertexNormals();
  }
  wrapNomex(1);
  const nose = new THREE.Group(); cad.add(nose);
  const np = [[0.01, 0], [37.1, 0], [37.1, 50], [38.1, 50]];
  for (let i = 1; i <= 30; i++) { const h = 117.6 * i / 30; np.push([Math.max(0.01, 38.1 * Math.sqrt(Math.max(0, 1 - (h / 117.6) ** 2))), 50 + h]); }
  nose.add(lathe(np, 0x2c3238));
  const eye = new THREE.Mesh(new THREE.TorusGeometry(6, 1.6, 10, 24), mat(COL.steel, { metalness: .5, roughness: .3 })); eye.rotation.y = Math.PI / 2; eye.position.z = -8; nose.add(eye);

  /* canopy (30" = 762 mm) with gores + shroud lines */
  const canopy = new THREE.Group(); cad.add(canopy);
  const cg = new THREE.SphereGeometry(381, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2.2); cg.rotateX(Math.PI / 2);
  const cols = []; const pos = cg.attributes.position;
  for (let i = 0; i < pos.count; i++) { const ang = Math.atan2(pos.getY(i), pos.getX(i)); const gore = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 12) % 2; const c = new THREE.Color(gore ? 0xe0663a : 0xf3efe6); cols.push(c.r, c.g, c.b); }
  cg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  canopy.add(new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .7 })));
  const lineGeo = new THREE.BufferGeometry(); const LN = 12; lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(LN * 6), 3));
  const shrouds = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x8a8f94 })); cad.add(shrouds);
  /* Kevlar cord (dynamic polyline) */
  const cordGeo = new THREE.BufferGeometry(); cordGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(64 * 3), 3));
  const cord = new THREE.Line(cordGeo, new THREE.LineBasicMaterial({ color: 0xe3b23c, linewidth: 2 })); cad.add(cord);

  /* fire + smoke particles */
  const N = 700, ppos = new Float32Array(N * 3), pcol = new Float32Array(N * 3), P = [];
  for (let i = 0; i < N; i++) P.push({ alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, smoke: false });
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(ppos, 3)); pg.setAttribute('color', new THREE.BufferAttribute(pcol, 3));
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 15, map: glowTex(), vertexColors: true, transparent: true, depthWrite: false, depthTest: false }));
  cad.add(pts); pts.frustumCulled = false;
  const smokeG = new THREE.BufferGeometry(); const spos = new Float32Array(N * 3), scol = new Float32Array(N * 3);
  smokeG.setAttribute('position', new THREE.BufferAttribute(spos, 3)); smokeG.setAttribute('color', new THREE.BufferAttribute(scol, 3));
  const smokePts = new THREE.Points(smokeG, new THREE.PointsMaterial({ size: 34, map: glowTex(), vertexColors: true, transparent: true, opacity: .6, depthWrite: false }));
  cad.add(smokePts); smokePts.frustumCulled = false; cord.frustumCulled = false; shrouds.frustumCulled = false;
  const flash = new THREE.PointLight(0xff9a3c, 0, 600, 1.5); cad.add(flash);

  let rng = 1; const rnd = () => ((rng = (rng * 16807) % 2147483647) / 2147483647);
  function emit(n, x, y, z, spd, smoke = false) {
    for (const p of P) { if (n <= 0) break; if (p.alive) continue;
      Object.assign(p, { alive: true, x, y, z, vx: (rnd() - .5) * spd, vy: (rnd() - .5) * spd, vz: rnd() * spd * (smoke ? 1.2 : 1), life: 0, max: smoke ? 1.6 + rnd() : .35 + rnd() * .45, smoke }); n--; }
  }

  /* state for a given animation time t (deterministic layout) */
  const state = { t: 0, playing: true, speed: 1, psi: 10, lastT: -1 };
  const D2 = 200; // display compression for long free-flight distances
  function layout(t) {
    const vScale = state.psi / 10;
    // stack displacement inside the tube (mm)
    const push = 60 * easeIn(seg01(t, 1.75, 2.3));
    const out = seg01(t, 2.3, 3.3);
    const pist = push + 330 * vScale * ease(out) + 140 * ease(seg01(t, 3.3, 4.6));
    const noseUp = push + 420 * vScale * ease(out) + 160 * ease(seg01(t, 3.3, 4.6));
    const desc = seg01(t, 5.3, REC_END);
    const sway = Math.sin(t * 2.2) * 14 * desc;
    piston.position.z = 519.2 + pist; piston.position.x = 40 * ease(seg01(t, 3.0, 4.6)) + sway * .5;
    bundle.position.z = 625 + pist + 40 * ease(out); bundle.position.x = 70 * ease(seg01(t, 2.8, 3.6));
    // deployment: Nomex unrolls (3.3–3.7 s), canopy pulls out of the pack and line-stretches (3.6–4.05), then inflates (4.0–4.7)
    const uw = seg01(t, 3.3, 3.7), ls = seg01(t, 3.6, 4.05), inf = seg01(t, 4.0, 4.7);
    const deploy = ease(seg01(t, 3.6, 4.7));
    chuteCyl.visible = ls < .12; chuteCyl.scale.set(1, 1, 1 + ls * 2.5);
    nose.position.z = 830 + noseUp; nose.position.x = -60 * ease(seg01(t, 2.6, 4.6)) + sway;
    nose.rotation.y = -0.45 * ease(seg01(t, 2.4, 3.4)) * (1 - deploy) + Math.PI * .0 + (deploy ? -Math.PI * .9 * deploy : 0);
    // canopy comes out of the pack: streamer first, then it inflates above the nose
    const packC = new THREE.Vector3(bundle.position.x, 0, bundle.position.z + 58);
    const canFinal = new THREE.Vector3(30 + sway * 1.5, 0, nose.position.z + 620);
    canopy.visible = ls > 0;
    canopy.position.copy(packC).lerp(canFinal, ease(ls));
    let sx = ls < 1 ? lerp(.084, .16, ls) : lerp(.16, 1, ease(inf)), sz = ls < 1 ? lerp(.3, .85, ls) : lerp(.85, 1, ease(inf));
    sx *= 1 + .05 * Math.sin(t * 7) * inf * (1 - desc * .7);
    canopy.scale.set(sx, sx, sz);
    // Nomex: unroll off the pack, then hang on the cord and flutter
    wrapNomex(1 - ease(uw), uw >= 1 ? t * .02 : 0);
    const hang = ease(seg01(t, 3.7, 4.4));
    canopy.rotation.y = Math.sin(t * 2.2) * .05 * desc;
    // whole system descends at the end
    const drop = -250 * desc;
    [piston, nose, canopy, bundle].forEach(o => o.position.z += drop);
    cad.position.z = 0;
    body.position.z = drop; body.position.x = 0;
    // shroud lines: canopy rim → confluence just above the nose
    const conf = packC.clone().setZ(packC.z + drop).lerp(new THREE.Vector3(nose.position.x, 0, nose.position.z + 210), ease(ls));
    const arr = lineGeo.attributes.position.array;
    for (let i = 0; i < LN; i++) { const a = i / LN * Math.PI * 2, r = 381 * Math.sin(Math.PI / 2.2) * canopy.scale.x;
      arr.set([canopy.position.x + Math.cos(a) * r, Math.sin(a) * r, canopy.position.z + 381 * Math.cos(Math.PI / 2.2) * canopy.scale.z, conf.x, conf.y, conf.z], i * 6); }
    lineGeo.attributes.position.needsUpdate = true; shrouds.visible = ls > .05;
    // Kevlar: U-bolt → tether knot on the piston → nose eye → confluence
    const ca = cordGeo.attributes.position.array; const ub = new THREE.Vector3(0, 0, 519.2 + drop);
    const pk = new THREE.Vector3(piston.position.x, 0, piston.position.z + 100), ne = new THREE.Vector3(nose.position.x, 0, nose.position.z - 8);
    const sep = t > 2.3;
    const path = sep ? new THREE.CatmullRomCurve3([ub, new THREE.Vector3((ub.x + pk.x) / 2 + 20, -10, (ub.z + pk.z) / 2), pk, new THREE.Vector3((pk.x + ne.x) / 2 - 25, 8, (pk.z + ne.z) / 2), ne, ...(ls > .05 ? [conf] : [])])
      : new THREE.CatmullRomCurve3([ub, new THREE.Vector3(30, -20, 560), new THREE.Vector3(34, -20, 700), new THREE.Vector3(34, -10, 790), new THREE.Vector3(10, 0, 815)]);
    path.getPoints(63).forEach((p, i) => ca.set([p.x, p.y, p.z], i * 3)); cordGeo.attributes.position.needsUpdate = true;
    const onCord = pk.clone().lerp(ne, .45).add(new THREE.Vector3(0, 0, -50));
    const packNow = new THREE.Vector3(bundle.position.x, 0, bundle.position.z + 58);
    nomexG.position.copy(packNow).lerp(onCord, hang);
    nomexG.position.x += 45 * ease(uw) * (1 - hang);
    nomexG.rotation.set(0, (-.5 + Math.sin(t * 3.1) * .15) * hang, (.6 + Math.sin(t * 2.3) * .25) * hang);
    // e-match glow
    wells[0].head.material.emissiveIntensity = t > 1.2 && t < 1.5 ? 3 * (1 - seg01(t, 1.2, 1.5)) : 0;
    wells[1].head.material.emissiveIntensity = t > 4.7 && t < 5.0 ? 3 * (1 - seg01(t, 4.7, 5.0)) : 0;
    wells[0].bp.visible = t < 1.3; wells[1].bp.visible = t < 4.8;
    flash.position.set(0, -18, 530 + drop);
    flash.intensity = t > 1.25 && t < 2.6 ? 9000 * (1 - seg01(t, 1.25, 2.6)) * state.psi / 10 : (t > 4.72 && t < 5.2 ? 5000 * (1 - seg01(t, 4.72, 5.2)) : 0);
    // chamber pressure for the HUD
    const V0 = 400, A = 43.5; const dz = pist / 10;
    const ramp = seg01(t, 1.25, 1.75);
    let psi = state.psi * ramp * (t < 2.3 ? V0 / (V0 + A * dz) * 1 : 0);
    if (t >= 2.3) psi = state.psi * V0 / (V0 + A * dz) * Math.max(0, 1 - seg01(t, 2.3, 2.7));
    return { psi, force: psi * 6894.76 * A * 1e-4, pist, deploy, drop };
  }

  /* camera keyframes (target z, distance) */
  function camFor(t) {
    const k = ease(seg01(t, 2.0, 4.8)), back = ease(seg01(t, 5.3, REC_END));
    return { tz: lerp(560, 1520, k) - 150 * back, d: lerp(1000, 4400, k) };
  }
  let userCam = false; controls.addEventListener('start', () => userCam = true);

  let last = performance.now(), hud = null, stepIdx = -1;
  v.onFrame(now => {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (state.playing) { state.t += dt * state.speed; if (state.t > REC_END) { state.t = REC_END; state.playing = false; } }
    const t = state.t;
    const L = layout(t);
    // particles (stepped forward with real dt, emitted by phase)
    if (state.playing) {
      if (t > 1.22 && t < 1.9) emit(30, 0, -18 + (rnd() - .5) * 6, 512 + L.drop, 220);
      if (t > 4.72 && t < 4.95) emit(14, 0, 18, 512 + L.drop, 200);
      if (t > 2.25 && t < 3.6) emit(10, (rnd() - .5) * 40, (rnd() - .5) * 40, 870 + L.drop, 160, true);
      const top = piston.position.z;
      P.forEach(p => {
        if (!p.alive) return;
        p.life += dt * state.speed; if (p.life > p.max) { p.alive = false; return; }
        p.x += p.vx * dt * state.speed; p.y += p.vy * dt * state.speed; p.z += p.vz * dt * state.speed;
        if (!p.smoke) { // confined in the chamber until the piston leaves the tube
          const rMax = p.z < 519.2 + L.drop ? 28.8 : 35.5;                      // BPS cup bore, then the tube
          const r = Math.hypot(p.x, p.y); if (r > rMax) { p.x *= rMax / r; p.y *= rMax / r; p.vx *= -.6; p.vy *= -.6; }
          const ceil = t < 3.0 ? top - 2 : 2000; if (p.z > ceil) { p.z = ceil; p.vz *= -.5; }
          if (p.z < 505.5 + L.drop) { p.z = 505.5 + L.drop; p.vz = Math.abs(p.vz); }
          if (t > 2.6 && p.z > 860 + L.drop) { p.smoke = true; p.max = p.life + 1.2; }
        } else { p.vx *= .985; p.vy *= .985; p.vz = p.vz * .985 + 8 * dt; }
      });
    }
    let nf = 0, ns = 0;
    P.forEach(p => {
      if (!p.alive) return; const k = p.life / p.max;
      if (p.smoke) { spos.set([p.x, p.y, p.z], ns * 3); const gcol = .45 + .35 * k; scol.set([gcol, gcol, gcol * 1.02], ns * 3); ns++; }
      else { ppos.set([p.x, p.y, p.z], nf * 3); pcol.set([1, lerp(.85, .25, k), lerp(.25, .02, k)], nf * 3); nf++; }
    });
    pg.setDrawRange(0, nf); pg.attributes.position.needsUpdate = pg.attributes.color.needsUpdate = true;
    smokeG.setDrawRange(0, ns); smokeG.attributes.position.needsUpdate = smokeG.attributes.color.needsUpdate = true;
    // camera follow unless the user grabbed it
    if (!userCam) {
      const c = camFor(t); const tgt = new THREE.Vector3(0, 0, c.tz); root.localToWorld(tgt);
      controls.target.lerp(tgt, .12);
      const dir = new THREE.Vector3(-0.78, 0.30, 0.55).normalize(); // looking into the cut face (−x side)
      const want = tgt.clone().add(new THREE.Vector3(dir.x, dir.z, -dir.y).multiplyScalar(c.d));
      const right = new THREE.Vector3().crossVectors(tgt.clone().sub(want).normalize(), camera.up).normalize().multiplyScalar(-c.d * 0.07);
      tgt.add(right); want.add(right);
      camera.position.lerp(want, .12);
    }
    // step + HUD callback
    let si = 0; REC_STEPS.forEach((s, i) => { if (t >= s.t) si = i; });
    onStep && onStep({ t, step: si, changed: si !== stepIdx, ...L, playing: state.playing });
    stepIdx = si;
  });
  // initial camera
  const c0 = camFor(0); const t0 = new THREE.Vector3(0, 0, c0.tz); root.localToWorld(t0); controls.target.copy(t0);
  camera.position.copy(t0.clone().add(new THREE.Vector3(-0.78, 0.55, -0.30).normalize().multiplyScalar(c0.d)));

  return {
    play() { if (state.t >= REC_END) { state.t = 0; P.forEach(p => p.alive = false); } state.playing = true; userCam = false; },
    pause() { state.playing = false; },
    toggle() { state.playing ? this.pause() : this.play(); return state.playing; },
    seek(t) { state.t = t; P.forEach(p => p.alive = false); },
    jump(i) { this.seek(REC_STEPS[i].t + .001); state.playing = true; userCam = false; },
    setSpeed(s) { state.speed = s; },
    setPsi(p) { state.psi = p; },
    resetCam() { userCam = false; },
    get t() { return state.t; }, get playing() { return state.playing; },
  };
}
