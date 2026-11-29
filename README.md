# TVC Rocket V5.7 — Technical Binder

An interactive technical binder for a finless, thrust-vector-controlled model rocket flown by an EasyTVC v0.1 flight computer.

**Live site:** see the Vercel link in the repo's About panel.

## What's inside
- **3D hero model** built from the real V5.7 Fusion CAD meshes (gimbal, servos, printed pushrods, motor tube, FC sled), with exploded and x-ray views.
- **Gimbal viewer**: pitch/yaw sliders drive the actual linkage, with horn and pushrod angles solved live (a port of the CAD script's `pose_mats()`).
- **EasyTVC board**: a detailed procedural model of both sides of the flight computer, placed from photos, with hover labels.
- **Ejection animation**: a cutaway of the BPS-style pyro piston recovery bay, from P1 firing to chute inflation and descent.
- **Control-loop sandbox**: the firmware's `pid.c` ported line for line, flying a single-plane model of the rocket on an F15.
- Flight profile, 40-motor trade study, mass and CG/CP, firmware state machine, source viewer, iteration timeline and a pre-flight checklist.

## Run locally
It's a static site, so no build step is needed:
```sh
python3 -m http.server 8000
```
Then open http://localhost:8000. three.js loads from the jsDelivr CDN.

## Notes
The sandbox and ejection animation are teaching models. Flight numbers come from EasyTVC Studio's 6-DOF sim and OpenRocket. Pyro outputs remain compiled out in the firmware until bench-tested.
