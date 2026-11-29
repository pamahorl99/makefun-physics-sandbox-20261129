// Tumbleworks: the world — bodies, joints, the star challenge, scoring,
// particles, bombs and the cannon. Knows the rules; knows nothing about
// the canvas or the pointer.

import { CELL, GRAVITY_MODES, GROUND_Y, MAT, MAX_BODIES, METER_PX, PALETTE, PH, PW, SCENES, STAR_SPOTS, VIEW, WORLD } from './config.js';
import { localToWorld, makeBox, makeCircle, makeJoint, nearestLocal, wakeBody } from './physics.js';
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
    // The element layer: a cellular grid under the rigid bodies, a solid
    // mask baked from the static geometry, and the live attachments.
    cells: new Uint8Array(PW * PH), cellLife: new Uint8Array(PW * PH),
    solidMask: new Uint8Array(PW * PH), bodyCells: new Map(),
    rockets: [], magnet: { x: 0, y: 0, on: false },
    sceneIndex: 0, sceneStatics: [], frame: 0,
  };
  buildStatic(world);
  refreshSolidMask(world);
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

/** Is the world point inside body `b` (rotation-aware)? */
export function pointInBody(b, x, y) {
  const dx = x - b.x, dy = y - b.y;
  if (b.shape === 'circle') return dx * dx + dy * dy <= b.r * b.r;
  const c = Math.cos(-b.angle), s = Math.sin(-b.angle);
  const lx = dx * c - dy * s, ly = dx * s + dy * c;
  return Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2;
}

/** Bake the static geometry into the element grid's solid mask. */
export function refreshSolidMask(world) {
  const mask = world.solidMask;
  mask.fill(0);
  for (const b of world.bodies) {
    if (!b.static || b.dead) continue;
    const rad = b.shape === 'circle' ? b.r : Math.hypot(b.w, b.h) / 2;
    const x0 = Math.max(0, Math.floor((b.x - rad) / CELL)), x1 = Math.min(PW - 1, Math.floor((b.x + rad) / CELL));
    const y0 = Math.max(0, Math.floor((b.y - rad) / CELL)), y1 = Math.min(PH - 1, Math.floor((b.y + rad) / CELL));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (pointInBody(b, cx * CELL + CELL / 2, cy * CELL + CELL / 2)) mask[cy * PW + cx] = 1;
      }
    }
  }
}

/** Fill a disc of the element grid around (x, y) with a material. */
export function pourMaterial(world, x, y, mat, radiusPx = 12, density = 0.75) {
  const r = Math.max(1, Math.round(radiusPx / CELL));
  const cx0 = Math.floor(x / CELL), cy0 = Math.floor(y / CELL);
  for (let cy = cy0 - r; cy <= cy0 + r; cy++) {
    for (let cx = cx0 - r; cx <= cx0 + r; cx++) {
      if (cx < 0 || cy < 0 || cx >= PW || cy >= PH) continue;
      if ((cx - cx0) ** 2 + (cy - cy0) ** 2 > r * r) continue;
      const i = cy * PW + cx;
      if (world.cells[i] !== 0 || world.solidMask[i]) continue;
      if (world.rng() > density) continue;
      world.cells[i] = mat;
      world.cellLife[i] = mat === MAT.FIRE ? 26 + Math.floor(world.rng() * 44)
        : mat === MAT.SMOKE ? 50 + Math.floor(world.rng() * 50)
        : mat === MAT.STEAM ? 36 + Math.floor(world.rng() * 36) : 0;
    }
  }
}

function stepParticles(world) {
  const { cells, cellLife, solidMask, rng } = world;
  // Where the dynamic bodies are, in cell terms: elements stop at them,
  // water buoys them, fire burns the wooden ones.
  const bodyCells = new Map();
  for (const b of world.bodies) {
    if (b.dead || b.static) continue;
    const rad = b.shape === 'circle' ? b.r : Math.hypot(b.w, b.h) / 2;
    const x0 = Math.max(0, Math.floor((b.x - rad) / CELL)), x1 = Math.min(PW - 1, Math.floor((b.x + rad) / CELL));
    const y0 = Math.max(0, Math.floor((b.y - rad) / CELL)), y1 = Math.min(PH - 1, Math.floor((b.y + rad) / CELL));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (pointInBody(b, cx * CELL + CELL / 2, cy * CELL + CELL / 2)) bodyCells.set(cy * PW + cx, b);
      }
    }
  }
  world.bodyCells = bodyCells;
  const free = (cx, cy) => {
    if (cx < 0 || cy < 0 || cx >= PW || cy >= PH) return false;
    const i = cy * PW + cx;
    return cells[i] === 0 && !solidMask[i] && !bodyCells.has(i);
  };
  const move = (from, to) => { cells[to] = cells[from]; cellLife[to] = cellLife[from]; cells[from] = 0; cellLife[from] = 0; };
  const swap = (a, b) => {
    const m = cells[a], l = cellLife[a];
    cells[a] = cells[b]; cellLife[a] = cellLife[b]; cells[b] = m; cellLife[b] = l;
  };
  // Falling materials, bottom-up so each cell moves once per step.
  for (let cy = PH - 1; cy >= 0; cy--) {
    const ltr = (cy + world.frame) % 2 === 0;
    for (let k = 0; k < PW; k++) {
      const cx = ltr ? k : PW - 1 - k;
      const i = cy * PW + cx;
      const m = cells[i];
      if (m === MAT.SAND) {
        if (cy + 1 >= PH) continue;
        const below = i + PW;
        if (free(cx, cy + 1)) { move(i, below); continue; }
        if (cells[below] === MAT.WATER && !solidMask[below] && !bodyCells.has(below)) { swap(i, below); continue; }
        const d = rng() < 0.5 ? 1 : -1;
        if (free(cx + d, cy + 1)) move(i, below + d);
        else if (cells[below + d] === MAT.WATER && cx + d >= 0 && cx + d < PW && !solidMask[below + d] && !bodyCells.has(below + d)) swap(i, below + d);
      } else if (m === MAT.WATER) {
        if (cy + 1 < PH) {
          if (free(cx, cy + 1)) { move(i, i + PW); continue; }
          const d = rng() < 0.5 ? 1 : -1;
          if (free(cx + d, cy + 1)) { move(i, i + PW + d); continue; }
          if (free(cx - d, cy + 1)) { move(i, i + PW - d); continue; }
        }
        // Flow sideways along the surface, a few cells per step.
        const d = rng() < 0.5 ? 1 : -1;
        let target = 0;
        for (let s = 1; s <= 3; s++) {
          if (!free(cx + d * s, cy)) break;
          if (free(cx + d * s, cy + 1)) break;
          target = s;
        }
        if (target) move(i, i + d * target);
      }
    }
  }
  // Rising materials, top-down.
  for (let cy = 0; cy < PH; cy++) {
    for (let cx = 0; cx < PW; cx++) {
      const i = cy * PW + cx;
      const m = cells[i];
      if (m === MAT.FIRE) {
        if (cy > 0 && cells[i - PW] === MAT.WATER) {
          cells[i - PW] = MAT.STEAM; cellLife[i - PW] = 44;
          cells[i] = 0; cellLife[i] = 0; continue;
        }
        cellLife[i]--;
        if (cellLife[i] <= 0) {
          if (rng() < 0.22) { cells[i] = MAT.SMOKE; cellLife[i] = 46 + Math.floor(rng() * 40); }
          else { cells[i] = 0; cellLife[i] = 0; }
          continue;
        }
        if (cy > 0 && rng() < 0.6) {
          const d = rng() < 0.4 ? (rng() < 0.5 ? 1 : -1) : 0;
          if (free(cx + d, cy - 1)) move(i, i - PW + d);
        }
      } else if (m === MAT.SMOKE || m === MAT.STEAM) {
        cellLife[i]--;
        if (cellLife[i] <= 0) { cells[i] = 0; cellLife[i] = 0; continue; }
        if (cy > 0 && free(cx, cy - 1) && rng() < 0.7) {
          move(i, i - PW);
        } else if (cy > 0 && rng() < 0.3) {
          const d = rng() < 0.5 ? 1 : -1;
          if (free(cx + d, cy - 1)) move(i, i - PW + d);
        }
      }
    }
  }
}

/** Element-body interactions, rockets and the magnet: run once per step. */
function updateInteractions(world, dt) {
  const { cells } = world;
  const g = GRAVITY_MODES[world.gravityIndex].g;
  let anyDied = false;
  const toDetonate = [];
  for (const b of world.bodies) {
    if (b.dead || b.static) continue;
    const rad = b.shape === 'circle' ? b.r : Math.hypot(b.w, b.h) / 2;
    // One cell of slack: flames licking a body's surface count as touching it.
    const x0 = Math.max(0, Math.floor((b.x - rad) / CELL) - 1), x1 = Math.min(PW - 1, Math.floor((b.x + rad) / CELL) + 1);
    const y0 = Math.max(0, Math.floor((b.y - rad) / CELL) - 1), y1 = Math.min(PH - 1, Math.floor((b.y + rad) / CELL) + 1);
    let waterCells = 0, fireCells = 0, total = 0;
    for (let cy = y0; cy <= y1; cy += 1) {
      for (let cx = x0; cx <= x1; cx += 1) {
        if (!pointInBody(b, cx * CELL + CELL / 2, cy * CELL + CELL / 2)) continue;
        total++;
        const m = cells[cy * PW + cx];
        if (m === MAT.WATER) waterCells++;
        else if (m === MAT.FIRE) fireCells++;
      }
    }
    const frac = total > 0 ? waterCells / total : 0;
    // Buoyancy: a body sitting in water is pushed up and dragged.
    if (frac > 0.1 && g > 0) {
      wakeBody(b);
      if (!b.userData) b.userData = {};
      if (!b.userData.wet && b.vy > 280) burst(world, b.x, b.y - rad * 0.4, '#bcd8ff', 10, 170);
      b.userData.wet = true;
      b.vy -= g * 1.9 * frac * dt;
      const drag = Math.max(0, 1 - 2.4 * dt * frac);
      b.vx *= drag; b.av *= Math.max(0, 1 - 3 * dt * frac);
      b.vy *= Math.max(0, 1 - 1.1 * dt * frac);
    } else if (frac < 0.02 && b.userData) {
      b.userData.wet = false;
    }
    // Fire: wooden kinds catch, char, and finally burn away.
    const flammable = b.kind === 'box' || b.kind === 'beam' || b.kind === 'rope';
    if (flammable) {
      if (!b.userData) b.userData = {};
      let burn = b.userData.burn ?? 0;
      if (fireCells > 0) burn = Math.min(1, burn + dt * (0.22 + fireCells * 0.03));
      if (waterCells > 2) burn = Math.max(0, burn - dt * 1.6);
      if (burn > 0.35) {
        wakeBody(b);
        if (world.rng() < 0.5) {
          // Flames overlap the body's top, so the fire feeds the burn
          // that feeds the fire until the wood is gone.
          pourMaterial(world, b.x + range(world.rng, -rad, rad) * 0.5, b.y - rad * 0.25, MAT.FIRE, 7, 0.5);
        }
        if (world.rng() < 0.2) pourMaterial(world, b.x, b.y - rad, MAT.SMOKE, 5, 0.5);
      }
      if (burn >= 1) {
        b.dead = true; anyDied = true;
        burst(world, b.x, b.y, '#fb8500', 20, 260);
        burst(world, b.x, b.y, '#5a5a5a', 8, 140);
        floatText(world, b.x, b.y - 24, 'BURNED!', '#fb8500');
        continue;
      }
      b.userData.burn = burn;
    }
    // A bomb in flames lights its fuse.
    if (b.kind === 'bomb' && b.userData && !b.userData.lit && fireCells > 0) {
      b.userData.lit = true;
      b.userData.fuse = 0.55;
    }
    if (b.kind === 'bomb' && b.userData && b.userData.lit) {
      b.userData.fuse -= dt;
      if (world.rng() < 0.4) pourMaterial(world, b.x + 10, b.y - b.r - 6, MAT.FIRE, 4, 0.6);
      if (b.userData.fuse <= 0) toDetonate.push(b);
    }
    // The magnet pulls every loose body toward its point.
    if (world.magnet.on) {
      const dx = world.magnet.x - b.x, dy = world.magnet.y - b.y;
      const d = Math.hypot(dx, dy);
      if (d < 215 && d > 6) {
        wakeBody(b);
        const pull = (1 - d / 215) * 3300 + 320;
        b.vx += (dx / d) * pull * dt;
        b.vy += (dy / d) * pull * dt;
      }
    }
  }
  for (const bomb of toDetonate) detonate(world, bomb);
  // Rockets: thrust along the body's own up, flame out the tail.
  const dropRocket = (i) => {
    const [r] = world.rockets.splice(i, 1);
    if (r.body.userData && !world.rockets.some((o) => o.body === r.body)) delete r.body.userData.noSleep;
  };
  for (let i = world.rockets.length - 1; i >= 0; i--) {
    const r = world.rockets[i];
    if (r.body.dead || r.body.static) { dropRocket(i); continue; }
    r.t -= dt;
    if (r.t <= 0) { dropRocket(i); continue; }
    const b = r.body;
    wakeBody(b);
    const dirX = Math.sin(b.angle), dirY = -Math.cos(b.angle);
    const tail = localToWorld(b, r.lx, r.ly);
    const jx = dirX * 1950 * b.mass * dt, jy = dirY * 1950 * b.mass * dt;
    b.vx += jx * b.invMass; b.vy += jy * b.invMass;
    // No tail torque: an unguided tail rocket only tumbles its body, which
    // reads as a bug. Strong angular damping keeps the lift clean instead.
    b.av *= Math.max(0, 1 - 6 * dt);
    pourMaterial(world, tail.x - dirX * 8, tail.y - dirY * 8, MAT.FIRE, 6, 0.65);
    if (world.rng() < 0.35) burst(world, tail.x, tail.y, '#ffb703', 2, 110);
  }
  if (anyDied) prune(world);
}

/** Strap a rocket to a body (at most 3): it thrusts along the body's up. */
export function spawnRocket(world, body) {
  if (!body || body.dead || body.static) return false;
  if (world.rockets.filter((r) => r.body === body).length >= 3) return false;
  const ly = body.shape === 'circle' ? body.r : body.h / 2;
  world.rockets.push({ body, lx: 0, ly, t: 3.2 });
  if (!body.userData) body.userData = {};
  body.userData.noSleep = true;
  wakeBody(body);
  burst(world, body.x, body.y + ly, '#ffb703', 8, 130);
  return true;
}

/** Demo scenes: ready-made builds that show off the sandbox. */
export function loadScene(world, index) {
  const scene = SCENES[index] ?? SCENES[0];
  if (scene.id === 'starter') {
    resetWorld(world, world.seed);
    world.sceneIndex = index;
    return;
  }
  for (const b of world.sceneStatics) b.dead = true;
  world.sceneStatics = [];
  prune(world);
  clearDynamic(world);
  world.sceneIndex = index;
  if (scene.id === 'castle') {
    // Tower spots chosen to clear the fixed ramp (x 192..408) and the star
    // platforms: spawning inside a static makes the solver shove the tower.
    buildTower(world, 630, 5);
    buildTower(world, 1170, 5);
    spawnBeam(world, 630, GROUND_Y - 252, 1170, GROUND_Y - 252);
    spawnBall(world, 900, 180);
    spawnWheel(world, 900, GROUND_Y - 30);
  } else if (scene.id === 'pyramid') {
    const boxW = 66, boxH = 40;
    for (let row = 0; row < 6; row++) {
      const count = 6 - row;
      const y = GROUND_Y - boxH / 2 - row * boxH;
      for (let i = 0; i < count; i++) {
        const b = makeBox(640 + (i - (count - 1) / 2) * (boxW + 2), y, boxW, boxH, 0, {
          kind: 'box', color: pick(world.rng, CRATE_COLORS),
        });
        b.born = world.time;
        world.bodies.push(b);
      }
    }
    spawnBall(world, 180, 480);
  } else if (scene.id === 'dominoes') {
    // The row starts right of the fixed ramp (x 192..408): dominoes that
    // spawn inside the ramp get ejected sideways before the ball arrives.
    // Spacing is tight (54 for 100-tall dominoes) so each falling domino
    // strikes the next at speed and wakes it, instead of draping over it
    // in a slow lean the sleep system would freeze mid-fall.
    for (let i = 0; i < 13; i++) {
      const b = makeBox(430 + i * 54, GROUND_Y - 50, 12, 100, 0, {
        kind: 'box', color: pick(world.rng, CRATE_COLORS), friction: 0.3,
      });
      b.born = world.time;
      world.bodies.push(b);
    }
    const ball = spawnBall(world, 352, GROUND_Y - 64);
    if (ball) ball.vx = 800;
  } else if (scene.id === 'bridge') {
    for (const px of [420, 860]) {
      const p = makeBox(px, 470, 260, 18, 0, { static: true, kind: 'platform', color: PALETTE.steel });
      world.bodies.push(p);
      world.sceneStatics.push(p);
    }
    spawnBox(world, 556, 439);
    spawnBox(world, 724, 439);
    spawnRope(world, 556, 462, 724, 462);
    spawnBox(world, 860, 420);
    spawnBox(world, 860, 378);
    spawnWheel(world, 360, 430);
  }
  refreshSolidMask(world);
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
  world.cells.fill(0);
  world.cellLife.fill(0);
  world.rockets = [];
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
  bomb.userData = { fuse: 0, lit: false };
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
    if (d < 280 && d > 1) {
      wakeBody(b);
      const power = (1 - d / 280) * 980;
      b.vx += (dx / d) * power;
      b.vy += (dy / d) * power - 130;
      b.av += (world.rng() - 0.5) * 8;
    }
    // The blast sets wooden things alight and lights other bombs' fuses.
    if (d < 180 && (b.kind === 'box' || b.kind === 'beam' || b.kind === 'rope')) {
      if (!b.userData) b.userData = {};
      b.userData.burn = Math.max(b.userData.burn ?? 0, 0.55);
    }
    if (d < 220 && b.kind === 'bomb' && b.userData && !b.userData.lit) {
      b.userData.lit = true;
      b.userData.fuse = 0.3;
    }
  }
  // A ring of real fire where the bomb went off.
  pourMaterial(world, bomb.x, bomb.y, MAT.FIRE, 52, 0.45);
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
  world.frame++;
  stepParticles(world);
  updateInteractions(world, dt);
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
