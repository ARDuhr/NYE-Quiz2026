// Visual effects for the presenter: confetti, fireworks, snow, Swiss-cross motif.
// Everything is drawn on two canvases inside #fx at stage resolution (1920×1080):
// "trail" (fireworks, faded each frame for light trails) and "clear" (confetti,
// snow; cleared each frame). One rAF loop runs only while something is active.

const W = 1920;
const H = 1080;
const RED = '#DA291C';
const GOLD = '#E8B04A';
const FW_COLORS = ['#FF4A3D', '#FFF6E8', '#FFC857', '#7FB2FF'];

let enabled = true;
let layers = null;   // { trail, clear } -> { canvas, ctx }
let systems = [];    // { layer, step(dt) -> alive, draw(ctx) }
let raf = 0;
let last = 0;

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

export function layer() { return document.getElementById('fx'); }

/** Effects are skipped entirely when disabled (setting) or with reduced motion. */
export function setEnabled(on) {
  enabled = !!on;
  if (!enabled) stopAll();
}
export const isEnabled = () => enabled;

function ensure() {
  if (layers?.trail.canvas.isConnected) return true;
  const host = layer();
  if (!host) return false;
  const make = () => {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    host.append(canvas);
    return { canvas, ctx: canvas.getContext('2d') };
  };
  layers = { trail: make(), clear: make() };
  return true;
}

function add(system) {
  if (!enabled || !ensure()) return null;
  systems.push(system);
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  return system;
}

function frame(now) {
  // Simulate in small sub-steps so slow machines run at real speed;
  // cap the total so a tab coming back from the background doesn't jump.
  const elapsed = Math.min(0.5, (now - last) / 1000);
  last = now;
  const { trail, clear } = layers;
  // Fade the trail layer instead of clearing it: fireworks leave short streaks.
  trail.ctx.globalCompositeOperation = 'destination-out';
  trail.ctx.fillStyle = 'rgba(0,0,0,0.2)';
  trail.ctx.fillRect(0, 0, W, H);
  trail.ctx.globalCompositeOperation = 'source-over';
  clear.ctx.clearRect(0, 0, W, H);

  systems = systems.filter((s) => {
    let alive = true;
    for (let left = elapsed; left > 1e-4 && alive; left -= 1 / 60) alive = s.step(Math.min(left, 1 / 60));
    s.draw(layers[s.layer].ctx);
    return alive;
  });
  if (systems.length) raf = requestAnimationFrame(frame);
  else { raf = 0; wipe(); }
}

function wipe() {
  if (!layers) return;
  for (const l of Object.values(layers)) l.ctx.clearRect(0, 0, W, H);
}

export function stopAll() {
  systems = [];
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  wipe();
}

// ---- confetti -------------------------------------------------------------------

function confettiPiece(x, y, vx, vy, colors) {
  const cross = Math.random() < 0.14;
  return {
    x, y, vx, vy,
    cross,
    color: cross ? RED : pick(colors),
    w: cross ? rand(16, 22) : rand(10, 17),
    h: cross ? 0 : rand(6, 10),
    rot: rand(0, Math.PI * 2),
    vr: rand(-6, 6),
    flip: rand(0, Math.PI * 2),
    vflip: rand(5, 11),
    sway: rand(0, Math.PI * 2),
    drag: rand(1.9, 2.6),
  };
}

/**
 * Confetti for the podium: two cannons from the bottom corners, then a gentle
 * rain from the top. Includes a few little Swiss flags.
 */
export function celebrate({ colors = [] } = {}) {
  const palette = [RED, RED, GOLD, '#FFFFFF', ...colors.filter(Boolean)];
  const pieces = [];
  const pending = []; // { at, piece }
  let t = 0;

  for (const side of [0, 1]) {
    for (let i = 0; i < 110; i++) {
      const ang = rand(-78, -55) * Math.PI / 180;
      const sp = rand(1900, 3300);
      const dir = side ? -1 : 1;
      pending.push({
        at: rand(0, 0.25),
        piece: confettiPiece(side ? W + 10 : -10, H + 10, dir * Math.cos(ang) * sp, Math.sin(ang) * sp, palette),
      });
    }
  }
  for (let i = 0; i < 170; i++) {
    pending.push({ at: rand(0.9, 2.8), piece: confettiPiece(rand(0, W), rand(-60, -20), rand(-60, 60), rand(120, 320), palette) });
  }
  pending.sort((a, b) => a.at - b.at);

  return add({
    layer: 'clear',
    step(dt) {
      t += dt;
      while (pending.length && pending[0].at <= t) pieces.push(pending.shift().piece);
      for (const p of pieces) {
        p.vy += 900 * dt;
        const k = Math.exp(-p.drag * dt);
        p.vx *= k; p.vy *= k;
        p.sway += dt * 2.4;
        p.x += (p.vx + Math.sin(p.sway) * 40) * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.flip += p.vflip * dt;
      }
      for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i].y > H + 60) pieces.splice(i, 1);
      return pieces.length > 0 || pending.length > 0;
    },
    draw(ctx) {
      for (const p of pieces) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(p.flip)); // fake 3D tumble
        if (p.cross) drawFlag(ctx, p.w);
        else {
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }
    },
  });
}

function drawFlag(ctx, s) {
  ctx.fillStyle = RED;
  ctx.fillRect(-s / 2, -s / 2, s, s);
  // Swiss flag proportions: cross 20/32 of the flag, arms 6/32 wide.
  const a = s * 10 / 32;
  const b = s * 3 / 32;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(-b, -a, b * 2, a * 2);
  ctx.fillRect(-a, -b, a * 2, b * 2);
}

// ---- fireworks -----------------------------------------------------------------

function burst(x, y, particles) {
  const cross = Math.random() < 0.2;
  const c1 = cross ? '#FFFFFF' : pick(FW_COLORS);
  const c2 = cross ? '#FF4A3D' : pick(FW_COLORS);
  if (cross) {
    // A burst shaped like the Swiss cross.
    const sp = rand(260, 330);
    for (let i = 0; i < 190; i++) {
      let u, v;
      do { u = rand(-1, 1); v = rand(-1, 1); } while (Math.abs(u) > 0.3 && Math.abs(v) > 0.3);
      particles.push({ x, y, vx: u * sp, vy: v * sp, life: rand(1.5, 2.0), age: 0, drag: 0.9, g: 30,
        color: Math.random() < 0.75 ? c1 : c2, size: rand(2, 3.2), twinkle: Math.random() < 0.3 });
    }
  } else {
    const n = (rand(70, 110)) | 0;
    const sp = rand(230, 380);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.05, 0.05);
      const s = sp * rand(0.75, 1);
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(1.2, 1.9), age: 0, drag: 1.3, g: 110,
        color: Math.random() < 0.7 ? c1 : c2, size: rand(1.8, 3), twinkle: Math.random() < 0.25 });
    }
  }
}

/** Endless fireworks until stopAll(). Starts with a volley, then calms down after a minute. */
export function fireworks() {
  const rockets = [];
  const particles = [];
  let t = 0;
  let nextAt = 0;
  let volley = 6;

  const launch = () => {
    const tx = rand(260, W - 260);
    const ty = rand(110, 400);
    const g = 900;
    rockets.push({ x: rand(tx - 120, tx + 120), y: H + 10, tx, ty, vy: -Math.sqrt(2 * g * (H + 10 - ty)), g });
  };

  return add({
    layer: 'trail',
    step(dt) {
      t += dt;
      if (t >= nextAt) {
        launch();
        if (volley > 0) { volley--; nextAt = t + rand(0.08, 0.22); }
        else nextAt = t + rand(0.35, 0.9) * (t > 60 ? 2.2 : 1) * (t > 240 ? 1.8 : 1);
      }
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.vy += r.g * dt;
        r.y += r.vy * dt;
        r.x += (r.tx - r.x) * Math.min(1, dt * 1.2);
        if (r.vy >= -30) { burst(r.x, r.y, particles); rockets.splice(i, 1); }
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.life) { particles.splice(i, 1); continue; }
        const k = Math.exp(-p.drag * dt);
        p.vx *= k; p.vy = p.vy * k + p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
      return true;
    },
    draw(ctx) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#FFE9C7';
      for (const r of rockets) {
        ctx.globalAlpha = 0.9;
        ctx.beginPath(); ctx.arc(r.x, r.y, 2.6, 0, Math.PI * 2); ctx.fill();
      }
      for (const p of particles) {
        const k = 1 - p.age / p.life;
        let a = Math.min(1, k * 1.6);
        if (p.twinkle && k < 0.5) a *= Math.random() < 0.5 ? 0.2 : 1;
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.6 + 0.4 * k), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    },
  });
}

// ---- snow ------------------------------------------------------------------------

/** Gentle snowfall until stopAll(). */
export function snow({ count = 80 } = {}) {
  const flakes = Array.from({ length: count }, () => ({
    x: rand(0, W), y: rand(-H, H), r: rand(1.4, 4), vy: rand(28, 75), sway: rand(0, Math.PI * 2), a: rand(0.35, 0.85),
  }));
  return add({
    layer: 'clear',
    step(dt) {
      for (const f of flakes) {
        f.sway += dt * 0.9;
        f.y += f.vy * dt;
        f.x += Math.sin(f.sway) * 18 * dt;
        if (f.y > H + 8) { f.y = -8; f.x = rand(0, W); }
      }
      return true;
    },
    draw(ctx) {
      ctx.fillStyle = '#FFFFFF';
      for (const f of flakes) {
        if (f.y < -6) continue;
        ctx.globalAlpha = f.a;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  });
}

// ---- motif -----------------------------------------------------------------------

/** Adds a faint, static Swiss-cross watermark to a screen (not an animation). */
export function motif(el, variant = 'corner') {
  const m = document.createElement('div');
  m.className = `fx-cross ${variant}`;
  m.setAttribute('aria-hidden', 'true');
  el.prepend(m);
  return m;
}
