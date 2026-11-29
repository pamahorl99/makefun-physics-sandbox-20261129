// Tumbleworks: the staged scenes behind ?shot=start|play|end&seed=N.
// Each one plays the real rules forward from a fresh world for a fixed
// number of steps, steered by a short scripted build, so the frame is what
// a real game looks like and the same seed always gives the same frame.

import { GRAVITY_MODES, PALETTE, STEP } from './config.js';
import { detonate, fireCannon, resetWorld, spawnBall, spawnBomb, spawnRope, spawnWheel, updateScoring } from './world.js';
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
 * builds it), so this only adds a rope swing, a ball and a parked wheel. */
function buildShowpiece(world) {
  // A steel peg to hang the rope from, and a ball far left that rolls away
  // from the tower instead of into it.
  const peg = makeBox(300, 176, 44, 10, 0, { static: true, kind: 'platform', color: PALETTE.steel });
  world.bodies.push(peg);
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
    // Capture half a second after the bomb goes off: debris still mid-air.
    run(world, 12.5, (w, t) => {
      if (Math.abs(t - 3) < STEP / 2) spawnBall(w, 700, 120);
      if (Math.abs(t - 5) < STEP / 2) spawnBall(w, 560, 90);
      if (Math.abs(t - 7) < STEP / 2) fireCannon(w, 1010, 470);
      if (Math.abs(t - 9) < STEP / 2) fireCannon(w, 880, 250);
      if (Math.abs(t - 11) < STEP / 2) {
        const bomb = spawnBomb(w, 640, 560);
        w.pendingBomb = bomb;
      }
      if (Math.abs(t - 12) < STEP / 2 && w.pendingBomb) detonate(w, w.pendingBomb);
    });
    return { screen: 'play', tool: 'bomb' };
  }
  if (name === 'end') {
    buildShowpiece(world);
    // Bomb the tower first to open the cannon's lane, then shell every star.
    const targets = [[1010, 470], [1120, 330], [880, 250], [790, 510], [480, 490]];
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
      if (Math.abs(t - 44) < STEP / 2) fireCannon(w, 1120, 330);
    });
    return { screen: world.challengeDone ? 'over' : 'play', tool: 'cannon' };
  }
  // start (default): title screen over a fresh, tidy showpiece.
  buildShowpiece(world);
  run(world, 4);
  return { screen: 'title', tool: 'beam' };
}
