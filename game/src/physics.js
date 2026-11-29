// Tumbleworks: a small 2D rigid-body engine, written for this game.
// Circles and oriented boxes, gravity, SAT collision, impulse + friction,
// pin joints (ropes, welds) that snap under strain, and a grab spring.
// Fixed-step, deterministic: the only randomness comes from the caller.

export const SHAPE_CIRCLE = 'circle';
export const SHAPE_BOX = 'box';

let nextId = 1;

export function makeCircle(x, y, r, opts = {}) {
  const density = opts.density ?? 1;
  const mass = density * Math.PI * r * r * 0.004;
  return {
    id: nextId++, shape: SHAPE_CIRCLE, x, y, vx: 0, vy: 0,
    angle: 0, av: 0, r, w: r * 2, h: r * 2,
    mass, invMass: opts.static ? 0 : 1 / mass,
    invI: opts.static ? 0 : 2 / (mass * r * r),
    restitution: opts.restitution ?? 0.55, friction: opts.friction ?? 0.4,
    static: !!opts.static, kind: opts.kind ?? 'ball',
    color: opts.color ?? '#e4572e', dead: false, born: 0,
    asleep: false, sleepTime: 0,
    userData: opts.userData ?? null,
  };
}

export function makeBox(x, y, w, h, angle = 0, opts = {}) {
  const density = opts.density ?? 1;
  const mass = density * w * h * 0.004;
  return {
    id: nextId++, shape: SHAPE_BOX, x, y, vx: 0, vy: 0,
    angle, av: 0, w, h,
    mass, invMass: opts.static ? 0 : 1 / mass,
    invI: opts.static ? 0 : 12 / (mass * (w * w + h * h)),
    restitution: opts.restitution ?? 0.15, friction: opts.friction ?? 0.6,
    static: !!opts.static, kind: opts.kind ?? 'box',
    color: opts.color ?? '#d9a441', dead: false, born: 0,
    asleep: false, sleepTime: 0,
    userData: opts.userData ?? null,
  };
}

/** World-space corners of a box body. */
export function boxCorners(b) {
  const c = Math.cos(b.angle), s = Math.sin(b.angle);
  const hw = b.w / 2, hh = b.h / 2;
  return [
    { x: b.x + (-hw * c - -hh * s), y: b.y + (-hw * s + -hh * c) },
    { x: b.x + (hw * c - -hh * s), y: b.y + (hw * s + -hh * c) },
    { x: b.x + (hw * c - hh * s), y: b.y + (hw * s + hh * c) },
    { x: b.x + (-hw * c - hh * s), y: b.y + (-hw * s + hh * c) },
  ];
}

function bodyBounds(b) {
  if (b.shape === SHAPE_CIRCLE) return { minX: b.x - b.r, maxX: b.x + b.r, minY: b.y - b.r, maxY: b.y + b.r };
  const cs = boxCorners(b);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of cs) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY };
}

function overlap(a, b) {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

function cross(ax, ay, bx, by) { return ax * by - ay * bx; }

/**
 * A pin joint: keeps two anchor points (local to each body) together.
 * `breakStretch` (px of stretch) snaps it; Infinity never snaps.
 */
export function makeJoint(a, b, ax, ay, bx, by, opts = {}) {
  const wa = localToWorld(a, ax, ay);
  const wb = localToWorld(b, bx, by);
  const dx = wb.x - wa.x, dy = wb.y - wa.y;
  return {
    a, b, ax, ay, bx, by,
    rest: Math.hypot(dx, dy),
    breakStretch: opts.breakStretch ?? Infinity,
    strain: 0, dead: false, kind: opts.kind ?? 'pin',
  };
}

export function localToWorld(b, lx, ly) {
  if (b.shape === SHAPE_CIRCLE || b.angle === 0) return { x: b.x + lx, y: b.y + ly };
  const c = Math.cos(b.angle), s = Math.sin(b.angle);
  return { x: b.x + lx * c - ly * s, y: b.y + lx * s + ly * c };
}

function worldToLocal(b, wx, wy) {
  const dx = wx - b.x, dy = wy - b.y;
  if (b.shape === SHAPE_CIRCLE || b.angle === 0) return { x: dx, y: dy };
  const c = Math.cos(-b.angle), s = Math.sin(-b.angle);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

/** Find the world point on body `b` nearest to (x, y) and return its local coords. */
export function nearestLocal(b, x, y) {
  if (b.shape === SHAPE_CIRCLE) {
    const dx = x - b.x, dy = y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, b.r / d);
    return { x: dx * k, y: dy * k };
  }
  const l = worldToLocal(b, x, y);
  return {
    x: Math.max(-b.w / 2, Math.min(b.w / 2, l.x)),
    y: Math.max(-b.h / 2, Math.min(b.h / 2, l.y)),
  };
}

/** Velocity-level joint solve: zeroes the whole relative velocity of the two
 * anchor points (a pin constrains both axes, not just the separation axis),
 * so a welded tower does not slowly sag or shear apart. Solves the 2x2
 * effective-mass system for the impulse at the anchors.
 */
function solveJointVelocities(joints) {
  for (let iter = 0; iter < 3; iter++) {
    for (let k = 0; k < joints.length; k++) {
      const j = iter % 2 === 0 ? joints[k] : joints[joints.length - 1 - k];
      if (j.dead) continue;
      const a = j.a, b = j.b;
      if (a.dead || b.dead) continue;
      const wa = localToWorld(a, j.ax, j.ay);
      const wb = localToWorld(b, j.bx, j.by);
      const rax = wa.x - a.x, ray = wa.y - a.y;
      const rbx = wb.x - b.x, rby = wb.y - b.y;
      const vax = a.vx - a.av * ray, vay = a.vy + a.av * rax;
      const vbx = b.vx - b.av * rby, vby = b.vy + b.av * rbx;
      const rvx = vbx - vax, rvy = vby - vay;
      if (Math.abs(rvx) < 0.01 && Math.abs(rvy) < 0.01) continue;
      const invM = a.invMass + b.invMass;
      const k11 = invM + a.invI * ray * ray + b.invI * rby * rby;
      const k22 = invM + a.invI * rax * rax + b.invI * rbx * rbx;
      const k12 = -(a.invI * rax * ray + b.invI * rbx * rby);
      const det = k11 * k22 - k12 * k12;
      if (Math.abs(det) < 1e-9) continue;
      const jx = (-rvx * k22 + rvy * k12) / det;
      const jy = (rvx * k12 - rvy * k11) / det;
      a.vx -= jx * a.invMass; a.vy -= jy * a.invMass;
      a.av -= a.invI * cross(rax, ray, jx, jy);
      b.vx += jx * b.invMass; b.vy += jy * b.invMass;
      b.av += b.invI * cross(rbx, rby, jx, jy);
    }
  }
}

function solveJoints(joints) {
  for (let iter = 0; iter < 5; iter++) {
    // Alternate the sweep direction: a fixed order feeds a slow rotation
    // into a welded tower, the same way it did for contacts.
    for (let k = 0; k < joints.length; k++) {
      const j = iter % 2 === 0 ? joints[k] : joints[joints.length - 1 - k];
      if (j.dead) continue;
      const a = j.a, b = j.b;
      if (a.dead || b.dead) { j.dead = true; continue; }
      const wa = localToWorld(a, j.ax, j.ay);
      const wb = localToWorld(b, j.bx, j.by);
      let dx = wb.x - wa.x, dy = wb.y - wa.y;
      const dist = Math.hypot(dx, dy);
      const err = dist - j.rest;
      // Strain only counts while the joint is overstretched; it eases off
      // when the joint settles, so a tower's welds survive their own weight
      // but snap under a bomb or a cannonball.
      if (Math.abs(err) > j.breakStretch) {
        j.strain += Math.abs(err);
        if (j.strain > 60) j.dead = true;
      } else {
        j.strain = Math.max(0, j.strain - 2);
      }
      if (dist < 0.0001 || Math.abs(err) < 0.01) continue;
      const nx = dx / dist, ny = dy / dist;
      const rax = wa.x - a.x, ray = wa.y - a.y;
      const rbx = wb.x - b.x, rby = wb.y - b.y;
      const ka = a.invMass + a.invI * cross(rax, ray, nx, ny) ** 2;
      const kb = b.invMass + b.invI * cross(rbx, rby, nx, ny) ** 2;
      const keff = ka + kb;
      if (keff === 0) continue;
      const corr = err / keff;
      const cax = nx * corr * a.invMass, cay = ny * corr * a.invMass;
      const cbx = nx * corr * b.invMass, cby = ny * corr * b.invMass;
      a.x += cax; a.y += cay;
      a.angle += a.invI * cross(rax, ray, cax, cay);
      b.x -= cbx; b.y -= cby;
      b.angle -= b.invI * cross(rbx, rby, cbx, cby);
    }
  }
}

function collideCircleCircle(a, b, contacts) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const min = a.r + b.r;
  if (dist >= min || dist === 0) return;
  contacts.push({ a, b, nx: dx / dist, ny: dy / dist, pen: min - dist, px: (a.x + b.x) / 2, py: (a.y + b.y) / 2 });
}

function collideCircleBox(circle, box, contacts) {
  const l = worldToLocal(box, circle.x, circle.y);
  const cx = Math.max(-box.w / 2, Math.min(box.w / 2, l.x));
  const cy = Math.max(-box.h / 2, Math.min(box.h / 2, l.y));
  const inside = cx === l.x && cy === l.y;
  let nx, ny, pen, px, py;
  if (inside) {
    const dx = box.w / 2 - Math.abs(l.x), dy = box.h / 2 - Math.abs(l.y);
    const c = Math.cos(box.angle), s = Math.sin(box.angle);
    if (dx < dy) {
      nx = (l.x >= 0 ? 1 : -1) * c; ny = (l.x >= 0 ? 1 : -1) * s; pen = dx + circle.r;
    } else {
      nx = (l.y >= 0 ? 1 : -1) * -s; ny = (l.y >= 0 ? 1 : -1) * c; pen = dy + circle.r;
    }
    px = circle.x; py = circle.y;
  } else {
    const w = localToWorld(box, cx, cy);
    const dx = circle.x - w.x, dy = circle.y - w.y;
    const dist = Math.hypot(dx, dy);
    if (dist >= circle.r || dist === 0) return;
    nx = dx / dist; ny = dy / dist; pen = circle.r - dist; px = w.x; py = w.y;
  }
  // Normal must point from circle to box.
  const dot = (box.x - circle.x) * nx + (box.y - circle.y) * ny;
  if (dot < 0) { nx = -nx; ny = -ny; }
  contacts.push({ a: circle, b: box, nx, ny, pen, px, py });
}

function projectCorners(corners, ax, ay) {
  let min = Infinity, max = -Infinity;
  for (const p of corners) {
    const d = p.x * ax + p.y * ay;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return { min, max };
}

function collideBoxBox(a, b, contacts) {
  const ca = boxCorners(a), cb = boxCorners(b);
  const axes = [];
  for (const ang of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2]) {
    axes.push({ x: Math.cos(ang), y: Math.sin(ang) });
  }
  let bestPen = Infinity, bestAxis = null;
  for (const ax of axes) {
    const pa = projectCorners(ca, ax.x, ax.y);
    const pb = projectCorners(cb, ax.x, ax.y);
    const pen = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
    if (pen <= 0) return;
    if (pen < bestPen) { bestPen = pen; bestAxis = ax; }
  }
  let nx = bestAxis.x, ny = bestAxis.y;
  if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) { nx = -nx; ny = -ny; }
  // Two contact points, one at each end of the overlap face: a single point
  // lets a box pivot on its support like a seesaw, so a stacked tower
  // slowly topples; two points give the torque couple that holds it level.
  const ba = bodyBounds(a), bb = bodyBounds(b);
  const ix0 = Math.max(ba.minX, bb.minX), ix1 = Math.min(ba.maxX, bb.maxX);
  const iy0 = Math.max(ba.minY, bb.minY), iy1 = Math.min(ba.maxY, bb.maxY);
  const inset = (lo, hi) => Math.min(4, Math.max(0, (hi - lo) * 0.2));
  if (ix1 > ix0 && iy1 > iy0) {
    if (Math.abs(ny) >= Math.abs(nx)) {
      // Stacked: points left and right along the interface.
      const py = (iy0 + iy1) / 2;
      contacts.push({ a, b, nx, ny, pen: bestPen, px: ix0 + inset(ix0, ix1), py, idx: 0 });
      contacts.push({ a, b, nx, ny, pen: bestPen, px: ix1 - inset(ix0, ix1), py, idx: 1 });
    } else {
      // Side by side: points top and bottom along the interface.
      const px = (ix0 + ix1) / 2;
      contacts.push({ a, b, nx, ny, pen: bestPen, px, py: iy0 + inset(iy0, iy1), idx: 0 });
      contacts.push({ a, b, nx, ny, pen: bestPen, px, py: iy1 - inset(iy0, iy1), idx: 1 });
    }
  } else {
    // Degenerate overlap (corner touch): fall back to a single point.
    contacts.push({ a, b, nx, ny, pen: bestPen, px: (a.x + b.x) / 2, py: (a.y + b.y) / 2, idx: 0 });
  }
}

function applyImpulseAt(c, jx, jy) {
  const { a, b } = c;
  const rax = c.px - a.x, ray = c.py - a.y;
  const rbx = c.px - b.x, rby = c.py - b.y;
  a.vx -= jx * a.invMass; a.vy -= jy * a.invMass;
  a.av -= a.invI * cross(rax, ray, jx, jy);
  b.vx += jx * b.invMass; b.vy += jy * b.invMass;
  b.av += b.invI * cross(rbx, rby, jx, jy);
}

function anchorVelocity(b, px, py) {
  const rx = px - b.x, ry = py - b.y;
  return { x: b.vx - b.av * ry, y: b.vy + b.av * rx };
}

/** Accumulated impulses per body pair, so a resting stack re-uses last step's
 * support instead of rebuilding it from zero each step (the classic fix for
 * a stack that slowly sinks and topples under sequential impulses). */
const warmStarts = new Map();
function warmKey(a, b, idx = 0) {
  const base = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
  return idx ? `${base}#${idx}` : base;
}

function solveContacts(contacts, onImpact) {
  // How many contact points each pair holds, so the positional push is
  // split between them instead of applied twice.
  const pairCount = new Map();
  for (const c of contacts) {
    const key = warmKey(c.a, c.b);
    pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
  }
  // Warm start: re-apply last step's NORMAL impulse so resting contacts
  // start solved. Each contact point keeps its own stored impulse (keyed by
  // its index): sharing one stored impulse between two points doubles the
  // push and blows the stack apart. Friction is not carried over: a carried
  // tangential push is asymmetric between a beam's two supports and feeds a
  // slow rotation.
  for (const c of contacts) {
    const key = warmKey(c.a, c.b, c.idx ?? 0);
    const w = warmStarts.get(key);
    if (!w) { warmStarts.set(key, { jn: 0, jt: 0 }); continue; }
    if (w.jn !== 0) applyImpulseAt(c, c.nx * w.jn, c.ny * w.jn);
    w.jn = 0; w.jt = 0;
  }
  for (let iter = 0; iter < 10; iter++) {
    // Alternate the sweep direction each iteration: a fixed order lets the
    // first contact of a pair win every time, which feeds a slow rotation
    // into anything resting on two supports (a beam on two crates).
    for (let k = 0; k < contacts.length; k++) {
      const c = iter % 2 === 0 ? contacts[k] : contacts[contacts.length - 1 - k];
      const { a, b } = c;
      if (a.dead || b.dead) continue;
      const rax = c.px - a.x, ray = c.py - a.y;
      const rbx = c.px - b.x, rby = c.py - b.y;
      // Positional correction (split by inverse mass). Capped per step so a
      // deep overlap from a fast impact resolves over several steps instead
      // of teleporting a body out and flinging it.
      const totalInv = a.invMass + b.invMass;
      if (totalInv > 0 && iter === 0) {
        const push = Math.min(10, Math.max(0, c.pen - 0.5) * 0.8) / (pairCount.get(warmKey(a, b)) ?? 1);
        a.x -= c.nx * push * (a.invMass / totalInv); a.y -= c.ny * push * (a.invMass / totalInv);
        b.x += c.nx * push * (b.invMass / totalInv); b.y += c.ny * push * (b.invMass / totalInv);
      }
      const va = anchorVelocity(a, c.px, c.py);
      const vb = anchorVelocity(b, c.px, c.py);
      const rvx = vb.x - va.x, rvy = vb.y - va.y;
      const vn = rvx * c.nx + rvy * c.ny;
      const kn = totalInv
        + a.invI * cross(rax, ray, c.nx, c.ny) ** 2
        + b.invI * cross(rbx, rby, c.nx, c.ny) ** 2;
      if (kn === 0) continue;
      const w = warmStarts.get(warmKey(a, b, c.idx ?? 0));
      if (vn < 0) {
        // Restitution only for real impacts: a resting body re-accelerated
        // into its support by gravity each step must not bounce, or the
        // stack jitters, drifts and eventually topples.
        const rest = iter === 0 && -vn > 120 ? Math.min(a.restitution, b.restitution) : 0;
        const jn = -(1 + rest) * vn / kn;
        applyImpulseAt(c, c.nx * jn, c.ny * jn);
        // The stored push is capped at a few steps' worth of gravity support:
        // a resting stack's support fits under it, but a hard impact's
        // impulse does not carry over to launch the body a second time.
        if (w) {
          const supportCap = 3 * (1 / Math.max(totalInv, 1e-9)) * 25;
          w.jn = Math.min(supportCap, Math.max(0, w.jn + jn));
        }
        if (iter === 0 && onImpact && -vn > 260) onImpact(c, -vn);
        // Friction, from the relative velocity after the normal impulse.
        const va2 = anchorVelocity(a, c.px, c.py);
        const vb2 = anchorVelocity(b, c.px, c.py);
        const tx = -c.ny, ty = c.nx;
        const vt = (vb2.x - va2.x) * tx + (vb2.y - va2.y) * ty;
        const kt = totalInv
          + a.invI * cross(rax, ray, tx, ty) ** 2
          + b.invI * cross(rbx, rby, tx, ty) ** 2;
        const mu = Math.sqrt(a.friction * b.friction);
        let jt = kt === 0 ? 0 : -vt / kt;
        const maxF = mu * jn;
        jt = Math.max(-maxF, Math.min(maxF, jt));
        applyImpulseAt(c, tx * jt, ty * jt);
        if (w) w.jt += jt;
      }
    }
  }
  // Forget pairs that no longer touch, so the map stays small.
  if (warmStarts.size > 2000) {
    const live = new Set(contacts.map((c) => warmKey(c.a, c.b, c.idx ?? 0)));
    for (const key of warmStarts.keys()) if (!live.has(key)) warmStarts.delete(key);
  }
}

/** Sleeping: a body at rest long enough stops integrating and lends the
 * solver a zero inverse mass, so a tall stack becomes truly still instead
 * of forever micro-correcting. Anything fast touching it wakes it. */
function swapOut(b) {
  if (b._im !== undefined) { b.invMass = b._im; b.invI = b._iI; b._im = undefined; b._iI = undefined; }
}
export function wakeBody(b) {
  if (!b.asleep) return;
  b.asleep = false;
  b.sleepTime = 0;
  swapOut(b);
}

/** Tall thin boxes (dominoes) get special sleep treatment: how far the body
 * is rotated away from a stable axis alignment (0 = upright or flat). */
function offAxisLean(b) {
  const lean = Math.abs(b.angle) % (Math.PI / 2);
  return Math.min(lean, Math.PI / 2 - lean);
}
function isTallBox(b) {
  return b.shape === 'box' && b.h > 2.2 * b.w;
}

function stepOnce(bodies, joints, dt, opts = {}) {
  const g = opts.gravity ?? 1500;
  const wind = opts.wind ?? 0;
  for (const b of bodies) {
    if (b.static || b.dead) continue;
    if (b.asleep) {
      // A driven wheel is the one sleeper allowed to wake itself.
      if (b.kind === 'wheel' && opts.drive) wakeBody(b);
      else continue;
    }
    b.vy += g * dt;
    b.vx += wind * dt;
    if (b.kind === 'wheel' && opts.drive) b.av += (opts.driveDir ?? 1) * 14 * dt * 60 * 0.016;
    b.vx *= 0.999; b.vy *= 0.9995; b.av *= 0.995;
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.angle += b.av * dt;
    // Hard containment: no body ever leaves the world (a fast body that
    // tunnels past a wall would otherwise free-fall forever outside it).
    const r = b.shape === SHAPE_CIRCLE ? b.r : Math.max(b.w, b.h) / 2;
    if (b.x < 8 + r) { b.x = 8 + r; if (b.vx < 0) b.vx = 0; }
    if (b.x > 1272 - r) { b.x = 1272 - r; if (b.vx > 0) b.vx = 0; }
    if (b.y < 8 + r) { b.y = 8 + r; if (b.vy < 0) b.vy = 0; }
    if (b.y > 700) { b.y = 700; if (b.vy > 0) b.vy = 0; }
  }
  if (opts.grab) applyGrab(opts.grab, dt);
  // Sleepers lend the solver a zero inverse mass while they rest.
  for (const b of bodies) {
    if (b.asleep && !b.dead) { b._im = b.invMass; b._iI = b.invI; b.invMass = 0; b.invI = 0; }
  }
  // Contacts first, then joints: the joint solver then sees the
  // contact-corrected positions instead of fighting the previous step's
  // positional push (that ping-pong pumped energy into stacked towers
  // until their welds snapped and the crates flew apart).
  const contacts = [];
  const bounds = bodies.map(bodyBounds);
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    if (a.dead) continue;
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j];
      if (b.dead) continue;
      if (a.static && b.static) continue;
      if (a.invMass === 0 && b.invMass === 0) continue;
      if (!overlap(bounds[i], bounds[j])) continue;
      // A fast body striking a sleeper wakes it before the solve. Spin
      // counts: a tipping domino's centre barely moves while its top —
      // the part that lands on its neighbour — is travelling fast.
      if (a.asleep !== b.asleep) {
        const awake = a.asleep ? b : a;
        const sleeper = a.asleep ? a : b;
        const speed = Math.hypot(awake.vx, awake.vy) + Math.abs(awake.av) * 36;
        if (speed > 130) wakeBody(sleeper);
        // A tall body caught mid-topple and draped over a sleeping tall
        // neighbour is a toppling load, not a stacking one: wake the
        // sleeper, or a domino run freezes against it like a wall. The
        // push is far too slow to trip the speed check above.
        else if (isTallBox(awake) && isTallBox(sleeper) && offAxisLean(awake) > 0.12) wakeBody(sleeper);
      }
      if (a.shape === SHAPE_CIRCLE && b.shape === SHAPE_CIRCLE) collideCircleCircle(a, b, contacts);
      else if (a.shape === SHAPE_CIRCLE) collideCircleBox(a, b, contacts);
      else if (b.shape === SHAPE_CIRCLE) collideCircleBox(b, a, contacts);
      else collideBoxBox(a, b, contacts);
    }
  }
  solveContacts(contacts, opts.onImpact);
  // A joint whose partner is racing away wakes its sleeper before the solve.
  for (const j of joints) {
    if (j.dead || j.a.asleep === j.b.asleep) continue;
    const awake = j.a.asleep ? j.b : j.a;
    if (Math.hypot(awake.vx, awake.vy) > 130) wakeBody(j.a.asleep ? j.a : j.b);
  }
  solveJoints(joints);
  solveJointVelocities(joints);
  // Resting snap: a slow body that is touching something has its residual
  // velocity zeroed, so the solver's tiny asymmetries can't accumulate into
  // a slow sway that topples a tall stack. Anything hit hard (a bomb, a
  // cannonball, a falling crate) moves far faster than the thresholds and
  // is unaffected; a body whose support vanishes re-accelerates under
  // gravity and is moving again within a few steps.
  const touching = new Set();
  for (const c of contacts) { touching.add(c.a.id); touching.add(c.b.id); }
  for (const b of bodies) {
    if (b.static || b.dead) continue;
    if (!touching.has(b.id)) { b.sleepTime = 0; continue; }
    // Stars are exempt: a star knocked slowly off its perch must keep
    // rolling until it is clear of the platform, or the challenge stalls.
    // Rocketed bodies are exempt too: their thrust builds up from rest a
    // few px/s per step, and zeroing it here would pin them to the ground.
    if (b.kind === 'star') continue;
    if (b.userData && b.userData.noSleep) continue;
    // A tall box caught mid-topple is exempt too: past its balance point a
    // domino's fall starts slower than the snap thresholds, and zeroing it
    // here freezes the whole run in a leaning pose. Flat or upright tall
    // boxes (offAxis ~ 0) still rest and sleep normally.
    if (isTallBox(b) && offAxisLean(b) > 0.12) { b.sleepTime = 0; continue; }
    if (Math.hypot(b.vx, b.vy) < 25 && Math.abs(b.av) < 0.25) {
      b.vx = 0; b.vy = 0; b.av = 0;
      // Sustained rest becomes sleep: the next steps skip this body and
      // the solver leans on it like static ground.
      b.sleepTime = (b.sleepTime ?? 0) + dt;
      if (b.sleepTime > 0.6) b.asleep = true;
    } else {
      b.sleepTime = 0;
    }
  }
  for (const b of bodies) if (b.asleep) swapOut(b);
}

/**
 * Advance the world one fixed step, as two half-steps: the extra pass is
 * what lets stiff stacks and fast cannonballs share a world without the
 * solver having to choose between them. `bodies` and `joints` are mutated
 * in place. `opts`: { gravity, wind, drive, grab, onImpact }.
 */
export function stepPhysics(bodies, joints, dt, opts = {}) {
  const half = dt / 2;
  stepOnce(bodies, joints, half, opts);
  stepOnce(bodies, joints, half, opts);
}

/** A soft spring from a grabbed body toward the pointer. */
function applyGrab(grab, dt) {
  const b = grab.body;
  if (!b || b.dead || b.static) return;
  wakeBody(b);
  const k = 0.09;
  const tx = (grab.x - b.x) * k, ty = (grab.y - b.y) * k;
  b.vx += (tx - b.vx * 0.12) * dt * 60;
  b.vy += (ty - b.vy * 0.12) * dt * 60;
  b.av *= 0.9;
}
