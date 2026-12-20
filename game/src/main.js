// main.js — Cinder Post: game states, keyboard + mouse input, the frame loop,
// and the deterministic ?shot= poses used to take the entry's screenshots.
import { buildWorld, terrainHeight, RUNWAY } from './world.js';
import { newFlight, stepFlight, say, DEG } from './flight.js';
import { Renderer } from './render.js';
import { drawHud, drawMenu, drawEnd, drawPaused } from './hud.js';
import { SoundBank } from './audio.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const renderer = new Renderer(canvas);
const ctx = renderer.ctx;
const world = buildWorld();
const sound = new SoundBank();

let W = 1280, H = 720;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const params = new URLSearchParams(location.search);
const shot = params.get('shot');

let mode = 'menu';            // menu | flying | paused | ended
let selectedStage = 0;
let view = 'chase';           // chase | cockpit
let flight = newFlight(0);
let best = Number(localStorage.getItem('cinder-post-best') || 0);
let menuClock = 0;

const keys = new Set();
const oneShots = { drop: false, gearToggle: false };
let mouseSteer = null;        // {x, y} in -1..1 while dragging

function announce(text) { statusEl.textContent = text; }

function startRun(stage) {
  flight = newFlight(stage);
  if (stage === 1) { flight.pos = { x: 180, y: 330, z: -820 }; flight.heading = 55 * DEG; }
  if (stage === 2) { flight.pos = { x: 520, y: 300, z: -1750 }; flight.gear = false; }
  mode = 'flying';
  say(flight, stage === 0
    ? 'Dawn run away! Thread the gold ring — W/S throttle, arrows to steer.'
    : stage === 1
      ? 'Parcels aboard. Line up on the gold pad and press F to drop.'
      : 'Bring her home: gear G, slow down, land northbound on the strip.',
    performance.now() / 1000, 5);
  announce('Flight started.');
}

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
  sound.wake();
  if (event.repeat) { keys.add(key); return; }
  keys.add(key);
  if (key === 'm') { sound.setMuted(!sound.muted); return; }
  if (mode === 'menu') {
    if (key === '1' || key === '2' || key === '3') selectedStage = Number(key) - 1;
    if (key === 'enter' || key === ' ') startRun(selectedStage);
    return;
  }
  if (mode === 'ended') {
    if (key === 'enter') startRun(0);
    if (key === 'escape') { mode = 'menu'; flight = newFlight(0); }
    return;
  }
  if (key === 'p' || key === 'escape') { mode = mode === 'paused' ? 'flying' : 'paused'; return; }
  if (key === 'r') { startRun(selectedStage); return; }
  if (mode !== 'flying') return;
  if (key === 'f') oneShots.drop = true;
  if (key === 'g') oneShots.gearToggle = true;
  if (key === 'c') view = view === 'chase' ? 'cockpit' : 'chase';
});
window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointerdown', (event) => {
  sound.wake();
  if (mode === 'menu') { startRun(selectedStage); return; }
  mouseSteer = { x: 0, y: 0, startX: event.clientX, startY: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (!mouseSteer) return;
  mouseSteer.x = Math.min(1, Math.max(-1, (event.clientX - mouseSteer.startX) / 190));
  mouseSteer.y = Math.min(1, Math.max(-1, (event.clientY - mouseSteer.startY) / 150));
});
canvas.addEventListener('pointerup', () => { mouseSteer = null; });
canvas.addEventListener('wheel', (event) => {
  if (mode !== 'flying') return;
  flight.throttle = Math.min(1, Math.max(0, flight.throttle - Math.sign(event.deltaY) * 0.06));
}, { passive: true });

function readInput(dt) {
  const left = keys.has('arrowleft') || keys.has('a');
  const right = keys.has('arrowright') || keys.has('d');
  const up = keys.has('arrowup');
  const down = keys.has('arrowdown');
  let rollIn = (right ? 1 : 0) - (left ? 1 : 0);
  let pitchIn = (up ? 1 : 0) - (down ? 1 : 0);
  if (mouseSteer) {
    rollIn = mouseSteer.x;
    pitchIn = -mouseSteer.y;
  }
  const throttleDelta = ((keys.has('w') || keys.has('shift')) ? 0.55 : 0)
                      - ((keys.has('s') || keys.has('control')) ? 0.55 : 0);
  const input = {
    rollIn, pitchIn,
    rudderIn: (keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0),
    throttleDelta,
    brake: keys.has('b') || keys.has(' '),
    drop: oneShots.drop,
    gearToggle: oneShots.gearToggle,
  };
  oneShots.drop = false;
  oneShots.gearToggle = false;
  return input;
}

// Menu attract mode: the courier flies a lazy dawn circuit on autopilot
// behind the title, so the first thing a player sees is the isles lit up.
function attractFlight(now) {
  const f = flight;
  const t = now * 0.045;
  const cx = -60, cz = 60, radius = 1250;
  f.pos.x = cx + Math.cos(t) * radius;
  f.pos.z = cz + Math.sin(t) * radius;
  f.pos.y = 430 + Math.sin(now * 0.24) * 55;
  // Heading along the circle's tangent: velocity is (-sin t, cos t) in (x, z).
  f.heading = Math.atan2(-Math.sin(t), Math.cos(t));
  f.roll = 0.34;
  f.pitch = Math.cos(now * 0.24) * 0.05;
  f.speed = 58;
  f.throttle = 0.66;
  f.propPhase = now * 42;
  f.verticalSpeed = Math.cos(now * 0.24) * 13;
  return f;
}

// Deterministic poses for the entry screenshots (?shot=...). Real renders of
// the game itself, frozen at photogenic moments of each leg.
function applyShot(name) {
  const f = newFlight(0);
  flight = f;
  if (name === 'menu') {
    mode = 'menu';
    attractFlight(38);
    return;
  }
  mode = 'flying';
  if (name === 'flight') {
    // Banking toward ring 4 with the volcano and coast in frame.
    f.stage = 0; f.ringIndex = 3; f.score = 1450; f.time = 74; f.combo = 3;
    f.pos = { x: -400, y: 418, z: -360 };
    f.heading = -56 * DEG; f.roll = -0.36; f.pitch = 0.06;
    f.speed = 61; f.throttle = 0.72; f.fuel = 86; f.verticalSpeed = 3.4;
    say(f, 'Ring 3 threaded — dead centre. +488', 10, 99);
  } else if (name === 'delivery') {
    // Parcel away over Harbour Town, pad glowing below.
    f.stage = 1; f.padIndex = 0; f.parcels = 5; f.score = 2380; f.time = 196;
    f.pos = { x: 500, y: 246, z: -360 };
    f.heading = 35 * DEG; f.roll = 0.24; f.pitch = -0.04;
    f.speed = 49; f.throttle = 0.48; f.fuel = 63; f.verticalSpeed = -1.8;
    f.parcelsFalling.push({ x: 548, y: 196, z: -168, vx: 30, vy: -14, vz: 18, spin: 1 });
    say(f, 'Parcel away — Harbour Town pad below. Lead it gently…', 10, 99);
  } else if (name === 'landing') {
    // Short final, gear down, runway lights and town ahead.
    f.stage = 2; f.ringIndex = 8; f.padIndex = 3; f.parcels = 3;
    f.score = 4310; f.time = 402; f.bestCombo = 5;
    f.pos = { x: 514, y: 84, z: -1090 };
    f.heading = 1 * DEG; f.roll = 0.04; f.pitch = -0.085;
    f.speed = 38; f.throttle = 0.34; f.fuel = 41; f.gear = true;
    f.verticalSpeed = -2.1;
    say(f, 'Short final — gear down, speed good. Flare over the numbers.', 10, 99);
  } else if (name === 'cockpit') {
    f.stage = 0; f.ringIndex = 1; f.score = 420; f.time = 31;
    f.pos = { x: 330, y: 338, z: -980 };
    f.heading = -18 * DEG; f.roll = 0.18; f.pitch = 0.03;
    f.speed = 57; f.throttle = 0.64; f.fuel = 93; f.verticalSpeed = 1.6;
    view = 'cockpit';
  }
  f.propPhase = 2.4;
}

if (shot) applyShot(shot);

let last = performance.now() / 1000;
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now() / 1000;
  let dt = Math.min(0.05, now - last);
  last = now;
  const renderNow = shot ? 12.5 : now;

  if (!shot) {
    if (mode === 'menu') {
      menuClock += dt;
      attractFlight(menuClock + 30);
    } else if (mode === 'flying') {
      // Sub-step the physics so fast frames and slow frames fly the same.
      const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
      const sub = dt / steps;
      for (let i = 0; i < steps; i++) {
        const events = stepFlight(flight, readInput(sub), sub, now);
        for (const event of events) {
          sound.play(event);
          if (event === 'finished' || event === 'crash') {
            mode = 'ended';
            if (flight.finished && flight.score > best) {
              best = flight.score;
              localStorage.setItem('cinder-post-best', String(best));
            }
            announce(flight.finished ? `Dawn run complete. Score ${flight.score}.`
                                     : `Flight ended. ${flight.crashReason}`);
          }
        }
        if (mode !== 'flying') break;
      }
      flight.shake = Math.max(0, flight.shake - dt * 1.6);
    }
  }

  const cam = renderer.draw(flight, world, view, renderNow, W, H,
    mode === 'menu' ? { planeDy: H * 0.16, planeScale: 0.72 } : {});
  if (mode === 'menu') {
    drawMenu(ctx, W, H, renderNow, selectedStage, best);
  } else {
    drawHud(ctx, flight, renderer, cam, W, H, shot ? 12.5 : now, view);
    if (mode === 'paused') drawPaused(ctx, W, H);
    if (mode === 'ended') drawEnd(ctx, flight, W, H, now);
  }
  sound.update(flight, mode === 'flying' && !flight.crashed);
}
requestAnimationFrame(frame);
