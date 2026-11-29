// Tumbleworks: the game loop. Owns the screens (title / play / over), the
// toolbar and button clicks, the tools, and the ?shot= staging hook used
// for the entry's screenshots. Physics lives in physics.js, the rules in
// world.js, drawing in render.js.

import { GRAVITY_MODES, MAT, SCENES, STEP, TOOLS, VIEW } from './config.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createWorld, CANNON, bodyAt, clearDynamic, detonate, eraseAt, fireCannon, loadScene, pourMaterial, resetWorld, spawnBall, spawnBeam, spawnBomb, spawnBox, spawnRocket, spawnRope, spawnWheel, updateScoring } from './world.js';
import { drawScene, toolbarLayout, topButtonLayout } from './render.js';
import { stageShot } from './shots.js';
import { stepPhysics } from './physics.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const seed = Number(params.get('seed') || '1') || 1;

const input = createInput(canvas);
const audio = createAudio();
const world = createWorld(seed);

const ui = {
  screen: 'title',
  tool: 'beam',
  paused: false,
  muted: false,
  mouseX: 640, mouseY: 300,
  dragStart: null,
  grabBody: null,
  grab: null,
  pouring: false,
  lastClickAt: 0,
};

function cycleScene() {
  loadScene(world, (world.sceneIndex + 1) % SCENES.length);
  ui.screen = 'play';
  ui.paused = false;
  ui.grabBody = null; ui.grab = null;
}

let staged = null;
if (shotName) {
  staged = stageShot(shotName, world, seed);
  ui.screen = staged.screen;
  ui.tool = staged.tool;
  ui.shotMode = true;
}

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = VIEW.width * dpr;
  canvas.height = VIEW.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function inRect(x, y, r) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function handleClick(x, y) {
  // Toolbar first.
  for (const btn of toolbarLayout()) {
    if (inRect(x, y, btn)) {
      ui.tool = btn.id;
      ui.grabBody = null; ui.grab = null;
      audio.click();
      return true;
    }
  }
  for (const btn of topButtonLayout()) {
    if (inRect(x, y, btn)) {
      if (btn.id === 'pause') ui.paused = !ui.paused;
      else if (btn.id === 'scene') cycleScene();
      else if (btn.id === 'reset') { resetWorld(world, world.seed); ui.screen = 'play'; }
      else if (btn.id === 'clear') { clearDynamic(world); ui.screen = 'play'; }
      else if (btn.id === 'gravity') world.gravityIndex = (world.gravityIndex + 1) % GRAVITY_MODES.length;
      else if (btn.id === 'wind') world.windOn = !world.windOn;
      else if (btn.id === 'sound') { ui.muted = !ui.muted; audio.muted = ui.muted; }
      audio.click();
      return true;
    }
  }
  return false;
}

function pourAt(x, y) {
  if (ui.tool === 'sand') pourMaterial(world, x, y, MAT.SAND, 13, 0.85);
  else if (ui.tool === 'water') pourMaterial(world, x, y, MAT.WATER, 14, 0.8);
  else if (ui.tool === 'fire') pourMaterial(world, x, y, MAT.FIRE, 11, 0.8);
}

function toolDown(x, y) {
  if (ui.screen === 'title') { ui.screen = 'play'; audio.ensure(); return; }
  if (ui.screen === 'over') { ui.screen = 'play'; return; }
  if (ui.paused) return;
  if (handleClick(x, y)) return;
  audio.ensure();
  ui.dragStart = { x, y };
  if (ui.tool === 'grab') {
    const b = bodyAt(world, x, y);
    if (b) { ui.grabBody = b; ui.grab = { body: b, x, y }; }
  } else if (ui.tool === 'ball') { spawnBall(world, x, y); audio.pop(); }
  else if (ui.tool === 'box') { spawnBox(world, x, y); audio.pop(); }
  else if (ui.tool === 'wheel') { spawnWheel(world, x, y); audio.pop(); }
  else if (ui.tool === 'cannon') { fireCannon(world, x, y); audio.pop(); }
  else if (ui.tool === 'rocket') {
    const b = bodyAt(world, x, y);
    if (b && spawnRocket(world, b)) audio.rocket();
    else audio.click();
  }
  else if (ui.tool === 'sand' || ui.tool === 'water' || ui.tool === 'fire') {
    ui.pouring = true;
    pourAt(x, y);
    if (ui.tool === 'fire') audio.sizzle();
  }
  else if (ui.tool === 'bomb') {
    const existing = bodyAt(world, x, y);
    if (existing && existing.kind === 'bomb') { detonate(world, existing); audio.boom(); }
    else { spawnBomb(world, x, y); audio.click(); }
  } else if (ui.tool === 'erase') { eraseAt(world, x, y, 34); }
}

function toolUp(x, y) {
  ui.pouring = false;
  if (!ui.dragStart) return;
  const sx = ui.dragStart.x, sy = ui.dragStart.y;
  const moved = Math.hypot(x - sx, y - sy);
  if (ui.tool === 'beam' && moved > 20) { spawnBeam(world, sx, sy, x, y); audio.pop(); }
  else if (ui.tool === 'rope' && moved > 28) { spawnRope(world, sx, sy, x, y); audio.pop(); }
  else if (ui.tool === 'erase' && moved > 10) { eraseAt(world, (sx + x) / 2, (sy + y) / 2, moved / 2 + 20); }
  ui.dragStart = null;
  ui.grabBody = null; ui.grab = null;
}

function toolMove(x, y) {
  if (ui.grab) { ui.grab.x = x; ui.grab.y = y; }
  if (ui.pouring && input.mouseDown) pourAt(x, y);
  if (ui.tool === 'erase' && input.mouseDown && input.dragging) eraseAt(world, x, y, 34);
}

let lastPointerDown = { x: 0, y: 0 };
canvas.addEventListener('pointerdown', () => {
  lastPointerDown = { x: input.mouseX, y: input.mouseY };
  toolDown(input.mouseX, input.mouseY);
});
canvas.addEventListener('pointerup', () => toolUp(input.mouseX, input.mouseY));
canvas.addEventListener('pointermove', () => toolMove(input.mouseX, input.mouseY));

function handleKeys() {
  for (const t of TOOLS) {
    if (input.wasPressed(t.key)) { ui.tool = t.id; ui.grabBody = null; ui.grab = null; audio.click(); }
  }
  if (input.wasPressed(' ')) {
    if (ui.screen === 'title') ui.screen = 'play';
    else if (ui.screen === 'over') ui.screen = 'play';
    else ui.paused = !ui.paused;
  }
  if (input.wasPressed('escape')) ui.paused = !ui.paused;
  if (input.wasPressed('g')) world.gravityIndex = (world.gravityIndex + 1) % GRAVITY_MODES.length;
  if (input.wasPressed('n')) cycleScene();
  if (input.wasPressed('w')) world.windOn = !world.windOn;
  if (input.wasPressed('m')) { ui.muted = !ui.muted; audio.muted = ui.muted; }
  if (input.wasPressed('r')) { resetWorld(world, world.seed); ui.screen = 'play'; ui.paused = false; }
  if (input.wasPressed('c')) { clearDynamic(world); ui.screen = 'play'; }
  world.drive = input.keys.has('d');
  if (input.keys.has('a')) world.driveDir = -1;
  if (input.keys.has('d')) world.driveDir = 1;
}

let last = performance.now();
let acc = 0;
let frames = 0;
let lastStatus = '';

function frame(now) {
  requestAnimationFrame(frame);
  const dtMs = Math.min(100, now - last);
  last = now;
  ui.mouseX = input.mouseX;
  ui.mouseY = input.mouseY;
  handleKeys();
  world.magnet.x = ui.mouseX;
  world.magnet.y = ui.mouseY;
  world.magnet.on = ui.tool === 'magnet' && input.mouseDown && !ui.paused && ui.screen === 'play';
  if (!ui.shotMode && !ui.paused && ui.screen !== 'title') {
    acc += dtMs / 1000;
    let n = 0;
    while (acc >= STEP && n < 5) {
      stepPhysics(world.bodies, world.joints, STEP, {
        gravity: GRAVITY_MODES[world.gravityIndex].g,
        wind: world.wind,
        drive: world.drive,
        driveDir: world.driveDir,
        grab: ui.grab,
        onImpact: (c, speed) => {
          audio.thud(Math.min(10, speed / 120));
        },
      });
      updateScoring(world, STEP);
      acc -= STEP;
      n++;
    }
    if (world.challengeDone && ui.screen === 'play') ui.screen = 'over';
  } else if (ui.screen === 'title' && !ui.shotMode) {
    // Gentle idle motion behind the title: let the world settle.
    acc += dtMs / 1000;
    let n = 0;
    while (acc >= STEP && n < 3) {
      stepPhysics(world.bodies, world.joints, STEP, { gravity: GRAVITY_MODES[0].g, wind: 0 });
      updateScoring(world, STEP);
      acc -= STEP;
      n++;
    }
  }
  drawScene(ctx, world, ui);
  frames++;
  const status = `Tumbleworks. Score ${world.score}. ${world.starsGot} of ${world.stars.length} stars. Tower best ${world.bestHeight.toFixed(1)} metres. Scene: ${SCENES[world.sceneIndex].name}. Tool: ${ui.tool}.`;
  if (status !== lastStatus) { statusEl.textContent = status; lastStatus = status; }
  input.endFrame();
}
requestAnimationFrame(frame);
