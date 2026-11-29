// Tumbleworks: everything drawn on the canvas — sky, hills, bodies, joints,
// particles, the HUD, the build toolbar and the title/pause/result screens.
// Pure drawing: it never changes the world.

import { CELL, GRAVITY_MODES, GROUND_Y, MAT, PALETTE, PH, PW, SCENES, TOOLS, VIEW } from './config.js';
import { CANNON, cannonSolution } from './world.js';
import { boxCorners, localToWorld } from './physics.js';
import { makeRng } from './random.js';

const TOOLBAR_Y = 668;
const TOOL_GAP = 4;
const TOOL_W = Math.floor((VIEW.width - 32 - (TOOLS.length - 1) * TOOL_GAP) / TOOLS.length);
const TOOL_H = 40;

export function toolbarLayout() {
  const total = TOOLS.length * TOOL_W + (TOOLS.length - 1) * TOOL_GAP;
  const x0 = (VIEW.width - total) / 2;
  return TOOLS.map((t, i) => ({
    id: t.id, key: t.key, name: t.name, hint: t.hint,
    x: x0 + i * (TOOL_W + TOOL_GAP), y: TOOLBAR_Y, w: TOOL_W, h: TOOL_H,
  }));
}

export function topButtonLayout() {
  const defs = [
    { id: 'scene', label: 'Scene', w: 122 },
    { id: 'pause', label: 'Pause', w: 74 },
    { id: 'reset', label: 'Reset', w: 74 },
    { id: 'clear', label: 'Clear', w: 74 },
    { id: 'gravity', label: 'Gravity', w: 74 },
    { id: 'wind', label: 'Wind', w: 74 },
    { id: 'sound', label: 'Sound', w: 74 },
  ];
  const h = 30, gap = 8;
  const total = defs.reduce((s, d) => s + d.w, 0) + (defs.length - 1) * gap;
  let x = VIEW.width - 12 - total;
  return defs.map((d) => {
    const r = { id: d.id, label: d.label, x, y: 10, w: d.w, h };
    x += d.w + gap;
    return r;
  });
}

const speckles = (() => {
  const rng = makeRng(7);
  const out = [];
  for (let i = 0; i < 90; i++) out.push({ x: rng() * VIEW.width, y: 652 + rng() * 60, r: 1 + rng() * 2.5 });
  return out;
})();

const clouds = (() => {
  const rng = makeRng(21);
  const out = [];
  for (let i = 0; i < 6; i++) out.push({ x: rng() * VIEW.width, y: 40 + rng() * 130, s: 0.7 + rng() * 0.9, v: 6 + rng() * 10 });
  return out;
})();

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBackground(ctx, world) {
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  grad.addColorStop(0, PALETTE.skyTop);
  grad.addColorStop(1, PALETTE.skyBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  // Sun.
  ctx.fillStyle = '#fff3b0';
  ctx.beginPath(); ctx.arc(1120, 90, 44, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255, 243, 176, 0.35)';
  ctx.beginPath(); ctx.arc(1120, 90, 62, 0, Math.PI * 2); ctx.fill();
  // Clouds drift with world time.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const c of clouds) {
    const x = ((c.x + world.time * c.v) % (VIEW.width + 200)) - 100;
    ctx.beginPath();
    ctx.ellipse(x, c.y, 52 * c.s, 20 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 34 * c.s, c.y + 6, 36 * c.s, 16 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(x - 36 * c.s, c.y + 8, 30 * c.s, 14 * c.s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Hills.
  ctx.fillStyle = PALETTE.hillFar;
  ctx.beginPath();
  ctx.moveTo(0, 648);
  ctx.bezierCurveTo(220, 520, 420, 560, 640, 620);
  ctx.bezierCurveTo(860, 680, 1080, 540, 1280, 600);
  ctx.lineTo(1280, 648); ctx.lineTo(0, 648); ctx.fill();
  ctx.fillStyle = PALETTE.hillNear;
  ctx.beginPath();
  ctx.moveTo(0, 648);
  ctx.bezierCurveTo(260, 590, 520, 630, 800, 600);
  ctx.bezierCurveTo(1020, 580, 1180, 620, 1280, 610);
  ctx.lineTo(1280, 648); ctx.lineTo(0, 648); ctx.fill();
  // Ground.
  ctx.fillStyle = PALETTE.ground;
  ctx.fillRect(0, 648, VIEW.width, 72);
  ctx.fillStyle = PALETTE.groundTop;
  ctx.fillRect(0, 648, VIEW.width, 10);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (const s of speckles) { ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill(); }
  // Wind streaks.
  if (world.windOn && Math.abs(world.wind) > 20) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2;
    const dir = Math.sign(world.wind);
    for (let i = 0; i < 8; i++) {
      const y = 120 + i * 62;
      const x = ((i * 317 + world.time * world.wind * 0.9) % 1400) - 60;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dir * 46, y);
      ctx.stroke();
    }
  }
}

// The element layer is painted through a small offscreen canvas, one pixel
// per cell, then scaled up: cheap, and the scaling softens water and fire.
const cellCanvas = document.createElement('canvas');
cellCanvas.width = PW;
cellCanvas.height = PH;
const cellCtx = cellCanvas.getContext('2d');
const cellImage = cellCtx.createImageData(PW, PH);
const cellShade = (() => {
  const rng = makeRng(99);
  const a = new Uint8Array(PW * PH);
  for (let i = 0; i < a.length; i++) a[i] = Math.floor(rng() * 26);
  return a;
})();

function drawCells(ctx, world) {
  const data = cellImage.data;
  const { cells, cellLife } = world;
  let any = false;
  for (let i = 0; i < cells.length; i++) {
    const m = cells[i];
    const o = i * 4;
    if (m === 0) { data[o + 3] = 0; continue; }
    any = true;
    const v = cellShade[i];
    if (m === MAT.SAND) { data[o] = 224 - v; data[o + 1] = 182 - v; data[o + 2] = 106 - (v >> 1); data[o + 3] = 255; }
    else if (m === MAT.WATER) { data[o] = 42 + (v >> 1); data[o + 1] = 110 + (v >> 1); data[o + 2] = 216; data[o + 3] = 170; }
    else if (m === MAT.FIRE) {
      const l = cellLife[i];
      if (l > 42) { data[o] = 255; data[o + 1] = 212; data[o + 2] = 66; }
      else if (l > 20) { data[o] = 251; data[o + 1] = 133; data[o + 2] = 0; }
      else { data[o] = 219; data[o + 1] = 47; data[o + 2] = 2; }
      data[o + 3] = 255;
    } else if (m === MAT.SMOKE) { data[o] = 88; data[o + 1] = 88; data[o + 2] = 94; data[o + 3] = Math.min(150, cellLife[i] * 2); }
    else { data[o] = 228; data[o + 1] = 236; data[o + 2] = 244; data[o + 3] = Math.min(140, cellLife[i] * 2); }
  }
  if (!any) return;
  cellCtx.putImageData(cellImage, 0, 0);
  ctx.drawImage(cellCanvas, 0, 0, VIEW.width, VIEW.height);
}

function drawStar(ctx, x, y, r, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.45;
    const a = rot + (i * Math.PI) / 5;
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawBody(ctx, b, world) {
  ctx.save();
  ctx.translate(b.x, b.y);
  if (b.shape === 'circle') {
    if (b.kind === 'wheel') {
      ctx.fillStyle = b.color;
      ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#22252c'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, b.r - 3, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#c8ccd4'; ctx.lineWidth = 4;
      for (let i = 0; i < 5; i++) {
        const a = b.angle + (i * Math.PI * 2) / 5;
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * (b.r - 6), Math.sin(a) * (b.r - 6)); ctx.stroke();
      }
      ctx.fillStyle = '#e8eaf0';
      ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
    } else if (b.kind === 'bomb') {
      ctx.fillStyle = b.color;
      ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f4f1e6';
      ctx.beginPath(); ctx.arc(-6, -6, 4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#8a6b46'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, -b.r + 2); ctx.quadraticCurveTo(8, -b.r - 8, 14, -b.r - 6); ctx.stroke();
      const flick = 3 + Math.sin(world.time * 22) * 2;
      ctx.fillStyle = '#ffb703';
      ctx.beginPath(); ctx.arc(14, -b.r - 6, flick, 0, Math.PI * 2); ctx.fill();
    } else if (b.kind === 'rope') {
      ctx.fillStyle = b.color;
      ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, b.r - 1, 0, Math.PI * 2); ctx.stroke();
    } else {
      const grad = ctx.createRadialGradient(-b.r * 0.35, -b.r * 0.35, b.r * 0.1, 0, 0, b.r);
      grad.addColorStop(0, '#ffffff55');
      grad.addColorStop(0.35, b.color);
      grad.addColorStop(1, '#00000033');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, b.r - 1, 0, Math.PI * 2); ctx.stroke();
    }
  } else {
    ctx.rotate(b.angle);
    const hw = b.w / 2, hh = b.h / 2;
    if (b.kind === 'star') {
      ctx.fillStyle = b.color;
      ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 2;
      drawStar(ctx, 0, 0, 22, world.time * 0.8);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff8d0';
      drawStar(ctx, -4, -5, 8, world.time * 0.8);
      ctx.fill();
    } else if (b.kind === 'beam') {
      ctx.fillStyle = b.color;
      ctx.fillRect(-hw, -hh, b.w, b.h);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(-hw, -hh, b.w, 3);
      ctx.strokeStyle = PALETTE.woodDark; ctx.lineWidth = 2;
      ctx.strokeRect(-hw, -hh, b.w, b.h);
      ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-hw + 4, 0); ctx.lineTo(hw - 4, 0); ctx.stroke();
      ctx.fillStyle = PALETTE.woodDark;
      ctx.beginPath(); ctx.arc(-hw + 5, 0, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(hw - 5, 0, 2.5, 0, Math.PI * 2); ctx.fill();
    } else if (b.kind === 'ground' || b.kind === 'wall') {
      // Ground/wall already painted by the background; skip.
    } else if (b.kind === 'platform') {
      ctx.fillStyle = b.color;
      ctx.fillRect(-hw, -hh, b.w, b.h);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(-hw, -hh, b.w, 4);
      ctx.strokeStyle = PALETTE.steelDark; ctx.lineWidth = 2;
      ctx.strokeRect(-hw, -hh, b.w, b.h);
    } else {
      ctx.fillStyle = b.color;
      ctx.fillRect(-hw, -hh, b.w, b.h);
      ctx.fillStyle = 'rgba(255,255,255,0.13)';
      ctx.fillRect(-hw, -hh, b.w, 6);
      ctx.fillStyle = 'rgba(0,0,0,0.10)';
      ctx.fillRect(-hw, hh - 6, b.w, 6);
      ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 2;
      ctx.strokeRect(-hw, -hh, b.w, b.h);
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-hw, -hh); ctx.lineTo(hw, hh);
      ctx.moveTo(hw, -hh); ctx.lineTo(-hw, hh);
      ctx.stroke();
    }
    // Charring: a burning wooden body darkens toward charcoal, then glows.
    const burn = b.userData && typeof b.userData.burn === 'number' ? b.userData.burn : 0;
    if (burn > 0.03 && (b.kind === 'box' || b.kind === 'beam')) {
      ctx.fillStyle = `rgba(26, 15, 8, ${(burn * 0.72).toFixed(3)})`;
      ctx.fillRect(-hw, -hh, b.w, b.h);
      if (burn > 0.35) {
        ctx.strokeStyle = `rgba(251, 133, 0, ${0.45 + 0.3 * Math.sin(world.time * 17 + b.id)})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(-hw + 1, -hh + 1, b.w - 2, b.h - 2);
      }
    }
  }
  ctx.restore();
}

function drawJoints(ctx, world) {
  ctx.strokeStyle = '#6b4f2a';
  ctx.lineWidth = 3;
  for (const j of world.joints) {
    if (j.dead) continue;
    const a = j.a, b = j.b;
    const c = Math.cos(a.angle), s = Math.sin(a.angle);
    const ax = a.x + j.ax * c - j.ay * s, ay = a.y + j.ax * s + j.ay * c;
    const c2 = Math.cos(b.angle), s2 = Math.sin(b.angle);
    const bx = b.x + j.bx * c2 - j.by * s2, by = b.y + j.bx * s2 + j.by * c2;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
}

function drawCannon(ctx, world, aimX, aimY) {
  const g = [1500, 550, 0, -900][world.gravityIndex] ?? 1500;
  let ang = cannonSolution(CANNON.x, CANNON.y, aimX, aimY, 1400, g);
  if (ang === null) ang = Math.atan2(aimY - CANNON.y, aimX - CANNON.x) - 0.5;
  ctx.save();
  ctx.translate(CANNON.x, CANNON.y);
  ctx.fillStyle = '#5b6a80';
  ctx.beginPath(); ctx.arc(0, 6, 26, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#3a3f4a';
  ctx.fillRect(-26, 4, 52, 12);
  ctx.rotate(ang);
  ctx.fillStyle = '#2f3542';
  roundRect(ctx, 0, -11, 52, 22, 8); ctx.fill();
  ctx.fillStyle = '#f2a541';
  ctx.beginPath(); ctx.arc(52, 0, 8, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // Aim dots: the real ballistic path the ball will take.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  let px = CANNON.x + Math.cos(ang) * 52;
  let py = CANNON.y + Math.sin(ang) * 52;
  let vx = Math.cos(ang) * 1400, vy = Math.sin(ang) * 1400;
  for (let i = 0; i < 14; i++) {
    vy += g * 0.055;
    px += vx * 0.055; py += vy * 0.055;
    if (py > 648 || px < 0 || px > 1280) break;
    ctx.beginPath(); ctx.arc(px, py, 3, 0, Math.PI * 2); ctx.fill();
  }
}

function drawToolIcon(ctx, id, cx, cy) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = PALETTE.uiText; ctx.fillStyle = PALETTE.uiText; ctx.lineWidth = 2;
  if (id === 'grab') {
    ctx.beginPath(); ctx.arc(0, -2, 7, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 5); ctx.lineTo(0, 12); ctx.stroke();
  } else if (id === 'ball') {
    ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'box') {
    ctx.strokeRect(-8, -8, 16, 16);
    ctx.beginPath(); ctx.moveTo(-8, -8); ctx.lineTo(8, 8); ctx.moveTo(8, -8); ctx.lineTo(-8, 8); ctx.stroke();
  } else if (id === 'beam') {
    ctx.save(); ctx.rotate(-0.5);
    ctx.fillRect(-14, -3, 28, 6); ctx.restore();
  } else if (id === 'rope') {
    ctx.beginPath();
    ctx.moveTo(-13, -6);
    ctx.quadraticCurveTo(-6, 8, 0, -2);
    ctx.quadraticCurveTo(6, -10, 13, 4);
    ctx.stroke();
  } else if (id === 'wheel') {
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'bomb') {
    ctx.beginPath(); ctx.arc(0, 2, 8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(4, -5); ctx.lineTo(10, -10); ctx.stroke();
  } else if (id === 'cannon') {
    ctx.beginPath(); ctx.arc(-6, 4, 6, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(-2, 0); ctx.rotate(-0.6);
    ctx.fillRect(0, -3, 16, 6); ctx.restore();
  } else if (id === 'rocket') {
    ctx.beginPath();
    ctx.moveTo(0, -11); ctx.lineTo(5, 2); ctx.lineTo(-5, 2); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-5, 2); ctx.lineTo(-10, 9); ctx.lineTo(-3, 8); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(5, 2); ctx.lineTo(10, 9); ctx.lineTo(3, 8); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-3, 9); ctx.lineTo(0, 14); ctx.lineTo(3, 9); ctx.closePath();
    ctx.stroke();
  } else if (id === 'sand') {
    ctx.beginPath();
    ctx.moveTo(-11, 9); ctx.lineTo(0, -8); ctx.lineTo(11, 9); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(-4, -12, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(3, -13, 1.8, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'water') {
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.quadraticCurveTo(8, 0, 8, 5);
    ctx.quadraticCurveTo(8, 11, 0, 11);
    ctx.quadraticCurveTo(-8, 11, -8, 5);
    ctx.quadraticCurveTo(-8, 0, 0, -12);
    ctx.fill();
  } else if (id === 'fire') {
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.quadraticCurveTo(9, -2, 7, 6);
    ctx.quadraticCurveTo(5, 12, 0, 12);
    ctx.quadraticCurveTo(-6, 12, -7, 5);
    ctx.quadraticCurveTo(-8, -3, -3, -6);
    ctx.quadraticCurveTo(-2, -2, 0, -4);
    ctx.quadraticCurveTo(2, -7, 0, -13);
    ctx.fill();
  } else if (id === 'magnet') {
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, -1, 8, Math.PI, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-8, -1); ctx.lineTo(-8, 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, -1); ctx.lineTo(8, 8); ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-11, 8); ctx.lineTo(-5, 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, 8); ctx.lineTo(11, 8); ctx.stroke();
  } else if (id === 'erase') {
    ctx.save(); ctx.rotate(0.6);
    ctx.fillRect(-8, -5, 16, 10); ctx.restore();
    ctx.beginPath(); ctx.moveTo(-10, 8); ctx.lineTo(10, 8); ctx.stroke();
  }
  ctx.restore();
}

function drawToolbar(ctx, ui) {
  ctx.fillStyle = PALETTE.uiPanel;
  roundRect(ctx, 8, TOOLBAR_Y - 6, VIEW.width - 16, TOOL_H + 12, 12); ctx.fill();
  for (const btn of toolbarLayout()) {
    const active = ui.tool === btn.id;
    ctx.fillStyle = active ? PALETTE.uiAccent : 'rgba(255,255,255,0.10)';
    roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 8); ctx.fill();
    if (active) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 8); ctx.stroke(); }
    drawToolIcon(ctx, btn.id, btn.x + 15, btn.y + btn.h / 2);
    ctx.fillStyle = active ? '#1c2433' : PALETTE.uiText;
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(btn.name, btn.x + 26, btn.y + btn.h / 2 - 6);
    ctx.fillStyle = active ? '#1c2433' : 'rgba(244,241,230,0.6)';
    ctx.font = '9px system-ui, sans-serif';
    ctx.fillText(`[${btn.key}]`, btn.x + 26, btn.y + btn.h / 2 + 8);
  }
}

function drawHud(ctx, world, ui) {
  // Left: score panel.
  ctx.fillStyle = PALETTE.uiPanel;
  roundRect(ctx, 10, 10, 300, 76, 10); ctx.fill();
  ctx.fillStyle = PALETTE.uiText;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText(`SCORE  ${world.score}`, 22, 38);
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.uiAccent;
  const stars = '★'.repeat(world.starsGot) + '☆'.repeat(world.stars.length - world.starsGot);
  ctx.fillText(`${stars}  ${world.starsGot}/${world.stars.length} stars`, 22, 62);
  ctx.fillStyle = PALETTE.uiText;
  let parts = 0;
  for (const b of world.bodies) if (!b.static && !b.dead) parts++;
  ctx.fillText(`Tower best: ${world.bestHeight.toFixed(1)} m   •   ${parts} parts   •   ${Math.round(world.time)}s`, 22, 80);
  // Right: buttons.
  for (const btn of topButtonLayout()) {
    ctx.fillStyle = PALETTE.uiPanel;
    roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 7); ctx.fill();
    ctx.fillStyle = PALETTE.uiText;
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let label = btn.label;
    if (btn.id === 'scene') label = `Scene: ${SCENES[world.sceneIndex].name}`;
    if (btn.id === 'gravity') label = `Grav: ${GRAVITY_MODES[world.gravityIndex].name}`;
    if (btn.id === 'wind') label = world.windOn ? 'Wind: ON' : 'Wind: off';
    if (btn.id === 'sound') label = ui.muted ? 'Sound: off' : 'Sound: on';
    if (btn.id === 'pause') label = ui.paused ? 'Resume' : 'Pause';
    ctx.fillText(label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 1);
  }
  // Hint line under the toolbar area, on its own pill so it reads over the ground.
  const tool = TOOLS.find((t) => t.id === ui.tool);
  const hint = `${tool.name}: ${tool.hint}    •    Space pause   •   G gravity   •   W wind   •   N next scene   •   D drive wheels   •   R reset   •   C clear all`;
  ctx.font = '12px system-ui, sans-serif';
  const hintW = ctx.measureText(hint).width;
  ctx.fillStyle = 'rgba(20,28,40,0.65)';
  roundRect(ctx, VIEW.width / 2 - hintW / 2 - 10, 640, hintW + 20, 20, 10); ctx.fill();
  ctx.fillStyle = PALETTE.uiText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(hint, VIEW.width / 2, 650);
}

function drawParticles(ctx, world) {
  for (const p of world.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  for (const f of world.floats) {
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life));
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
}

function drawBanner(ctx, world) {
  if (!world.banner) return;
  const age = world.time - world.bannerAt;
  if (age > 6) { world.banner = null; return; }
  const alpha = age < 0.3 ? age / 0.3 : age > 5 ? (6 - age) : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(20,28,40,0.85)';
  roundRect(ctx, 340, 250, 600, 110, 14); ctx.fill();
  ctx.strokeStyle = PALETTE.uiAccent; ctx.lineWidth = 3;
  roundRect(ctx, 340, 250, 600, 110, 14); ctx.stroke();
  ctx.fillStyle = PALETTE.uiAccent;
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(world.banner.title, 640, 300);
  ctx.fillStyle = PALETTE.uiText;
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText(world.banner.sub, 640, 334);
  ctx.restore();
}

function drawOverlay(ctx, title, lines, accent) {
  // A compact panel high on the screen, so the game itself stays visible.
  ctx.fillStyle = 'rgba(16, 22, 34, 0.35)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  const h = 112 + lines.length * 30;
  const y0 = 118;
  ctx.fillStyle = 'rgba(20,28,40,0.92)';
  roundRect(ctx, 290, y0, 700, h, 18); ctx.fill();
  ctx.strokeStyle = accent; ctx.lineWidth = 3;
  roundRect(ctx, 290, y0, 700, h, 18); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = accent;
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.fillText(title, 640, y0 + 76);
  ctx.fillStyle = PALETTE.uiText;
  ctx.font = '18px system-ui, sans-serif';
  let y = y0 + 118;
  for (const line of lines) { ctx.fillText(line, 640, y); y += 30; }
}

/** Full frame. `ui` carries screen, tool, drag preview, pause and mute state. */
export function drawScene(ctx, world, ui) {
  ctx.save();
  if (world.shake > 0.5) {
    const s = world.shake;
    ctx.translate(Math.sin(world.time * 91) * s * 0.5, Math.cos(world.time * 83) * s * 0.5);
  }
  drawBackground(ctx, world);
  drawCells(ctx, world);
  drawCannon(ctx, world, ui.mouseX, ui.mouseY);
  drawJoints(ctx, world);
  // Soft ground shadows: they anchor every part to the floor.
  ctx.fillStyle = '#141c2a';
  for (const b of world.bodies) {
    if (b.dead || b.static) continue;
    const hgt = Math.max(0, GROUND_Y - b.y);
    const wdt = (b.shape === 'circle' ? b.r * 2 : Math.max(b.w, b.h)) * (1 - Math.min(0.35, hgt * 0.0006));
    ctx.globalAlpha = Math.max(0.05, 0.30 - hgt * 0.00045);
    ctx.beginPath(); ctx.ellipse(b.x, GROUND_Y + 6, wdt / 2, 7, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const b of world.bodies) {
    if (b.dead || b.kind === 'ground' || b.kind === 'wall') continue;
    drawBody(ctx, b, world);
  }
  // Rockets ride on their bodies, flame out the tail.
  for (const r of world.rockets) {
    const b = r.body;
    if (b.dead) continue;
    const tail = localToWorld(b, r.lx, r.ly);
    const ux = Math.sin(b.angle), uy = -Math.cos(b.angle);
    const px = Math.cos(b.angle), py = Math.sin(b.angle);
    const tipX = tail.x + ux * 26, tipY = tail.y + uy * 26;
    ctx.fillStyle = '#d7dde8';
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tail.x + px * 8, tail.y + py * 8);
    ctx.lineTo(tail.x - px * 8, tail.y - py * 8);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e4572e';
    ctx.beginPath();
    ctx.moveTo(tail.x + px * 8, tail.y + py * 8);
    ctx.lineTo(tail.x + ux * 12, tail.y + uy * 12);
    ctx.lineTo(tail.x - px * 8, tail.y - py * 8);
    ctx.closePath(); ctx.fill();
    const fl = 12 + 7 * Math.sin(world.time * 43 + b.id * 3);
    ctx.fillStyle = '#ffb703';
    ctx.beginPath();
    ctx.moveTo(tail.x + px * 5, tail.y + py * 5);
    ctx.lineTo(tail.x - ux * fl, tail.y - uy * fl);
    ctx.lineTo(tail.x - px * 5, tail.y - py * 5);
    ctx.closePath(); ctx.fill();
  }
  // The magnet's field, while it is held.
  if (world.magnet.on) {
    ctx.strokeStyle = PALETTE.magnet;
    for (let i = 0; i < 3; i++) {
      const rr = 34 + i * 30 + Math.sin(world.time * 6 + i) * 5;
      ctx.globalAlpha = 0.5 - i * 0.13;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(world.magnet.x, world.magnet.y, rr, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  drawParticles(ctx, world);
  // A gentle vignette to finish the frame.
  const vg = ctx.createRadialGradient(640, 350, 430, 640, 350, 920);
  vg.addColorStop(0, 'rgba(10,16,28,0)');
  vg.addColorStop(1, 'rgba(10,16,28,0.20)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  // Drag preview for beam / rope.
  if (ui.dragStart && (ui.tool === 'beam' || ui.tool === 'rope')) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.moveTo(ui.dragStart.x, ui.dragStart.y); ctx.lineTo(ui.mouseX, ui.mouseY); ctx.stroke();
    ctx.setLineDash([]);
  }
  // Grab line.
  if (ui.tool === 'grab' && ui.grabBody) {
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(ui.grabBody.x, ui.grabBody.y); ctx.lineTo(ui.mouseX, ui.mouseY); ctx.stroke();
  }
  ctx.restore();
  drawHud(ctx, world, ui);
  drawToolbar(ctx, ui);
  drawBanner(ctx, world);
  if (ui.screen === 'title') {
    drawOverlay(ctx, 'TUMBLEWORKS', [
      'Build it. Break it. Burn it. Launch it.',
      'Stack crates, weld beams, string ropes — knock all 5 stars off their perches',
      'with balls, the cannon, rockets and a well-placed bomb.',
      'Pour sand and water, set wood alight, bend the world with the magnet,',
      'and tour the Castle, Pyramid, Dominoes and Bridge scenes.',
      'Click a tool below, or press its key.  Click to start!',
    ], PALETTE.uiAccent);
  } else if (ui.screen === 'over') {
    drawOverlay(ctx, 'CHALLENGE COMPLETE!', [
      `Score ${world.score}  •  ${world.starsGot}/5 stars  •  ${world.challengeTime.toFixed(1)} seconds`,
      `Tallest tower: ${world.bestHeight.toFixed(1)} m  •  Cannon shots: ${world.shotsFired}`,
      'Press R to rebuild the challenge, or keep playing in the sandbox.',
      'Click anywhere to keep building.',
    ], PALETTE.uiAccent);
  } else if (ui.paused) {
    drawOverlay(ctx, 'PAUSED', [
      'Space to resume  •  R reset challenge  •  C clear all',
      'Your tower is waiting. It is probably fine.',
    ], '#9fd8ff');
  }
}

export { boxCorners };
