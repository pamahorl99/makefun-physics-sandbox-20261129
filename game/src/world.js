// Tumbleworks: the world — bodies, joints, the star challenge, scoring,
// particles, bombs and the cannon. Knows the rules; knows nothing about
// the canvas or the pointer.

import { GROUND_Y, MAX_BODIES, METER_PX, PALETTE, STAR_SPOTS, VIEW, WORLD } from './config.js';
import { makeBox, makeCircle, makeJoint, nearestLocal } from './physics.js';
import { makeRng, pick, range } from './random.js';

export const CANNON = { x: 96, y: GROUND_Y - 34, angle: -0.5 };

const BALL_COLORS = ['#e4572e', '#3e92cc', '#7fb069', '#f2a541', '#9b5de5'];
const CRATE_COLORS = ['#d9a441', '#c98f4e', '#b98a3e'];

export function createWorld(seed = 1) {
  const rng = makeRng(seed);
  const world = {
    seed, rng, time: 0, bodies: [], joints: [], particles: [], floats: [],
    score: 0, starsGot: 0, bestHeight: 0, shotsFired: 0, bombsUsed: 0,
    challengeDone: false, challengeTime: 0, shake: 0,
    gravityIndex: 0, wind: 0, windOn: false, drive: false, driveDir: 1,
    cannonCooldown: 0, banner: null, bannerAt: 0,
    stars: STAR_SPOTS.map((s) => ({ ...s, got: false, body: null })),
  };
  buildStatic(world);
  buildStarterTower(world);
  return world;
}

function buildStatic(world) {
  const { bodies } = world;
  bodies.push(makeBox(VIEW.width / 2, GROUND_Y + 36, VIEW.width + 200, 72, 0, { static: true, kind: 'ground', color: PALETTE.ground }));
  bodies.push(makeBox(WORLD.left - 12, VIEW.height / 2, 24, VIEW.height, 0, { static: true, kind: 'wall' }));
  bodies.push(makeBox(WORLD.right + 12, VIEW.height / 2, 24, VIEW.height, 0, { static: true, kind: 'wall' }));
  // Star platforms.
  for (const s of world.stars) {
    if (s.platform) {
      bodies.push(makeBox(s.platform.x, s.platform.y, s.platform.w, s.platform.h, 0, {
        static: true, kind: 'platform', color: PALETTE.steel,
      }));
    }
  }
  // A sloped ramp on the left for rolling fun.
  bodies.push(makeBox(300, 560, 220, 16, -0.28, { static: true, kind: 'platform', color: PALETTE.steel }));
  // Stars: small golden boxes the player must knock off their perch.
  for (const s of world.stars) {
    const body = makeBox(s.x, s.y, 34, 34, 0, {
      kind: 'star', color: PALETTE.star, restitution: 0.3, density: 0.6,
    });
    body.userData = { star: s };
    s.body = body; s.homeX = s.x; s.homeY = s.y;
    bodies.push(body);
  }
}

/** A ready-made tower in the middle so the sandbox opens mid-play, not empty. */
function buildStarterTower(world) {
  buildTower(world, 640, 4);
  // A couple of balls and a wheel parked nearby.
  world.bodies.push(makeCircle(470, GROUND_Y - 24, 24, { kind: 'ball', color: '#3e92cc' }));
  world.bodies.push(makeCircle(820, GROUND_Y - 24, 24, { kind: 'ball', color: '#7fb069' }));
  world.bodies.push(makeCircle(880, GROUND_Y - 30, 30, { kind: 'wheel', color: PALETTE.wheel, friction: 0.9 }));
}

/**
 * A tower of crates and beams with exact-touching geometry (no overlaps at
 * spawn, so it settles instead of popping apart), its beams welded to the
 * crates above and below so the structure stands until a bomb or cannon
 * breaks its joints.
 */
export function buildTower(world, cx, rows) {
  const boxW = 72, boxH = 40, beamH = 12, pitch = boxH + beamH;
  let beamBelow = null;
  for (let row = 0; row < rows; row++) {
    const y = GROUND_Y - boxH / 2 - row * pitch;
    const boxes = [];
    for (const dx of [-38, 38]) {
      const b = makeBox(cx + dx, y, boxW, boxH, 0, {
        kind: 'box', color: pick(world.rng, CRATE_COLORS),
      });
      b.born = world.time;
      world.bodies.push(b);
      boxes.push(b);
      if (beamBelow) {
        const side = dx < 0 ? -1 : 1;
        world.joints.push(makeJoint(beamBelow, b, side * 38, -beamH / 2, 0, boxH / 2, { breakStretch: 14, kind: 'weld' }));
      }
    }
    if (row < rows - 1) {
      const beamY = y - boxH / 2 - beamH / 2;
      const beam = makeBox(cx, beamY, 152, beamH, 0, {
        kind: 'beam', color: PALETTE.wood, density: 0.7, friction: 0.7,
      });
      beam.born = world.time;
      world.bodies.push(beam);
      for (const b of boxes) {
        const side = b.x < cx ? -1 : 1;
        world.joints.push(makeJoint(beam, b, side * 38, beamH / 2, 0, -boxH / 2, { breakStretch: 14, kind: 'weld' }));
      }
      beamBelow = beam;
    }
  }
}

export function resetWorld(world, seed = 1) {
  const fresh = createWorld(seed);
  Object.assign(world, fresh);
}

export function clearDynamic(world) {
  for (const b of world.bodies) {
    if (!b.static) b.dead = true;
  }
  for (const j of world.joints) j.dead = true;
  world.particles = [];
  world.stars.forEach((s) => { s.got = false; s.body = null; });
  for (const s of world.stars) {
    const body = makeBox(s.x, s.y, 34, 34, 0, { kind: 'star', color: PALETTE.star, restitution: 0.3, density: 0.6 });
    body.userData = { star: s };
    s.body = body;
    world.bodies.push(body);
  }
  world.score = 0; world.starsGot = 0; world.challengeDone = false; world.challengeTime = 0;
  world.banner = null;
}

function prune(world) {
  const dyn = world.bodies.filter((b) => !b.static && !b.dead);
  if (dyn.length > MAX_BODIES) {
    dyn.sort((a, b) => a.born - b.born);
    for (let i = 0; i < dyn.length - MAX_BODIES; i++) dyn[i].dead = true;
  }
  world.bodies = world.bodies.filter((b) => !b.dead);
  world.joints = world.joints.filter((j) => !j.dead && !j.a.dead && !j.b.dead);
}

function addBody(world, body) {
  body.born = world.time;
  world.bodies.push(body);
  prune(world);
  return body;
}

export function spawnBall(world, x, y) {
  const r = range(world.rng, 16, 26);
  return addBody(world, makeCircle(x, y, r, {
    kind: 'ball', color: pick(world.rng, BALL_COLORS),
  }));
}

export function spawnBox(world, x, y) {
  const s = range(world.rng, 34, 52);
  return addBody(world, makeBox(x, y, s, s, range(world.rng, -0.15, 0.15), {
    kind: 'box', color: pick(world.rng, CRATE_COLORS),
  }));
}

export function spawnWheel(world, x, y) {
  return addBody(world, makeCircle(x, y, 30, {
    kind: 'wheel', color: PALETTE.wheel, friction: 0.9, restitution: 0.25,
  }));
}

export function spawnBomb(world, x, y) {
  const bomb = addBody(world, makeCircle(x, y, 18, {
    kind: 'bomb', color: PALETTE.bomb, restitution: 0.2, density: 0.8,
  }));
  bomb.userData = { fuse: 0 };
  return bomb;
}

/** The dynamic body whose (slightly expanded) bounds contain (x, y). */
export function bodyNearPoint(world, x, y, exclude = null) {
  for (const b of world.bodies) {
    if (b.dead || b.static || b === exclude) continue;
    const hw = b.shape === 'circle' ? b.r : Math.max(b.w, b.h) / 2;
    const m = 16;
    if (Math.abs(x - b.x) < hw + m && Math.abs(y - b.y) < hw + m) return b;
  }
  return null;
}

export function spawnBeam(world, x1, y1, x2, y2) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 24) return null;
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const beam = addBody(world, makeBox(cx, cy, len, 14, angle, {
    kind: 'beam', color: PALETTE.wood, density: 0.7, friction: 0.7,
  }));
  // Weld each end to whatever it touches, so beams snap into structures.
  for (const [ex, ey] of [[x1, y1], [x2, y2]]) {
    const other = bodyNearPoint(world, ex, ey, beam);
    if (other && !other.static) {
      const la = nearestLocal(beam, ex, ey);
      const lb = nearestLocal(other, ex, ey);
      world.joints.push(makeJoint(beam, other, la.x, la.y, lb.x, lb.y, { breakStretch: 14, kind: 'weld' }));
    }
  }
  return beam;
}

export function spawnRope(world, x1, y1, x2, y2) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 30) return null;
  const n = Math.max(3, Math.min(14, Math.round(len / 22)));
  let prev = null;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const link = addBody(world, makeCircle(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 7, {
      kind: 'rope', color: PALETTE.rope, density: 0.35, restitution: 0.1,
    }));
    if (prev) world.joints.push(makeJoint(prev, link, 0, 0, 0, 0, { breakStretch: 14, kind: 'rope' }));
    prev = link;
  }
  // Tie the ends to anything they touch.
  for (const [ex, ey, end] of [[x1, y1, world.bodies.find((b) => b.kind === 'rope' && !b.dead)], [x2, y2, prev]]) {
    const other = bodyNearPoint(world, ex, ey, end);
    if (other && end) {
      const la = nearestLocal(end, ex, ey);
      const lb = nearestLocal(other, ex, ey);
      world.joints.push(makeJoint(end, other, la.x, la.y, lb.x, lb.y, { breakStretch: 14, kind: 'rope' }));
    }
  }
  return prev;
}

/** Ballistic angle from the cannon to (tx, ty) at `speed`, or null. The low
 * (flat) arc is the default; `high` takes the lobbed arc, which clears
 * debris in the lane and drops onto the target from above. */
export function cannonSolution(fromX, fromY, tx, ty, speed, g, high = false) {
  const dx = tx - fromX, dy = ty - fromY;
  if (g <= 0 || Math.abs(dx) < 4) return Math.atan2(dy, dx);
  // Screen coords (y down): dy = dx*tan + (g dx^2 / 2v^2)(1 + tan^2).
  const disc = speed ** 4 - g * (g * dx * dx - 2 * dy * speed * speed);
  if (disc < 0) return null;
  const s = high ? -Math.sqrt(disc) : Math.sqrt(disc);
  return Math.atan((-speed * speed + s) / (g * dx));
}

export function fireCannon(world, tx, ty, opts = {}) {
  if (world.cannonCooldown > 0) return null;
  world.cannonCooldown = 0.45;
  world.shotsFired++;
  const speed = 1400;
  const g = [1500, 550, 0, -900][world.gravityIndex] ?? 1500;
  let ang = cannonSolution(CANNON.x, CANNON.y, tx, ty, speed, g, opts.high);
  if (ang === null) ang = Math.atan2(ty - CANNON.y, tx - CANNON.x) - 0.5;
  const ball = addBody(world, makeCircle(
    CANNON.x + Math.cos(ang) * 44, CANNON.y + Math.sin(ang) * 44, 17,
    { kind: 'ball', color: '#f2a541', restitution: 0.6 },
  ));
  ball.vx = Math.cos(ang) * speed;
  ball.vy = Math.sin(ang) * speed;
  burst(world, ball.x, ball.y, '#f2a541', 8, 120);
  return ball;
}

export function detonate(world, bomb) {
  if (!bomb || bomb.dead) return;
  bomb.dead = true;
  world.bombsUsed++;
  world.shake = 14;
  burst(world, bomb.x, bomb.y, '#ffb703', 26, 340);
  burst(world, bomb.x, bomb.y, '#e4572e', 18, 260);
  burst(world, bomb.x, bomb.y, '#5a5a5a', 14, 180);
  for (const b of world.bodies) {
    if (b.static || b.dead || b === bomb) continue;
    const dx = b.x - bomb.x, dy = b.y - bomb.y;
    const d = Math.hypot(dx, dy);
    if (d < 260 && d > 1) {
      const power = (1 - d / 260) * 900;
      b.vx += (dx / d) * power;
      b.vy += (dy / d) * power - 120;
      b.av += (world.rng() - 0.5) * 8;
    }
  }
  for (const j of world.joints) {
    if (j.dead) continue;
    const d = Math.min(
      Math.hypot(j.a.x - bomb.x, j.a.y - bomb.y),
      Math.hypot(j.b.x - bomb.x, j.b.y - bomb.y),
    );
    if (d < 200) j.dead = true;
  }
}

export function bodyAt(world, x, y, exclude = null) {
  let best = null, bestD = 26;
  for (const b of world.bodies) {
    if (b.dead || b.static || b === exclude) continue;
    const dx = x - b.x, dy = y - b.y;
    const d = Math.hypot(dx, dy);
    const reach = b.shape === 'circle' ? b.r + 12 : Math.max(b.w, b.h) / 2 + 8;
    if (d < reach && d < bestD + reach * 0.4) { best = b; bestD = d; }
  }
  return best;
}

export function eraseAt(world, x, y, radius = 30) {
  let removed = 0;
  for (const b of world.bodies) {
    if (b.dead || b.static || b.kind === 'star' || b.kind === 'rope') continue;
    if (Math.hypot(b.x - x, b.y - y) < radius + Math.max(b.w, b.h) / 2) {
      b.dead = true;
      removed++;
      burst(world, b.x, b.y, '#cbb98a', 4, 60);
    }
  }
  return removed;
}

export function burst(world, x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = world.rng() * Math.PI * 2;
    const s = range(world.rng, speed * 0.3, speed);
    world.particles.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60,
      life: range(world.rng, 0.35, 0.8), maxLife: 0.8, color,
      size: range(world.rng, 2, 5),
    });
  }
}

export function floatText(world, x, y, text, color = '#fff') {
  world.floats.push({ x, y, text, color, life: 1.4 });
}

export function showBanner(world, title, sub) {
  world.banner = { title, sub };
  world.bannerAt = world.time;
}

/** Score checks run every step: stars knocked off, tower height, challenge end. */
export function updateScoring(world, dt) {
  world.time += dt;
  world.cannonCooldown = Math.max(0, world.cannonCooldown - dt);
  world.shake = Math.max(0, world.shake - dt * 30);
  if (world.windOn) world.wind = Math.sin(world.time * 0.4) * 160;
  else world.wind = 0;

  let top = GROUND_Y;
  for (const b of world.bodies) {
    if (b.dead || b.static || b.kind === 'star' || b.kind === 'rope') continue;
    // Only parts that have sat still count as a tower: a ball at the top
    // of its arc is momentarily slow, but it is not built on anything.
    const speed = Math.hypot(b.vx, b.vy);
    b.restTime = speed < 80 ? (b.restTime ?? 0) + dt : 0;
    if ((b.restTime ?? 0) < 0.5) continue;
    const boundsTop = b.y - (b.shape === 'circle' ? b.r : Math.max(b.w, b.h) / 2);
    if (boundsTop < top) top = boundsTop;
  }
  const heightM = Math.max(0, (GROUND_Y - top) / METER_PX);
  if (heightM > world.bestHeight) world.bestHeight = heightM;

  for (const s of world.stars) {
    if (s.got || !s.body || s.body.dead) continue;
    const moved = Math.hypot(s.body.x - s.homeX, s.body.y - s.homeY);
    if (moved > 70 || s.body.y > GROUND_Y - 20) {
      s.got = true;
      world.starsGot++;
      world.score += 100;
      burst(world, s.body.x, s.body.y, PALETTE.star, 22, 260);
      floatText(world, s.body.x, s.body.y - 30, '+100  STAR!', PALETTE.star);
    }
  }
  if (!world.challengeDone && world.starsGot === world.stars.length) {
    world.challengeDone = true;
    world.challengeTime = world.time;
    world.score += 250;
    showBanner(world, 'CHALLENGE COMPLETE!', `All 5 stars down  •  Score ${world.score}  •  ${world.challengeTime.toFixed(1)}s`);
    burst(world, 640, 300, PALETTE.star, 60, 420);
  }

  for (const p of world.particles) {
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vy += 500 * dt; p.vx *= 0.99;
  }
  world.particles = world.particles.filter((p) => p.life > 0);
  for (const f of world.floats) { f.life -= dt; f.y -= 34 * dt; }
  world.floats = world.floats.filter((f) => f.life > 0);
}
