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
  { id: 'bomb', key: '7', name: 'Bomb', hint: 'Click to plant, click again to boom' },
  { id: 'cannon', key: '8', name: 'Cannon', hint: 'Aim with the mouse, click to fire' },
  { id: 'erase', key: '9', name: 'Erase', hint: 'Click or drag to remove parts' },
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
