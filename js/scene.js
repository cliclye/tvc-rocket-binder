import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { buildEasyTVC, buildBattery } from './board.js?v=20';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { runTrajectory } from './sim.js?v=20';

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
function makeView(canvas, { fov = 30, near = 1, far = 20000, bg = null, shadows = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  if (bg !== null) scene.background = new THREE.Color(bg);
  const camera = new THREE.PerspectiveCamera(fov, 1, near, far);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d4c8, 0.7));
  const d1 = new THREE.DirectionalLight(0xfff4e6, 1.3); d1.position.set(400, 800, 600); scene.add(d1);
  if (shadows) {
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    d1.position.set(2600, 4200, 3200); d1.castShadow = true; d1.shadow.mapSize.set(2048, 2048);
    Object.assign(d1.shadow.camera, { left: -2600, right: 2600, top: 2600, bottom: -2600, near: 500, far: 14000 }); d1.shadow.bias = -0.0004; d1.shadow.normalBias = 1.5;
  }
  const d2 = new THREE.DirectionalLight(0xffffff, 0.6); d2.position.set(-600, -200, -400); scene.add(d2);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = true;
  let visible = true, frameFns = [];
  new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(canvas);
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
  }
  function loop(t) {
    requestAnimationFrame(loop);
    if (!visible) return;
    resize();
    frameFns.forEach(f => f(t));
    controls.update();
    renderer.render(scene, camera);
  }
  requestAnimationFrame(loop);
  return { renderer, scene, camera, controls, sun: d1, onFrame: f => frameFns.push(f) };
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

/* ---------- motor flame cone (black-powder look); nozzle at z=0, tip at z=-1, scaled by (r, r, L) ---------- */
function flameCone(U, r, L, col0, col1, alphaK, seed, segs = 36) {
  const g = new THREE.CylinderGeometry(1, .02, 1, segs, 24, true); g.translate(0, -.5, 0); g.rotateX(Math.PI / 2);   // nozzle at z=0, tip at z=-1
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { ...U, c0: { value: new THREE.Color(col0) }, c1: { value: new THREE.Color(col1) }, ak: { value: alphaK }, seed: { value: seed } },
    vertexShader: `uniform float time, power, seed; varying float vL; varying vec3 vN, vV;
      float h(float x){ return fract(sin(x) * 43758.5453); }
      float n1(float x){ float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(h(i), h(i + 1.), f); }
      void main(){ vec3 p = position; float l = -p.z; vL = l;
        float a = atan(p.y, p.x);
        float prof = (.32 + .68 * sin(1.5708 * min(1., l * 3.2))) * pow(max(0., 1. - l), .55);   // teardrop: flares out of the nozzle, tapers to a tip
        p.xy = vec2(cos(a), sin(a)) * prof;
        float wob = (n1(l * 6. - time * 38. + seed) - .5) * .55 + (n1(a * 2. + l * 3. - time * 21. + seed * 3.) - .5) * .45;
        p.xy *= 1. + wob * l * 1.2;                                     // ragged edge, worse toward the tip
        p.z *= .8 + .4 * n1(time * 17. + seed * 7.);                   // length flicker
        p.x += (n1(l * 2. - time * 9. + seed) - .5) * l * .18;          // tip lick
        vec4 mv = modelViewMatrix * vec4(p, 1.); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 c0, c1; uniform float ak, power; varying float vL; varying vec3 vN, vV;
      void main(){ float f = abs(dot(normalize(vN), normalize(vV)));
        float edge = smoothstep(.0, .75, f);                            // soft silhouette, dense core
        float a = edge * pow(1. - vL, 1.3) * smoothstep(0., .06, vL + .02) * ak * clamp(power, 0., 1.);
        vec3 c = mix(c0, c1, smoothstep(0., .9, vL + (1. - f) * .35));
        if (a < .01) discard; gl_FragColor = vec4(c * (1. + .6 * (1. - vL)), a); }` });
  const mesh = new THREE.Mesh(g, m); mesh.scale.set(r, r, L); mesh.renderOrder = 3; mesh.frustumCulled = false; return mesh;
}

/* ---------- the V5.7 rocket from the CAD (shared by the hero and the scroll story) ---------- */
async function buildRocket(cad) {
  const groups = {}; const mk = (k, off) => { const gg = new THREE.Group(); gg.userData.off = off; groups[k] = gg; cad.add(gg); return gg; };
  const tvcG = mk('tvc', -150), baffleG = mk('baffle', -80), lowerG = mk('lower', 0), avG = mk('avionics', 40),
    batG = mk('battery', 120), coupG = mk('coupler', 210), upperG = mk('upper', 280), pistonG = mk('piston', 330),
    chuteG = mk('chute', 400), noseG = mk('nose', 520);
  const tubeMats = [];
  const [tubeGeo, sledGeo, capGeo, tvc] = await Promise.all([loadSTL('tube'), loadSTL('sled57'), loadSTL('cap'), buildTVC()]);
  const lower = stlMesh(tubeGeo, COL.kraft, { side: THREE.DoubleSide }); lowerG.add(lower); tubeMats.push(lower.material);
  tvcG.add(tvc.grp);
  baffleG.add(tube(37.0, 0.01, 124, 128, COL.black));
  avG.add(stlMesh(sledGeo, COL.petg)); avG.add(stlMesh(capGeo, COL.petgDark)); avG.add(buildEasyTVC().group);
  batG.add(tube(37.0, 33.5, 332, 336, COL.petg)); batG.add(tube(37.0, 33.5, 410, 414, COL.petg)); batG.add(box(8, 4, 82, 0, -31, 373, COL.petg)); batG.add(buildBattery());
  [212, 416].forEach(z => {
    const b = lathe([[0.01, 0], [5.5, 0], [5.5, 2], [3.5, 2], [3.5, 5], [5.5, 5], [5.5, 7], [0.01, 7]], COL.black, {}, 24);
    b.rotation.y = Math.PI / 2; const h = new THREE.Group(); h.add(b); h.rotation.z = Math.PI / 4;
    h.position.set(Math.cos(Math.PI / 4) * 38.1, Math.sin(Math.PI / 4) * 38.1, z); lowerG.add(h);
  });
  coupG.add(tube(37.15, 36.15, 417.2, 519.2, 0xa88560));
  coupG.add(lathe([[0.01, 494.2], [36.0, 494.2], [36.0, 519.2], [29.3, 519.2], [29.3, 504.2], [0.01, 504.2]], 0x4a5560));
  [-18, 18].forEach(y => { const w = tube(5, 3.65, 504.2, 516, 0x6c7780); w.position.y = y; coupG.add(w); });
  const ub = new THREE.Mesh(new THREE.TorusGeometry(15.25, 2.2, 10, 30, Math.PI), mat(COL.steel, { metalness: .6, roughness: .3 })); ub.rotation.x = Math.PI / 2; ub.position.z = 519.2; coupG.add(ub);
  const upper = tube(38.1, 37.21, 467.2, 880, COL.kraft); upperG.add(upper); tubeMats.push(upper.material);
  pistonG.add(lathe([[35.6, 519.2], [37.0, 519.2], [37.0, 621.2], [0.01, 621.2], [0.01, 617.2], [35.6, 617.2]], COL.petg));
  chuteG.add(lathe([[0.01, 627], [30, 627], [32, 640], [32, 730], [30, 743], [0.01, 743]], COL.chute));
  chuteG.add(tube(32.6, 32.2, 632, 738, COL.nomex, { transparent: true, opacity: .55 }));
  const kv = []; for (let i = 0; i <= 60; i++) { const z = 621 + i * 3.6; kv.push(new THREE.Vector3(Math.cos(i * .9) * 6 + (i < 35 ? 30 : 0), Math.sin(i * .9) * 6, z)); }
  const kevPacked = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(kv), 200, 0.9, 6), mat(COL.kevlar)); chuteG.add(kevPacked);
  const np = [[0.01, 830], [37.1, 830], [37.1, 880], [38.1, 880]];
  for (let i = 1; i <= 30; i++) { const h = 117.6 * i / 30; np.push([Math.max(0.01, 38.1 * Math.sqrt(Math.max(0, 1 - (h / 117.6) ** 2))), 880 + h]); }
  noseG.add(lathe(np, 0x2c3238));
  const eye = new THREE.Mesh(new THREE.TorusGeometry(6, 1.6, 10, 24), mat(COL.steel, { metalness: .6, roughness: .3 })); eye.rotation.y = Math.PI / 2; eye.position.z = 822; noseG.add(eye);
  return { groups, tubeMats, tvc, kevPacked, tvcG };
}

/* ================================================================
   HERO: whole rocket
   ================================================================ */
export async function initHero(canvas, { onReady, calloutsEl, linesEl, onLaunch }) {
  const v = makeView(canvas, { fov: 30, near: 20, far: 900000, shadows: true });
  const { scene, camera, controls, renderer, sun } = v;
  scene.add(sun.target);

  /* ---------- launch site: sky, field, tree line, pad + 1010 rail ---------- */
  const GROUND = -845;                                  // pad deflector top at -511, rocket tail at -505
  const HORIZON = new THREE.Color(0xdfe8f1), ZENITH = new THREE.Color(0x5b8ccf);
  scene.fog = new THREE.Fog(HORIZON, 60000, 420000);
  { const g = new THREE.SphereGeometry(600000, 32, 16);
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: ZENITH }, bot: { value: HORIZON }, sun: { value: new THREE.Vector3(.55, .42, .72).normalize() } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `uniform vec3 top; uniform vec3 bot; uniform vec3 sun; varying vec3 vD;
        void main(){ float h = clamp(vD.y * 1.6, 0., 1.); vec3 c = mix(bot, top, pow(h, .7));
          float s = max(dot(vD, sun), 0.); c += vec3(1., .93, .8) * (pow(s, 40.) * .35 + pow(s, 6.) * .08);
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }` });
    scene.add(new THREE.Mesh(g, m)); }
  // grass
  { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#6f8f4a'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) { const s = Math.random(); g.fillStyle = `rgba(${s < .5 ? '58,92,38' : '146,168,92'},${.15 + Math.random() * .25})`; g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 2 + Math.random() * 4); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(500, 500); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200000, 1200000), new THREE.MeshStandardMaterial({ map: t, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = GROUND; ground.receiveShadow = true; scene.add(ground);
    // mown patch around the pad
    const patch = new THREE.Mesh(new THREE.CircleGeometry(4500, 48), new THREE.MeshStandardMaterial({ color: 0x8aa060, roughness: 1, transparent: true, opacity: .35 }));
    patch.rotation.x = -Math.PI / 2; patch.position.y = GROUND + 2; patch.receiveShadow = true; scene.add(patch); }
  // distant tree line
  { const c = document.createElement('canvas'); c.width = 2048; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#7d9077'; g.beginPath(); g.moveTo(0, 256);
    for (let x = 0; x <= 2048; x += 4) g.lineTo(x, 150 - (Math.sin(x * .004) * 26 + Math.sin(x * .017) * 14 + Math.sin(x * .061) * 6 + Math.sin(x * .23) * 2.5 + 26));
    g.lineTo(2048, 256); g.fill();
    const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.repeat.x = 10; t.colorSpace = THREE.SRGBColorSpace;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(300000, 300000, 16000, 96, 1, true), new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.BackSide, fog: true }));
    ring.position.y = GROUND + 8000 - 1500; scene.add(ring); }
  // clouds
  { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
    for (let i = 0; i < 26; i++) { const x = 40 + Math.random() * 176, y = 60 + Math.random() * 30, r = 18 + Math.random() * 30; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c);
    [[-.6, 150000, 120000], [.3, 190000, 160000], [1.2, 170000, 140000], [2.3, 210000, 180000], [3.4, 160000, 130000], [4.4, 200000, 150000], [5.4, 180000, 170000]].forEach(([a, y, s]) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, opacity: .8, fog: false, depthWrite: false })); sp.position.set(Math.cos(a) * 380000, y, Math.sin(a) * 380000); sp.scale.set(s, s * .45, 1); scene.add(sp); }); }
  // pad: deflector plate, legs, 1 m 1010 rail, launch lead
  const pad = new THREE.Group(); scene.add(pad);
  { const steel = mat(0x8d949c, { metalness: .7, roughness: .4 }), dark = mat(0x3a3f47, { metalness: .5, roughness: .6 });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(260, 6, 260), steel); plate.position.y = -508; plate.castShadow = plate.receiveShadow = true; pad.add(plate);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(45, 55, 60, 24), dark); hub.position.y = -541; hub.castShadow = true; pad.add(hub);
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + .5, foot = new THREE.Vector3(Math.cos(a) * 520, GROUND, Math.sin(a) * 520), top = new THREE.Vector3(Math.cos(a) * 40, -560, Math.sin(a) * 40);
      const L = foot.distanceTo(top), leg = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, L, 10), dark);
      leg.position.copy(foot).add(top).multiplyScalar(.5); leg.lookAt(top); leg.rotateX(Math.PI / 2); leg.castShadow = true; pad.add(leg); }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(25.4, 1000, 25.4), mat(0xd3d7dc, { metalness: .25, roughness: .45 })); rail.position.set(42, -11, -42); rail.castShadow = true; pad.add(rail);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(6.4, 1000, 26), mat(0x2a2d33)); slot.position.set(42 - 9.7, -11, -42 + 9.7); slot.rotation.y = Math.PI / 4; pad.add(slot);
    const lead = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-20, -500, 30), new THREE.Vector3(-200, -700, 300), new THREE.Vector3(-600, GROUND + 6, 900), new THREE.Vector3(-4000, GROUND + 6, 9000)]), 60, 3, 6), mat(0x1a1a1a)); pad.add(lead); }

  /* ---------- the rocket (same CAD build as before) ---------- */
  const tilt = new THREE.Group(); scene.add(tilt);
  const root = cadRoot(); tilt.add(root);
  const cad = new THREE.Group(); cad.position.z = -500; root.add(cad);
  const { groups, tubeMats, tvc, kevPacked, tvcG } = await buildRocket(cad);
  const setGimbal = (a, b) => { tvc.setPose(a, b); if (flameG) { flameG.matrix.copy(tvc.parts.motor.matrix); flameG.matrixWorldNeedsUpdate = true; } };
  tilt.traverse(o => { if (o.isMesh) o.castShadow = true; });

  // 30" canopy (body frame), shroud lines and the deployed Kevlar
  const canopy = new THREE.Group(); canopy.visible = false; cad.add(canopy);
  { const cg = new THREE.SphereGeometry(381, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2.2); cg.rotateX(Math.PI / 2);
    const cols = [], pos = cg.attributes.position;
    for (let i = 0; i < pos.count; i++) { const ang = Math.atan2(pos.getY(i), pos.getX(i)); const gore = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 12 + .5) % 2; const c = new THREE.Color(gore ? 0xe0663a : 0xf1ede4); cols.push(c.r, c.g, c.b); }
    cg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const cm = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .8, flatShading: true })); cm.castShadow = true; canopy.add(cm); }
  const lineMat = new THREE.LineBasicMaterial({ color: 0x7c8088 });
  const shroudG = new THREE.BufferGeometry(); shroudG.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 6), 3));
  const shrouds = new THREE.LineSegments(shroudG, lineMat); shrouds.frustumCulled = false; shrouds.visible = false; cad.add(shrouds);
  const cordG = new THREE.BufferGeometry(); cordG.setAttribute('position', new THREE.BufferAttribute(new Float32Array(48 * 3), 3));
  const cord = new THREE.Line(cordG, new THREE.LineBasicMaterial({ color: 0xd9a63a })); cord.frustumCulled = false; cord.visible = false; cad.add(cord);

  /* ---------- callouts ---------- */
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
  C.forEach(c => { c.line = document.createElementNS(ns, 'line'); c.dot = document.createElementNS(ns, 'circle'); c.dot.setAttribute('r', 4); linesEl.append(c.line, c.dot); });
  let active = null;
  function setActive(k) {
    active = k;
    Object.entries(groups).forEach(([gk, gg]) => gg.traverse(o => { if (o.isMesh && o.material.emissive) { o.material.emissive.setHex(gk === k ? 0xff5a1f : 0x000000); o.material.emissiveIntensity = gk === k ? .4 : 0; } }));
    C.forEach(c => c.el.classList.toggle('active', c.k === k));
  }
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  canvas.addEventListener('pointermove', e => {
    if (state.launch >= 0) return;
    const r = canvas.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(Object.values(groups).filter(g => g !== groups.lower && g !== groups.upper || state.x > .5), true)[0];
    let k = null; if (hit) { let o = hit.object; while (o && !Object.values(groups).includes(o)) o = o.parent; if (o) k = Object.keys(groups).find(n => groups[n] === o); }
    if (k === 'lower' || k === 'upper' || k === 'baffle' || k === 'piston') k = k === 'piston' ? 'chute' : (k === 'baffle' ? 'tvc' : null);
    if (k !== active) setActive(k);
  });

  /* ---------- smoke + flame: one shader, per-particle size/alpha, no per-frame allocation ---------- */
  const tex = glowTex();
  function particles(N, additive) {
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), alpha = new Float32Array(N);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('pcol', new THREE.BufferAttribute(col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(size, 1)); g.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { map: { value: tex }, scale: { value: 800 } },
      vertexShader: 'attribute float size; attribute float alpha; attribute vec3 pcol; varying float vA; varying vec3 vC; uniform float scale; void main(){ vA = alpha; vC = pcol; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform sampler2D map; varying float vA; varying vec3 vC; void main(){ float a = texture2D(map, gl_PointCoord).a * vA; if (a < .004) discard; gl_FragColor = vec4(vC, a);\n#include <colorspace_fragment>\n}' });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
    const P = { x: new Float32Array(N), y: new Float32Array(N), z: new Float32Array(N), vx: new Float32Array(N), vy: new Float32Array(N), vz: new Float32Array(N), t: new Float32Array(N), life: new Float32Array(N), s0: new Float32Array(N), s1: new Float32Array(N), a0: new Float32Array(N), alive: new Uint8Array(N) };
    let cursor = 0, carry = 0;
    return {
      m, emit(rate, dt, o, d, spd, spread, life, s0, s1, a0, po) {
        carry += rate * dt; let n = Math.floor(carry); carry -= n;
        while (n-- > 0) { const i = cursor; cursor = (cursor + 1) % N; const r = () => Math.random() * 2 - 1, k = .7 + Math.random() * .6, u = Math.random(), age = (1 - u) * dt;
          const ox = po ? po.x + (o.x - po.x) * u : o.x, oy = po ? po.y + (o.y - po.y) * u : o.y, oz = po ? po.z + (o.z - po.z) * u : o.z;
          const g2 = () => (r() + r() + r()) * .577;   // rounder, cloud-like spread (no cube-shaped puffs)
          P.vx[i] = d.x * spd * k + g2() * spread; P.vy[i] = d.y * spd * k + g2() * spread; P.vz[i] = d.z * spd * k + g2() * spread;
          P.alive[i] = 1; P.t[i] = age; P.life[i] = life * (.7 + Math.random() * .6);
          P.x[i] = ox + r() * 10 + P.vx[i] * age; P.y[i] = oy + r() * 10 + P.vy[i] * age; P.z[i] = oz + r() * 10 + P.vz[i] * age;
          P.s0[i] = s0 * (.8 + Math.random() * .4); P.s1[i] = s1 * (.8 + Math.random() * .5); P.a0[i] = a0; }
      },
      step(dt, wind, drag, buoy, colFn) {
        let n = 0;
        for (let i = 0; i < N; i++) { if (!P.alive[i]) continue; P.t[i] += dt; const k = P.t[i] / P.life[i]; if (k >= 1) { P.alive[i] = 0; continue; }
          const f = Math.exp(-drag * dt); P.vx[i] = P.vx[i] * f + wind * (1 - f); P.vy[i] = P.vy[i] * f + buoy * (1 - f); P.vz[i] *= f;
          P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.z[i] += P.vz[i] * dt; if (P.y[i] < GROUND + 40) { P.y[i] = GROUND + 40; P.vy[i] = Math.abs(P.vy[i]) * .2; }
          pos[n * 3] = P.x[i]; pos[n * 3 + 1] = P.y[i]; pos[n * 3 + 2] = P.z[i];
          size[n] = P.s0[i] + (P.s1[i] - P.s0[i]) * Math.sqrt(k); alpha[n] = P.a0[i] * colFn(k, col, n * 3); n++; }
        g.setDrawRange(0, n); for (const a of ['position', 'pcol', 'size', 'alpha']) g.attributes[a].needsUpdate = true;
      },
      clear() { P.alive.fill(0); g.setDrawRange(0, 0); },
    };
  }
  const smoke = particles(3600, false), fire = particles(700, false);
  const smokeCol = (k, col, j) => { const c = .9 - .14 * k; col[j] = c; col[j + 1] = c; col[j + 2] = c * 1.01; return Math.min(1, k * 8) * (1 - k) ** 1.4; };
  const fireCol = (k, col, j) => { col[j] = 1; col[j + 1] = .86 - .5 * k; col[j + 2] = .45 - .4 * k; return 1 - k * k; };
  const flame = new THREE.PointLight(0xff9a40, 0, 3000, 1.6); scene.add(flame);

  /* ---------- motor flame: two shader cones that ride on the gimbal ----------
     Black-powder F15: short, bright yellow core at the nozzle, a ragged orange plume,
     a flicker you can see, a few sparks. Length follows the real thrust curve. */
  const flameU = { time: { value: 0 }, power: { value: 0 } };
  const flameG = new THREE.Group(); flameG.matrixAutoUpdate = false;
  const plume = flameCone(flameU, 23, 300, 0xffc457, 0xff4d0a, .8, 1.7), core = flameCone(flameU, 9, 95, 0xffffff, 0xffd060, 1, 4.1), glow = flameCone(flameU, 42, 200, 0xffa040, 0xff6a1a, .26, 8.3, 24);
  [glow, plume, core].forEach(m => { m.position.z = -5; flameG.add(m); }); flameG.visible = false; tvcG.add(flameG);

  /* ---------- state + real trajectory ---------- */
  const state = { explode: 0, xray: false, x: 0, spin: false, launch: -1, speed: 1 };
  const traj = runTrajectory(), P0 = traj.pts, DT = P0[1].t - P0[0].t, T_APO = traj.tApo;
  const T_LAND = P0[P0.length - 1].t;
  const sample = t => { const f = Math.max(0, Math.min(P0.length - 1.001, t / DT)), i = Math.floor(f), u = f - i, a = P0[i], b = P0[i + 1] || a;
    return { h: a.h + (b.h - a.h) * u, v: a.v + (b.v - a.v) * u, F: a.F + (b.F - a.F) * u }; };
  const HOME_CAM = new THREE.Vector3(1250, -330, 1950), HOME_TGT = new THREE.Vector3(0, -60, 0);
  camera.position.copy(HOME_CAM); controls.target.copy(HOME_TGT);
  controls.maxPolarAngle = Math.PI * .56; controls.minDistance = 700; controls.maxDistance = 9000; controls.update();
  const SPECT = new THREE.Vector3(-17000, GROUND + 1650, 27000);     // a spectator ~32 m back (outside the safe distance), eye height
  const T_ARM = 3.0;                                                  // firmware: 3 s still + vertical → ARMED
  const WIND = 1500;                                                  // 1.5 m/s light breeze (+x)
  window.__hero = { state, camera, controls, tilt };
  const v2 = new THREE.Vector2(), tmp = new THREE.Vector3(), prevNoz = new THREE.Vector3(), nozW = new THREE.Vector3(), axisW = new THREE.Vector3(), q = new THREE.Quaternion(), down = new THREE.Vector3();
  let lastNow = performance.now(), drift = 0, ejectT = -1, landT = -1, fovNow = 30;
  const smooth = (cur, want, rate, dt) => cur + (want - cur) * (1 - Math.exp(-rate * dt));

  function resetFlight() {
    state.launch = -1; drift = 0; ejectT = -1; landT = -1;
    tilt.position.set(0, 0, 0); tilt.rotation.set(0, 0, 0); setGimbal(0, 0); flameG.visible = false;
    ['nose', 'piston', 'chute'].forEach(k => { groups[k].position.set(0, 0, 0); groups[k].visible = true; });
    canopy.visible = shrouds.visible = cord.visible = false; kevPacked.visible = true; canopy.position.set(0, 0, 0);
    smoke.clear(); fire.clear(); flame.intensity = 0;
    camera.fov = fovNow = 30; camera.near = 20; camera.updateProjectionMatrix();
    sun.target.position.set(0, 0, 0); sun.position.set(2600, 4200, 3200);
    camera.position.copy(HOME_CAM); controls.target.copy(HOME_TGT); controls.enabled = true;
    controls.maxDistance = 9000; controls.maxPolarAngle = Math.PI * .56;
  }

  v.onFrame(now => {
    const rdt = Math.min(.05, (now - lastNow) / 1000); lastNow = now;
    const e = state.explode;
    Object.values(groups).forEach(g => { if (state.launch < 0) g.position.z = g.userData.off * e; });
    const xr = state.xray ? 1 : Math.min(1, e * 1.6); state.x = xr;
    tubeMats.forEach(m => { m.transparent = xr > 0.01; m.opacity = 1 - 0.85 * xr; m.depthWrite = xr < 0.5; });
    if (state.spin && state.launch < 0) tilt.rotation.y += rdt * .25;
    let dt = rdt;

    if (state.launch >= 0) {
      dt = rdt * state.speed;
      const t = state.launch += dt, ts = t - T_ARM;            // ts: time since ignition
      controls.enabled = false; controls.maxDistance = Infinity; controls.maxPolarAngle = Math.PI - .01;   // spectator looks UP at a 57 m flight
      let st = t < T_ARM ? 'ARMING' : 'ARMED', alt = 0, vel = 0, thr = 0, tiltDeg = 0, note = '';
      if (ts >= 0) { const s = sample(ts); alt = Math.max(0, s.h); vel = s.v; thr = s.F;
        st = ts < .29 ? 'IGNITION' : ts < 3.45 ? 'BOOST' : ts < T_APO ? 'COAST' : alt > .05 && ts < T_LAND ? 'DESCENT' : 'LANDED'; }
      // attitude: TVC holds it vertical in boost; finless, it starts to tip in the coast; hangs straight under the chute
      let rz = 0, rx = 0, gimA = 0, gimB = 0;
      if (ts > .29 && ts < 3.45) { const d = Math.exp(-(ts - .3) * .9);
        gimA = 2.2 * Math.sin(ts * 9.0) * d + .5 * Math.sin(ts * 3.7); gimB = 1.6 * Math.cos(ts * 7.3) * d + .4 * Math.cos(ts * 2.9);
        rz = -.9 * Math.sin(ts * 9.0 - .8) * d * Math.PI / 180; rx = .7 * Math.cos(ts * 7.3 - .8) * d * Math.PI / 180; }
      else if (ts >= 3.45 && ts < T_APO) { const k = (ts - 3.45) / (T_APO - 3.45); rz = -(k * k) * 34 * Math.PI / 180; rx = (k * k) * 8 * Math.PI / 180; }
      if (ts >= T_APO && ejectT < 0) { ejectT = ts; }
      if (ejectT >= 0) {
        const k = Math.min(1, (ts - ejectT) / 1.1), ke = 1 - Math.pow(1 - k, 3);
        const rz0 = -34 * Math.PI / 180, rx0 = 8 * Math.PI / 180, sway = Math.sin(ts * 1.9) * 3.5 * Math.PI / 180 * ke;
        rz = rz0 * (1 - ke) + sway; rx = rx0 * (1 - ke) + Math.cos(ts * 1.4) * 1.5 * Math.PI / 180 * ke;
      }
      setGimbal(gimA, gimB);
      if (alt > 0.02 || ejectT >= 0) drift += WIND * dt * (ejectT >= 0 ? 1 : .15);
      // ground contact after the descent: the body lands and tips over
      let y = alt * 1000;
      if (ejectT >= 0) { const f = Math.min(1, (ts - ejectT) / Math.max(.1, T_LAND - ejectT)); y -= 340 * f; }
      if (ts >= T_LAND - .02 && landT < 0) landT = ts;
      if (landT >= 0) { const k = Math.min(1, (ts - landT) / .9), kk = k * k; y = -340 + (-805 + 340) * kk; rz = -1.45 * kk; rx = 0; st = 'LANDED'; }
      tilt.position.set(drift, y, 0); tilt.rotation.set(rx, 0, rz);
      sun.target.position.set(drift, Math.max(y, -400), 0); sun.position.set(drift + 2600, Math.max(y, -400) + 4200, 3200);

      // recovery hardware: nose pops, piston follows, canopy streams then inflates
      if (ejectT >= 0) {
        const k = ts - ejectT, kn = 1 - Math.exp(-k * 3.2);
        groups.nose.position.z = 1350 * kn; groups.piston.position.z = 450 * (1 - Math.exp(-k * 4));
        groups.chute.position.z = 900 * (1 - Math.exp(-k * 5)); groups.chute.visible = k < .45; kevPacked.visible = false;
        const ls = Math.min(1, Math.max(0, (k - .3) / .35)), inf = Math.min(1, Math.max(0, (k - .6) / .7));
        canopy.visible = shrouds.visible = ls > 0; cord.visible = true;
        const sx = ls < 1 ? .09 + .08 * ls : .17 + .83 * (1 - Math.pow(1 - inf, 3)), sz = ls < 1 ? .3 + .6 * ls : .9 + .1 * inf;
        let br = 1 + .04 * Math.sin(ts * 5) * inf; if (landT >= 0) { const c = Math.min(1, (ts - landT) / 1.2); br *= 1 - .75 * c; canopy.position.x = 400 * c; }
        canopy.scale.set(sx * br, sx * br, sz * (landT >= 0 ? Math.max(.2, 1 - (ts - landT)) : 1));
        canopy.position.z = 880 + 300 + 1950 * (ls < 1 ? ls : 1);
        // shroud lines: rim → confluence
        const conf = 880 + 300 + 1250 * Math.min(1, ls), arr = shroudG.attributes.position.array, rimR = 381 * Math.sin(Math.PI / 2.2), rimZ = 381 * Math.cos(Math.PI / 2.2);
        for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; arr[i * 6] = canopy.position.x + Math.cos(a) * rimR * canopy.scale.x; arr[i * 6 + 1] = Math.sin(a) * rimR * canopy.scale.y; arr[i * 6 + 2] = canopy.position.z + rimZ * canopy.scale.z;
          arr[i * 6 + 3] = 0; arr[i * 6 + 4] = 0; arr[i * 6 + 5] = conf; }
        shroudG.attributes.position.needsUpdate = true;
        // Kevlar: U-bolt → out of the tube → piston knot → nose eye → confluence
        const pts = [new THREE.Vector3(0, 0, 519), new THREE.Vector3(8, 0, 880), new THREE.Vector3(30, 10, 621 + groups.piston.position.z), new THREE.Vector3(-20, 0, 822 + groups.nose.position.z - 30), new THREE.Vector3(0, 0, Math.max(conf, 822 + groups.nose.position.z))];
        const cv = new THREE.CatmullRomCurve3(pts).getPoints(47), ca = cordG.attributes.position.array; cv.forEach((p, i) => { ca[i * 3] = p.x; ca[i * 3 + 1] = p.y; ca[i * 3 + 2] = p.z; }); cordG.attributes.position.needsUpdate = true;
        if (k < .25) { tmp.set(0, 0, 840); cad.localToWorld(tmp); smoke.emit(1300, dt, tmp, down.set(0, 1, 0), 900, 1000, 2.6, 120, 820, .26); }
        note = k < 1.4 ? 'P1 FIRED · NOSE OFF · CHUTE OUT' : '';
      }
      // motor: flame + smoke from the nozzle, forward-vent puff at burnout
      root.updateMatrixWorld(true);
      prevNoz.copy(nozW); nozW.set(0, 0, -505); root.localToWorld(nozW); if (ts < 0) prevNoz.copy(nozW);
      axisW.set(0, 0, 1).applyQuaternion(root.getWorldQuaternion(q)).normalize();
      flameU.time.value = now / 1000;
      if (ts > -.05 && thr > .3) {
        const k = Math.min(1.3, thr / 14), d = axisW.clone().negate();
        // flame cones: length/width follow thrust (F15 peaks ~25 N at 0.5 s, sustains ~13 N)
        const pw = Math.min(1, thr / 4), Lk = .55 + .45 * Math.min(1.6, thr / 13), ign = Math.min(1, (ts + .05) / .12);
        flameG.visible = true; flameU.power.value = pw * ign;
        plume.scale.set(23 * Lk, 23 * Lk, 300 * Lk * ign); core.scale.set(9, 9, 95 * (.7 + .3 * Lk) * ign); glow.scale.set(42 * Lk, 42 * Lk, 200 * Lk * ign);
        // sparks: black powder spits glowing grains
        fire.emit(110 * k, dt, nozW, d, 5200, 900, .32, 16, 6, 1, prevNoz);
        smoke.emit((alt < 1.5 ? 600 : 360) * k, dt, nozW, d, 900, 240, alt < 1.5 ? 5 : 7, 190, 1400, .5, prevNoz);
        flame.position.copy(nozW).addScaledVector(d, 120); flame.intensity = (5e5 + Math.random() * 2e5) * k;
      } else { flame.intensity = 0; if (flameG.visible) { flameU.power.value *= Math.exp(-dt * 30); if (flameU.power.value < .02) flameG.visible = false; } }
      if (ts > 3.4 && ts < 3.6) { tmp.set(0, 0, -400); cad.localToWorld(tmp); smoke.emit(500, dt, tmp, down.set(0, -.2, 0), 300, 500, 2.5, 120, 600, .45); note = 'BURNOUT · F15-0 FORWARD VENT'; }
      if (ts > -.05 && ts < .9) smoke.emit(260, dt, tmp.set(nozW.x, GROUND + 80, nozW.z), down.set(0, .1, 0), 0, 1600, 4.5, 300, 1800, .4);   // pad billow

      // camera: walk back to the spectator spot during arming, then pan + zoom to follow
      const camK = Math.min(1, t / 2.6), ce = camK * camK * (3 - 2 * camK);
      const want = HOME_CAM.clone().lerp(SPECT, ce);
      camera.position.copy(want);
      const zk = Math.min(1, Math.max(0, (ts - .25) / 1.1)), frameH = ejectT >= 0 ? 6000 : ts > -.4 ? 1900 + 1500 * zk * zk * (3 - 2 * zk) : 2800;   // tight on the pad for ignition, then widen
      const focus = new THREE.Vector3(drift, y + (ejectT >= 0 ? 1500 : 0) + frameH * .06, 0);
      if (landT >= 0) focus.y = GROUND + 500;
      const lead = ts > 0 && landT < 0 ? vel * 1000 / 8 : 0;       // first-order lag of rate 8 → aim ahead by v/8
      controls.target.set(smooth(controls.target.x, focus.x, 8, dt), smooth(controls.target.y, ce < 1 ? lerp(HOME_TGT.y, focus.y, ce) : focus.y + lead, 8, dt), smooth(controls.target.z, 0, 8, dt));
      const dist = camera.position.distanceTo(controls.target);
      const wantFov = Math.max(3.2, Math.min(30, 2 * Math.atan(frameH / 2 / dist) * 180 / Math.PI));
      fovNow = ce < 1 ? lerp(30, wantFov, ce) : smooth(fovNow, wantFov, 2.5, dt); camera.fov = fovNow;
      camera.near = Math.max(20, dist * .25); camera.updateProjectionMatrix();   // keeps depth precision ≪ the 0.9 mm tube wall at 60 m (no z-fighting)
      onLaunch && onLaunch({ t, ts, st, alt, vel, thr, tilt: Math.hypot(rz, rx) * 180 / Math.PI, gim: Math.hypot(gimA, gimB), arm: Math.min(1, t / T_ARM), note, apo: traj.apo.h, tApo: T_APO, speed: state.speed });
      if (landT >= 0 && ts - landT > 3.2) { resetFlight(); onLaunch && onLaunch(null); }
    }
    const H = renderer.getDrawingBufferSize(v2).y, sc = H / (2 * Math.tan(camera.fov * Math.PI / 360));
    smoke.m.uniforms.scale.value = fire.m.uniforms.scale.value = sc;
    smoke.step(dt, WIND, .9, 260, smokeCol); fire.step(dt, 0, 6, 0, fireCol);

    // callouts (only while standing on the pad)
    const calloutsOn = state.launch < 0;
    calloutsEl.style.opacity = linesEl.style.opacity = calloutsOn ? 1 : 0;
    if (!calloutsOn) return;
    const W = canvas.clientWidth, Hh = canvas.clientHeight;
    linesEl.setAttribute('viewBox', `0 0 ${W} ${Hh}`);
    const proj = (z, grp) => { tmp.set(0, 0, z + grp.position.z - 500); root.localToWorld(tmp); tmp.project(camera); return [(tmp.x + 1) / 2 * W, (1 - tmp.y) / 2 * Hh]; };
    C.forEach(c => {
      const g = groups[c.k]; const a = proj(c.z, g);
      const left = c.side < 0, lx = left ? Math.max(120, a[0] - 190) : Math.min(W - 120, a[0] + 190), ly = a[1];
      c.el.className = 'callout' + (left ? ' l' : '') + (c.k === active ? ' active' : '');
      c.el.style.left = (left ? lx - 210 : lx) + 'px'; c.el.style.top = (ly - 14) + 'px';
      const col = c.k === active ? '#ff5a1f' : 'rgba(18,24,51,.35)';
      c.line.setAttribute('x1', a[0]); c.line.setAttribute('y1', a[1]); c.line.setAttribute('x2', lx + (left ? 8 : -8)); c.line.setAttribute('y2', ly);
      c.line.setAttribute('stroke', col); c.line.setAttribute('stroke-width', c.k === active ? 1.5 : 1);
      c.dot.setAttribute('cx', a[0]); c.dot.setAttribute('cy', a[1]); c.dot.setAttribute('fill', c.k === active ? '#ff5a1f' : '#fff'); c.dot.setAttribute('stroke', c.k === active ? '#ff5a1f' : 'rgba(18,24,51,.5)'); c.dot.setAttribute('stroke-width', 1.3);
    });
  });
  onReady && onReady();
  return {
    setExplode: e => state.explode = e,
    toggleXray: () => (state.xray = !state.xray),
    toggleSpin: () => (state.spin = !state.spin),
    reset: () => { if (state.launch >= 0) return; tilt.rotation.set(0, 0, 0); camera.position.copy(HOME_CAM); controls.target.copy(HOME_TGT); },
    launch: () => { if (state.launch >= 0) return false; state.explode = 0; state.xray = false; Object.values(groups).forEach(g => g.position.z = 0); tilt.rotation.set(0, 0, 0); state.launch = 0; return true; },
    abort: () => { if (state.launch >= 0) { resetFlight(); onLaunch && onLaunch(null); } },
    setSpeed: s => state.speed = s,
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
      if (p.smoke) { const j = ns * 3, gcol = .45 + .35 * k; spos[j] = p.x; spos[j + 1] = p.y; spos[j + 2] = p.z; scol[j] = gcol; scol[j + 1] = gcol; scol[j + 2] = gcol * 1.02; ns++; }
      else { const j = nf * 3; ppos[j] = p.x; ppos[j + 1] = p.y; ppos[j + 2] = p.z; pcol[j] = 1; pcol[j + 1] = .85 - .6 * k; pcol[j + 2] = .25 - .23 * k; nf++; }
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

/* ================================================================
   STORY: pinned, scroll-scrubbed product tour (Apple-style).
   Scroll position → one timeline p ∈ [0,1]; camera, pose, X-ray,
   gimbal and separation are all pure functions of (smoothed) p.
   ================================================================ */
export async function initStory(canvas, { section, onProgress } = {}) {
  const v = makeView(canvas, { fov: 26, near: 10, far: 40000 });
  const { scene, camera, controls, renderer } = v;
  controls.enabled = false; renderer.toneMappingExposure = 1.15;
  const rim = new THREE.DirectionalLight(0x9fb6ff, 2.2); rim.position.set(-1600, 900, -2200); scene.add(rim);
  const warm = new THREE.DirectionalLight(0xffc69a, 1.1); warm.position.set(1800, -400, 900); scene.add(warm);

  const spin = new THREE.Group(), lay = new THREE.Group(); scene.add(spin); spin.add(lay);
  const root = cadRoot(); lay.add(root);
  const cad = new THREE.Group(); cad.position.z = -500; root.add(cad);
  const { groups, tubeMats, tvc } = await buildRocket(cad);
  const U = { time: { value: 0 }, power: { value: 0 } };
  const fl = new THREE.Group(); fl.matrixAutoUpdate = false; groups.tvc.add(fl);
  const fp = flameCone(U, 20, 260, 0xffc457, 0xff4d0a, .85, 2.3), fc = flameCone(U, 8, 85, 0xffffff, 0xffd060, 1, 5.1);
  [fp, fc].forEach(m => { m.position.z = -5; fl.add(m); });
  const pose = (a, b) => { tvc.setPose(a, b); fl.matrix.copy(tvc.parts.motor.matrix); fl.matrixWorldNeedsUpdate = true; };

  // keyframes: camera azimuth/elevation (deg), distance + target height (mm), rocket lying (1) or standing (0), X-ray, separation
  const K = [
    { p: 0,   az: -38, el: 3,  d: 2500, ty: 0,    lay: 1, xr: 0,  ex: 0 },
    { p: .13, az: -12, el: 6,  d: 2150, ty: 0,    lay: 1, xr: 0,  ex: 0 },
    { p: .26, az: 22,  el: 7,  d: 2950, ty: 0,    lay: 0, xr: 0,  ex: 0 },
    { p: .36, az: 38,  el: -10, d: 640, ty: -415, lay: 0, xr: 1,  ex: 0 },
    { p: .47, az: 78,  el: -4, d: 560,  ty: -415, lay: 0, xr: 1,  ex: 0 },
    { p: .56, az: 122, el: 5,  d: 470,  ty: -238, lay: 0, xr: 1,  ex: 0 },
    { p: .65, az: 150, el: 8,  d: 520,  ty: -238, lay: 0, xr: 1,  ex: 0 },
    { p: .74, az: 176, el: 9,  d: 3000, ty: 520,  lay: 0, xr: .45, ex: 1 },
    { p: .84, az: 205, el: 9,  d: 3100, ty: 520,  lay: 0, xr: .3, ex: 1 },
    { p: .93, az: 258, el: 4,  d: 3000, ty: 30,   lay: 0, xr: 0,  ex: 0 },
    { p: 1,   az: 275, el: 4,  d: 3000, ty: 30,   lay: 0, xr: 0,  ex: 0 },
  ];
  const ease = x => x * x * (3 - 2 * x), lerp = (a, b, t) => a + (b - a) * t;
  function at(p) {
    let i = 0; while (i < K.length - 2 && p > K[i + 1].p) i++;
    const a = K[i], b = K[i + 1], t = ease(Math.min(1, Math.max(0, (p - a.p) / (b.p - a.p)))), o = {};
    for (const k of ['az', 'el', 'd', 'ty', 'lay', 'xr', 'ex']) o[k] = lerp(a[k], b[k], t);
    return o;
  }
  const hl = { tvc: [.33, .5], avionics: [.53, .67], chute: [.71, .86] };
  const gm = {}, gk = {};
  Object.entries(groups).forEach(([k, g]) => { const set = new Set(); g.traverse(o => { if (o.isMesh && o.material.emissive) set.add(o.material); }); gm[k] = [...set]; gk[k] = 0; });
  const glowOn = (k, v) => { if (Math.abs(v - gk[k]) < .01) return; gk[k] = v; gm[k].forEach(m => { m.emissive.setHex(0xff5a1f); m.emissiveIntensity = v * .35; }); };
  const band = (p, a, b, f = .03) => Math.min(1, Math.max(0, (p - a) / f)) * Math.min(1, Math.max(0, (b - p) / f));

  let pRaw = 0, p = 0, last = performance.now();
  const readScroll = () => { const r = section.getBoundingClientRect(); pRaw = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight))); };
  addEventListener('scroll', readScroll, { passive: true }); addEventListener('resize', readScroll); readScroll(); p = pRaw;
  v.onFrame(now => {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    p += (pRaw - p) * (1 - Math.exp(-dt * 9));                       // inertial scrub, like a product page
    const o = at(p);
    lay.rotation.z = o.lay * Math.PI / 2; spin.rotation.y = now / 1000 * .05;
    const az = o.az * D2R, el = o.el * D2R;
    controls.target.set(0, o.ty, 0);
    camera.position.set(Math.sin(az) * Math.cos(el) * o.d, o.ty + Math.sin(el) * o.d, Math.cos(az) * Math.cos(el) * o.d);
    camera.near = Math.max(5, o.d * .2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w > h * 1.1) camera.setViewOffset(w, h, -w * .19, 0, w, h); else camera.clearViewOffset();   // subject sits right of the copy
    camera.updateProjectionMatrix();
    tubeMats.forEach(m => { m.transparent = o.xr > .01; m.opacity = 1 - .86 * o.xr; m.depthWrite = o.xr < .5; });
    groups.nose.position.z = 470 * o.ex; groups.chute.position.z = 300 * o.ex; groups.piston.position.z = 150 * o.ex;
    const g = band(p, .31, .5);
    const u = (p - .31) / .19 * Math.PI * 2;
    pose(6 * Math.sin(u * 1.5) * g, 6 * Math.sin(u * 1.5 + 1.2) * Math.sin(u * .5) * g);
    U.time.value = now / 1000; U.power.value = g * .9; fl.visible = g > .01;
    for (const k in groups) { const r = hl[k]; glowOn(k, r ? band(p, r[0], r[1], .04) : 0); }
    onProgress && onProgress(p);
  });
  return { get p() { return p; } };
}
