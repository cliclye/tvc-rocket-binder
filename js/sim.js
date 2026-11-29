/* Simplified physics for the binder's interactive pages.
   The PID is a line-for-line port of EasyTVC-Firmware/Core/Src/pid.c. */
const D2R = Math.PI / 180, G = 9.80665;
const clamp = (v, l) => v > l ? l : v < -l ? -l : v;

export function pidNew() { return { i: 0, pm: 0, po: 0, fd: 0, init: false }; }
export function pidUpdate(p, c, target, meas, dt) {
  const err = target - meas;
  if (!p.init) { p.pm = meas; p.init = true; }
  const der = -(meas - p.pm) / dt;
  const alpha = c.dcut > 0 ? dt / (dt + 1 / (6.283185307 * c.dcut)) : 1;
  p.fd += alpha * (der - p.fd);
  const pi = clamp(p.i + err * c.ki * dt, c.ilim);
  const req = c.kp * err + c.kd * p.fd + pi;
  let out = clamp(req, c.olim);
  if (c.rl > 0) out = p.po + clamp(out - p.po, c.rl * dt);
  if ((req - out) * (pi - p.i) <= 0) p.i = pi;   // anti-windup: never wind into saturation
  p.pm = meas; p.po = out;
  return out;
}

/* Estes F15 — approximate shape of the published curve, scaled to 49.6 N·s */
const F15 = [[0, 0], [0.12, 8], [0.25, 22], [0.33, 25.3], [0.45, 21], [0.6, 15.5], [0.9, 14.4], [2.0, 14.0], [3.0, 13.6], [3.3, 10], [3.45, 0]];
let scale = 1;
(() => { let I = 0; for (let i = 1; i < F15.length; i++) I += (F15[i][0] - F15[i - 1][0]) * (F15[i][1] + F15[i - 1][1]) / 2; scale = 49.6 / I; })();
export function thrust(t) {
  if (t <= 0 || t >= 3.45) return 0;
  for (let i = 1; i < F15.length; i++) if (t <= F15[i][0]) {
    const [t0, f0] = F15[i - 1], [t1, f1] = F15[i]; return scale * (f0 + (f1 - f0) * (t - t0) / (t1 - t0));
  }
  return 0;
}
export const BURN = 3.45;
const M0 = 0.964, MPROP = 0.060, AREF = Math.PI * 0.0381 ** 2, CD = 0.6, RHO = 1.2;
const massAt = t => M0 - MPROP * Math.min(1, Math.max(0, t / BURN));

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/* ---- single-plane TVC attitude sim ---- */
export function runAttitude(o) {
  const I = 0.089, L = 0.379, CP_ARM = 0.52, CNA = 2.0;
  const GIM_MAX = 4.7 * o.auth, SLEW = 160;            // deg, deg/s at the gimbal
  const cfg = { kp: o.kp, ki: o.ki, kd: o.kd, ilim: 0.15, olim: 1, rl: o.rl, dcut: 20 };
  const r = rng(o.seed);
  const ph = [r() * 6.28, r() * 6.28, r() * 6.28], gustT = 0.9 + r() * 1.6;
  const wind = t => o.wind * (0.35 * Math.sin(1.3 * t + ph[0]) + 0.25 * Math.sin(3.1 * t + ph[1]) + 0.15 * Math.sin(7.3 * t + ph[2])
    + (t > gustT && t < gustT + 0.6 ? 0.9 : 0));
  const pid = [pidNew()];
  let th = 0.4 * D2R * (r() - .5), w = 0, v = 0, h = 0, del = 0, delT = 0, cmd = 0, servoCmd = 0;
  let launched = false, cand = -1, tLaunch = 0, tvcOn = false, fault = false, lifted = false;
  const dt = 0.0005, out = [];
  let k = 0, sat = 0, nCtl = 0, act = 0, prevDel = 0;
  for (let t = 0; t <= 4.0; t += dt, k++) {
    const m = massAt(t), F = thrust(t);
    const D = 0.5 * RHO * v * v * CD * AREF;
    const sf = lifted ? (F - D) / m : Math.max(G, F / m);   // specific force along the nose (g·m/s²)
    // launch detect (flight_fsm.c): |a| >= 1.8 g and axial >= 0.9 g for 40 ms, TVC 80 ms later
    if (!launched) {
      if (sf >= 1.8 * G) { if (cand < 0) cand = t; else if (t - cand >= 0.040) { launched = true; tLaunch = t; } } else cand = -1;
    }
    tvcOn = launched && !fault && t - tLaunch >= 0.080 && t < BURN;
    // 200 Hz control
    if (k % 10 === 0) {
      const meas = th + (r() - .5) * 0.0015;
      if (tvcOn) { cmd = pidUpdate(pid[0], cfg, 0, meas, 0.005); nCtl++; if (Math.abs(cmd) >= 0.999 || Math.abs(cmd - pid[0].po) > 1e-9) sat += Math.abs(cmd) >= .999 ? 1 : 0; }
      else { cmd = 0; Object.assign(pid[0], pidNew()); }
      if (Math.abs(th) > 25 * D2R && tvcOn) fault = true;
    }
    // 50 Hz servo frames, then MG90D slew through the 9/42 linkage
    if (k % 40 === 0) servoCmd = cmd;
    delT = servoCmd * GIM_MAX;
    const dd = delT - del, lim = SLEW * dt; del += Math.max(-lim, Math.min(lim, dd));
    // dynamics
    if (!lifted && F > m * G) lifted = true;
    let aa = 0;
    if (lifted) {
      const onRail = h < 1.0;
      const alpha = v > 1 ? th - Math.atan2(wind(t), v) : 0;
      const Maero = 0.5 * RHO * v * v * AREF * CNA * alpha * CP_ARM;
      const Mtvc = F * Math.sin((del + o.mis) * D2R) * L;
      aa = onRail ? 0 : (Mtvc + Maero) / I;
      w += aa * dt; th += w * dt; if (onRail) { w = 0; }
      const acc = (F - D) / m - G * Math.cos(th);
      v = Math.max(0, v + acc * dt); h += v * Math.cos(th) * dt;
    }
    act += Math.abs(del - prevDel); prevDel = del;
    if (k % 20 === 0) out.push({ t, th: th / D2R, del, cmd, v, h, tvc: tvcOn, fault });
  }
  const boost = out.filter(p => p.tvc);
  const maxTilt = Math.max(0, ...boost.map(p => Math.abs(p.th)));
  const rms = Math.sqrt(boost.reduce((s, p) => s + p.th * p.th, 0) / Math.max(1, boost.length));
  const satPct = 100 * boost.filter(p => Math.abs(p.cmd) >= 0.999).length / Math.max(1, boost.length);
  const activity = act / Math.max(0.1, BURN - tLaunch);
  return { pts: out, maxTilt, rms, satPct, activity, tLaunch, fault: out.some(p => p.fault), gustT };
}

/* ---- 1-D trajectory for the flight-profile chart ---- */
export function runTrajectory() {
  const dt = 0.002, pts = []; let v = 0, h = 0, lifted = false, chute = false, tApo = 0, landed = false;
  const rail = { t: 0, v: 0 };
  for (let t = 0; t < 18 && !landed; t += dt) {
    const m = massAt(t), F = thrust(t);
    if (!lifted && F > m * G) lifted = true;
    if (lifted) {
      let a;
      if (!chute) {
        const D = 0.5 * RHO * v * Math.abs(v) * CD * AREF;
        a = (F - D) / m - G;
        if (t > BURN && v <= 0) { chute = true; tApo = t; }
      } else {
        const Dch = 0.5 * RHO * v * v * 0.75 * Math.PI * 0.381 ** 2;  // 30" chute, Cd 0.75
        a = (v < 0 ? Dch / m : -Dch / m) - G;
      }
      v += a * dt; h += v * dt;
      if (h < 1 && rail.v === 0 && h > 0) { rail.t = t; }
      if (h >= 1 && rail.v === 0) rail.v = v;
      if (h < 0 && t > 1) { h = 0; landed = true; }
    }
    if (Math.round(t / dt) % 10 === 0) pts.push({ t, h: Math.max(0, h), v, F });
  }
  const apo = pts.reduce((a, p) => p.h > a.h ? p : a, pts[0]);
  return { pts, apo, tApo, rail };
}
