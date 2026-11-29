// Tumbleworks: tiny synthesized sound effects (WebAudio oscillators only,
// no audio files). Created lazily on first user gesture; silent until then.

export function createAudio() {
  const audio = { ctx: null, muted: false };
  audio.ensure = function ensure() {
    if (!audio.ctx) {
      try { audio.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio.ctx = null; }
    }
    if (audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume();
    return audio.ctx;
  };
  function tone(freq, dur, type, vol, slideTo) {
    if (audio.muted) return;
    const ctx = audio.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
  audio.thud = function thud(strength) {
    tone(90 + strength * 20, 0.12, 'sine', Math.min(0.25, 0.05 + strength * 0.03), 45);
  };
  audio.pop = function pop() { tone(520, 0.09, 'triangle', 0.12, 880); };
  audio.chime = function chime() {
    tone(880, 0.18, 'sine', 0.14);
    setTimeout(() => tone(1318, 0.25, 'sine', 0.12), 90);
  };
  audio.boom = function boom() {
    tone(70, 0.5, 'sawtooth', 0.22, 30);
    tone(50, 0.6, 'sine', 0.28, 28);
  };
  audio.click = function click() { tone(660, 0.05, 'square', 0.06); };
  audio.rocket = function rocket() {
    tone(140, 0.45, 'sawtooth', 0.16, 46);
    tone(90, 0.5, 'square', 0.08, 38);
  };
  audio.sizzle = function sizzle() { tone(2400, 0.16, 'sawtooth', 0.035, 900); };
  audio.splash = function splash() { tone(320, 0.18, 'sine', 0.10, 85); };
  return audio;
}
