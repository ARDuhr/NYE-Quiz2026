// Tiny synthesized sounds (no audio files needed, works offline).
// Browsers only allow audio after a user gesture, so call unlock() from a click.
let ctx = null;

export function audioReady() {
  return !!ctx && ctx.state === 'running';
}

export async function unlock() {
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') await ctx.resume();
    // Play a silent blip so iOS/Safari really opens the audio path.
    const o = ctx.createOscillator(); const g = ctx.createGain();
    g.gain.value = 0; o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.01);
  } catch { /* no audio support */ }
  return audioReady();
}

function bell(freq, start, dur, vol) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(vol, start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(start);
  o.stop(start + dur + 0.05);
}

// Soft two-tone chime for "time is up".
export function chime() {
  if (!audioReady()) return;
  const t = ctx.currentTime + 0.02;
  bell(659.25, t, 1.6, 0.18);        // E5
  bell(1318.5, t, 1.2, 0.05);        // overtone
  bell(523.25, t + 0.32, 2.2, 0.16); // C5
  bell(1046.5, t + 0.32, 1.6, 0.04);
}

// Bright rising arpeggio for midnight.
export function fanfare() {
  if (!audioReady()) return;
  const t = ctx.currentTime + 0.02;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, t + i * 0.14, 1.8, 0.14));
  bell(1567.98, t + 0.56, 2.4, 0.05);
}

// Very quiet tick for the last seconds (optional).
export function tick() {
  if (!audioReady()) return;
  bell(1200, ctx.currentTime + 0.01, 0.08, 0.025);
}
