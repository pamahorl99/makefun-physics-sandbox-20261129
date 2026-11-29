// Tumbleworks: the world constants, tool list, palette and challenge layout.
// One job: every number the rest of the game agrees on lives here.

export const VIEW = { width: 1280, height: 720 };
export const STEP = 1 / 60;
export const GROUND_Y = 648;
export const WORLD = { left: 8, right: 1272, top: 8 };
export const MAX_BODIES = 240;
export const METER_PX = 40;

export const GRAVITY_MODES = [
  { name: 'Earth', g: 1500 },
  { name: 'Moon', g: 550 },
  { name: 'Zero-G', g: 0 },
  { name: 'Reverse', g: -900 },
];

export const TOOLS = [
  { id: 'grab', key: '1', name: 'Grab', hint: 'Drag bodies, fling them' },
  { id: 'ball', key: '2', name: 'Ball', hint: 'Click to drop a bouncy ball' },
  { id: 'box', key: '3', name: 'Box', hint: 'Click to drop a crate' },
  { id: 'beam', key: '4', name: 'Beam', hint: 'Drag to lay a beam; ends weld to parts' },
  { id: 'rope', key: '5', name: 'Rope', hint: 'Drag to string a rope' },
  { id: 'wheel', key: '6', name: 'Wheel', hint: 'Click for a wheel; hold D to drive' },
  { id: 'rocket', key: 'k', name: 'Rocket', hint: 'Click a body to strap on a rocket' },
  { id: 'bomb', key: '7', name: 'Bomb', hint: 'Click to plant, click again to boom' },
  { id: 'cannon', key: '8', name: 'Cannon', hint: 'Aim with the mouse, click to fire' },
  { id: 'sand', key: '0', name: 'Sand', hint: 'Hold to pour sand; it piles and buries' },
  { id: 'water', key: 'q', name: 'Water', hint: 'Hold to pour water; things float in it' },
  { id: 'fire', key: 'f', name: 'Fire', hint: 'Hold to spray fire; wood catches and burns' },
  { id: 'magnet', key: 'b', name: 'Magnet', hint: 'Hold to pull every loose body toward the cursor' },
  { id: 'erase', key: '9', name: 'Erase', hint: 'Click or drag to remove parts' },
];

// The element grid: a cellular layer under the rigid bodies. Sand falls and
// piles, water flows and floats things, fire burns wood and boils water.
export const CELL = 4;
export const PW = VIEW.width / CELL;
export const PH = VIEW.height / CELL;
export const MAT = { SAND: 1, WATER: 2, FIRE: 3, SMOKE: 4, STEAM: 5 };

export const SCENES = [
  { id: 'starter', name: 'Starter' },
  { id: 'castle', name: 'Castle' },
  { id: 'pyramid', name: 'Pyramid' },
  { id: 'dominoes', name: 'Dominoes' },
  { id: 'bridge', name: 'Bridge' },
];

export const PALETTE = {
  skyTop: '#7ec8f2',
  skyBottom: '#dceffb',
  hillFar: '#9ccb8e',
  hillNear: '#79b06a',
  ground: '#8a6b46',
  groundTop: '#a8875e',
  wood: '#c98f4e',
  woodDark: '#a06a2e',
  crate: '#d9a441',
  crateDark: '#b07f2a',
  steel: '#7d8aa0',
  steelDark: '#5b6a80',
  ball: '#e4572e',
  wheel: '#3a3f4a',
  rope: '#e8dcc0',
  star: '#ffd23f',
  bomb: '#2b2f38',
  sand: '#dcb26a',
  water: '#2e6ed2',
  fire: '#fb8500',
  magnet: '#c86bfa',
  uiPanel: 'rgba(20, 28, 40, 0.82)',
  uiText: '#f4f1e6',
  uiAccent: '#ffd23f',
};

export const STAR_SPOTS = [
  { x: 1010, y: 470, platform: { x: 1010, y: 500, w: 150, h: 18 } },
  { x: 1120, y: 330, platform: { x: 1120, y: 360, w: 130, h: 18 } },
  { x: 880, y: 250, platform: { x: 880, y: 280, w: 130, h: 18 } },
  { x: 790, y: 510, platform: { x: 790, y: 540, w: 120, h: 18 } },
  { x: 480, y: 490, platform: { x: 480, y: 520, w: 120, h: 18 } },
];
