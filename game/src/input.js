// Tumbleworks: pointer and keyboard input, mapped into the game's 1280x720
// space. Knows nothing about physics; it only reports what the player did.

export function createInput(canvas) {
  const input = {
    mouseX: 0, mouseY: 0, mouseDown: false, mouseDownAt: null,
    dragStart: null, dragging: false,
    keys: new Set(), pressed: new Set(),
  };

  function toGame(e) {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / 1280, rect.height / 720);
    const ox = (rect.width - 1280 * scale) / 2;
    const oy = (rect.height - 720 * scale) / 2;
    return {
      x: (e.clientX - rect.left - ox) / scale,
      y: (e.clientY - rect.top - oy) / scale,
    };
  }

  canvas.addEventListener('pointerdown', (e) => {
    const p = toGame(e);
    input.mouseX = p.x; input.mouseY = p.y;
    input.mouseDown = true;
    input.mouseDownAt = { x: p.x, y: p.y, at: performance.now() };
    input.dragStart = { x: p.x, y: p.y };
    input.dragging = false;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = toGame(e);
    input.mouseX = p.x; input.mouseY = p.y;
    if (input.mouseDown && input.dragStart) {
      if (Math.hypot(p.x - input.dragStart.x, p.y - input.dragStart.y) > 6) input.dragging = true;
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    const p = toGame(e);
    input.mouseX = p.x; input.mouseY = p.y;
    input.mouseDown = false;
    input.dragStart = null;
    input.dragging = false;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    input.keys.add(e.key.toLowerCase());
    input.pressed.add(e.key.toLowerCase());
  });
  window.addEventListener('keyup', (e) => input.keys.delete(e.key.toLowerCase()));

  input.endFrame = function endFrame() { input.pressed.clear(); };
  input.wasPressed = function wasPressed(key) { return input.pressed.has(key.toLowerCase()); };
  return input;
}
