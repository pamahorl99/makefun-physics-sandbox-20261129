// Tumbleworks: the staged scenes behind ?shot=start|play|end&seed=N.
// Each one plays the real rules forward from a fresh world for a fixed
// number of steps, steered by a short scripted build, so the frame is what
// a real game looks like and the same seed always gives the same frame.

import { GRAVITY_MODES, MAT, PALETTE, STEP } from './config.js';
import { detonate, fireCannon, pourMaterial, refreshSolidMask, resetWorld, spawnBall, spawnBomb, spawnBox, spawnRocket, spawnRope, spawnWheel, updateScoring } from './world.js';
import { makeBox, stepPhysics } from './physics.js';

function run(world, seconds, act) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i++) {
    if (act) act(world, i * STEP);
    stepPhysics(world.bodies, world.joints, STEP, {
      gravity: GRAVITY_MODES[world.gravityIndex].g,
      wind: world.wind,
      drive: world.drive,
    });
    updateScoring(world, STEP);
  }
}

/** A scripted builder: the starter tower is already standing (resetWorld
 * builds it), so this adds a rope swing, a ball, a parked wheel, a water
 * basin and a corner wall for the sand pile. */
function buildShowpiece(world) {
  // A steel peg to hang the rope from, and a ball far left that rolls away
  // from the tower instead of into it.
  const peg = makeBox(300, 176, 44, 10, 0, { static: true, kind: 'platform', color: PALETTE.steel });
  world.bodies.push(peg);
  // Basin walls (the ground is its floor) and a corner wall on the right.
  world.bodies.push(makeBox(168, 618, 14, 60, 0, { static: true, kind: 'platform', color: PALETTE.steel }));
  world.bodies.push(makeBox(292, 618, 14, 60, 0, { static: true, kind: 'platform', color: PALETTE.steel }));
  world.bodies.push(makeBox(1216, 604, 16, 88, 0, { static: true, kind: 'platform', color: PALETTE.steel }));
  refreshSolidMask(world);
  spawnRope(world, 300, 180, 300, 330);
  spawnBall(world, 180, 540);
  spawnWheel(world, 420, 600);
}

/**
 * Set `world` to the named scene and return the screen to draw over it.
 * start: title over a fresh showpiece. play: mid-collapse, bomb going off.
 * end: challenge complete, stars down, debris settling.
 */
export function stageShot(name, world, seed) {
  resetWorld(world, seed);
  if (name === 'play') {
    buildShowpiece(world);
    // Capture half a second after the bomb goes off: debris still mid-air,
    // the basin full, sand raining on the tower and its top beam alight.
    run(world, 12.5, (w, t) => {
      if (t < 2) pourMaterial(w, 230, 566, MAT.WATER, 14, 0.8);
      if (Math.abs(t - 3) < STEP / 2) spawnBall(w, 700, 120);
      if (Math.abs(t - 5) < STEP / 2) spawnBall(w, 560, 90);
      if (Math.abs(t - 7) < STEP / 2) fireCannon(w, 1010, 470);
      if (Math.abs(t - 9) < STEP / 2) fireCannon(w, 880, 250);
      if (t > 10.4 && t < 11.6) pourMaterial(w, 640, 110, MAT.SAND, 13, 0.85);
      if (t > 11.1 && t < 11.9) pourMaterial(w, 640, 420, MAT.FIRE, 13, 0.8);
      if (Math.abs(t - 11) < STEP / 2) {
        const bomb = spawnBomb(w, 640, 560);
        w.pendingBomb = bomb;
      }
      if (Math.abs(t - 12) < STEP / 2 && w.pendingBomb) detonate(w, w.pendingBomb);
    });
    return { screen: 'play', tool: 'bomb' };
  }
  if (name === 'lab') {
    buildShowpiece(world);
    // The elements showcase: a full basin with a crate afloat, a sand pile,
    // a rocket lifting a crate, a bonfire of crates and the magnet waking.
    run(world, 7, (w, t) => {
      if (t < 2.2) pourMaterial(w, 230, 566, MAT.WATER, 14, 0.8);
      if (t > 0.4 && t < 3.0) pourMaterial(w, 1155, 160, MAT.SAND, 13, 0.85);
      if (Math.abs(t - 0.5) < STEP / 2) {
        spawnBox(w, 990, 626);
        spawnBox(w, 990, 584);
      }
      if (Math.abs(t - 1) < STEP / 2) w.labCrate = spawnBox(w, 500, 618);
      if (Math.abs(t - 1.4) < STEP / 2) pourMaterial(w, 230, 560, MAT.WATER, 10, 0.8);
      if (Math.abs(t - 1.8) < STEP / 2 && w.labCrate) spawnRocket(w, w.labCrate);
      if (Math.abs(t - 2.2) < STEP / 2) {
        const floater = spawnBox(w, 230, 560);
        if (floater) floater.vy = 60;
      }
      if (t > 2.8 && t < 3.8) pourMaterial(w, 990, 520, MAT.FIRE, 12, 0.8);
      if (t > 5.2) { w.magnet.on = true; w.magnet.x = 620; w.magnet.y = 290; }
    });
    return { screen: 'play', tool: 'water' };
  }
  if (name === 'end') {
    buildShowpiece(world);
    // Bomb the tower first to open the cannon's lane, then shell every star.
    // These are aim points, not star positions: the (1120, 330) star's flat
    // arc clips the (880, 280) platform, so its shots aim high and drop in.
    const targets = [[1010, 470], [1120, 270], [880, 250], [790, 510], [480, 490]];
    run(world, 60, (w, t) => {
      if (Math.abs(t - 1) < STEP / 2) {
        const bomb = spawnBomb(w, 640, 560);
        w.pendingBomb = bomb;
      }
      if (Math.abs(t - 2) < STEP / 2 && w.pendingBomb) detonate(w, w.pendingBomb);
      for (let i = 0; i < targets.length; i++) {
        if (Math.abs(t - (4 + i * 2)) < STEP / 2) fireCannon(w, targets[i][0], targets[i][1]);
        if (Math.abs(t - (20 + i * 3)) < STEP / 2) fireCannon(w, targets[i][0], targets[i][1]);
      }
      if (Math.abs(t - 40) < STEP / 2) fireCannon(w, 1010, 470);
      if (Math.abs(t - 44) < STEP / 2) fireCannon(w, 1120, 270);
    });
    return { screen: world.challengeDone ? 'over' : 'play', tool: 'cannon' };
  }
  // start (default): title screen over a fresh, tidy showpiece, the basin
  // filled and a sand pile poured in the corner.
  buildShowpiece(world);
  run(world, 4, (w, t) => {
    if (t > 0.2 && t < 1.8) pourMaterial(w, 230, 566, MAT.WATER, 14, 0.8);
    if (t > 0.6 && t < 2.8) pourMaterial(w, 1155, 160, MAT.SAND, 13, 0.85);
  });
  return { screen: 'title', tool: 'beam' };
}
