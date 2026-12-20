// hud.js — instruments and screens: compass tape, speed and altitude tapes,
// artificial horizon, engine cluster, minimap, mission card, menus and the
// end-of-run report. Everything is drawn on the same canvas as the world.
import { headingDeg, wrapAngle, DEG, targetOf } from './flight.js';
import { STAGES, RINGS, PADS, RUNWAY, terrainHeight } from './world.js';

const INK = '#f4ecd8';
const DIM = 'rgba(244,236,216,0.72)';
const GOLD = '#ffc23e';
const PANEL = 'rgba(16,24,40,0.58)';
const PANEL_EDGE = 'rgba(244,236,216,0.28)';

function panel(ctx, x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1;
  ctx.stroke();
}
function text(ctx, str, x, y, size, color = INK, align = 'left', weight = 600) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function fmtTime(seconds) {
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function drawHud(ctx, f, renderer, cam, w, h, now, view) {
  const u = Math.min(w, h) / 720; // unit scale off a 720p frame
  compassTape(ctx, f, w, u);
  speedTape(ctx, f, h, u);
  altitudeTape(ctx, f, w, h, u);
  horizonBall(ctx, f, w, h, u);
  engineCluster(ctx, f, w, h, u);
  missionCard(ctx, f, w, u);
  minimap(ctx, f, w, h, u);
  targetMarker(ctx, f, renderer, cam, w, h, u, now);
  centreReticle(ctx, f, w, h, u);
  warnings(ctx, f, w, h, u, now);
  if (f.message && now < f.messageUntil) {
    const tw = Math.min(w * 0.66, f.message.length * 9.2 * u + 70 * u);
    panel(ctx, (w - tw) / 2, h * 0.155, tw, 44 * u + 12, 10);
    text(ctx, f.message, w / 2, h * 0.155 + 22 * u + 6, 16.5 * u + 3, INK, 'center', 600);
  }
  text(ctx, view === 'cockpit' ? 'COCKPIT · C chase' : 'CHASE · C cockpit',
       w - 18 * u, h - 16 * u, 12 * u + 2, DIM, 'right', 500);
}

function compassTape(ctx, f, w, u) {
  const tw = 460 * u, x0 = (w - tw) / 2, y = 14 * u;
  panel(ctx, x0, y, tw, 46 * u, 10);
  const hdg = headingDeg(f.heading);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x0, y, tw, 46 * u, 10); ctx.clip();
  for (let d = -60; d <= 60; d += 5) {
    const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
    const x = w / 2 + (d - (hdg - Math.round(hdg / 5) * 5)) * (tw / 120);
    const major = deg % 30 === 0;
    ctx.strokeStyle = major ? INK : DIM;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 30 * u);
    ctx.lineTo(x, y + (major ? 18 : 24) * u);
    ctx.stroke();
    if (major) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[deg] ?? String(deg / 10).padStart(2, '0');
      text(ctx, label, x, y + 11 * u, 13 * u + 2, deg === 0 ? GOLD : INK, 'center', 700);
    }
  }
  ctx.restore();
  // Lubber line + digital heading.
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 7 * u, y + 46 * u);
  ctx.lineTo(w / 2 + 7 * u, y + 46 * u);
  ctx.lineTo(w / 2, y + 36 * u);
  ctx.closePath(); ctx.fill();
  text(ctx, `${String(Math.round(hdg)).padStart(3, '0')}°`, w / 2, y + 58 * u, 15 * u + 2, GOLD, 'center', 800);
}

function tape(ctx, x, y, tw, th, value, step, format, label, u, dangerBelow) {
  panel(ctx, x, y, tw, th, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, tw, th, 10); ctx.clip();
  const pxPer = th / (step * 6);
  const first = Math.floor((value - step * 3) / step) * step;
  for (let v = first; v <= value + step * 3; v += step) {
    const yy = y + th / 2 - (v - value) * pxPer;
    ctx.strokeStyle = DIM; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x + tw - 14 * u, yy); ctx.lineTo(x + tw - 4 * u, yy); ctx.stroke();
    text(ctx, format(v), x + tw - 18 * u, yy, 12.5 * u + 2,
         dangerBelow !== undefined && v < dangerBelow ? '#ff8a70' : DIM, 'right', 600);
  }
  ctx.restore();
  // Current-value box.
  ctx.beginPath(); ctx.roundRect(x - 3, y + th / 2 - 17 * u, tw + 6, 34 * u, 7);
  ctx.fillStyle = 'rgba(10,16,28,0.88)'; ctx.fill();
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.6; ctx.stroke();
  text(ctx, format(value, true), x + tw / 2, y + th / 2, 19 * u + 3, INK, 'center', 800);
  text(ctx, label, x + tw / 2, y - 13 * u, 11.5 * u + 2, DIM, 'center', 700);
}

function speedTape(ctx, f, h, u) {
  const knots = f.speed * 1.944;
  tape(ctx, 20 * u, h * 0.30, 86 * u, h * 0.34, knots, 20,
       (v, exact) => String(Math.max(0, Math.round(exact ? v : v))), 'SPEED · KT', u, 55);
  if (f.stalled) text(ctx, 'STALL', 63 * u, h * 0.30 + h * 0.34 + 20 * u, 15 * u + 2, '#ff6a55', 'center', 800);
}

function altitudeTape(ctx, f, w, h, u) {
  const feet = f.pos.y * 3.281;
  const tw = 96 * u;
  tape(ctx, w - 20 * u - tw, h * 0.30, tw, h * 0.34, feet, 200,
       v => String(Math.max(0, Math.round(v))), 'ALT · FT', u);
  const agl = Math.max(0, (f.pos.y - Math.max(terrainHeight(f.pos.x, f.pos.z), 0)) * 3.281);
  text(ctx, `AGL ${Math.round(agl)}`, w - 20 * u - tw / 2, h * 0.30 + h * 0.34 + 20 * u,
       13 * u + 2, agl < 300 ? '#ffb84d' : DIM, 'center', 700);
  const vs = Math.round((f.verticalSpeed || 0) * 196.85);
  text(ctx, `${vs >= 0 ? '▲' : '▼'} ${Math.abs(vs)} fpm`, w - 20 * u - tw / 2,
       h * 0.30 + h * 0.34 + 42 * u, 12.5 * u + 2, DIM, 'center', 600);
}

function horizonBall(ctx, f, w, h, u) {
  const cx = 92 * u, cy = h - 104 * u, r = 62 * u;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(f.roll);
  const pitchPx = f.pitch * r * 1.5;
  ctx.fillStyle = '#5d84a8';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#8a6a44';
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.strokeStyle = INK; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-r * 1.6, pitchPx); ctx.lineTo(r * 1.6, pitchPx); ctx.stroke();
  ctx.strokeStyle = 'rgba(244,236,216,0.75)'; ctx.lineWidth = 1.4;
  for (const deg of [-20, -10, 10, 20]) {
    const yy = pitchPx - deg * DEG * r * 1.5;
    const half = (deg % 20 === 0 ? 0.42 : 0.26) * r;
    ctx.beginPath(); ctx.moveTo(-half, yy); ctx.lineTo(half, yy); ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 2; ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = GOLD; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.18, cy); ctx.lineTo(cx - r * 0.18, cy + r * 0.14);
  ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.18, cy); ctx.lineTo(cx + r * 0.18, cy + r * 0.14);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fillStyle = GOLD; ctx.fill();
  text(ctx, 'ATTITUDE', cx, cy + r + 15 * u, 11 * u + 2, DIM, 'center', 700);
}

function bar(ctx, x, y, w, h, frac, color, label, valueText, u) {
  text(ctx, label, x, y + h / 2, 11.5 * u + 2, DIM, 'left', 700);
  const bx = x + 80 * u, bw = w - 80 * u - 52 * u;
  ctx.beginPath(); ctx.roundRect(bx, y, bw, h, h / 2);
  ctx.fillStyle = 'rgba(244,236,216,0.16)'; ctx.fill();
  ctx.beginPath(); ctx.roundRect(bx, y, Math.max(h, bw * Math.min(1, Math.max(0, frac))), h, h / 2);
  ctx.fillStyle = color; ctx.fill();
  text(ctx, valueText, x + w, y + h / 2, 12.5 * u + 2, INK, 'right', 700);
}

function engineCluster(ctx, f, w, h, u) {
  const pw = 300 * u, ph = 118 * u;
  const x = w / 2 - pw / 2, y = h - ph - 14 * u;
  panel(ctx, x, y, pw, ph, 12);
  bar(ctx, x + 14 * u, y + 12 * u, pw - 28 * u, 15 * u, f.throttle, GOLD,
      'THROTTLE', `${Math.round(f.throttle * 100)}%`, u);
  bar(ctx, x + 14 * u, y + 38 * u, pw - 28 * u, 15 * u, f.fuel / 100,
      f.fuel < 22 ? '#ff6a55' : '#7ec8e3', 'FUEL', `${Math.round(f.fuel)}%`, u);
  bar(ctx, x + 14 * u, y + 64 * u, pw - 28 * u, 15 * u, f.hull / 100,
      f.hull < 40 ? '#ff6a55' : '#8fd49a', 'HULL', `${Math.round(f.hull)}%`, u);
  const gearText = f.gear ? 'GEAR ▼ DOWN' : 'GEAR ▲ UP';
  text(ctx, gearText, x + 16 * u, y + ph - 15 * u, 12.5 * u + 2, f.gear ? '#8fd49a' : DIM, 'left', 800);
  text(ctx, f.brake ? 'BRAKE' : `WIND NW ${Math.round(f.wind * 1.944)} KT`,
       x + pw - 16 * u, y + ph - 15 * u, 12.5 * u + 2, f.brake ? '#ffb84d' : DIM, 'right', 700);
}

function missionCard(ctx, f, w, u) {
  const pw = 372 * u, x = 18 * u, y = 16 * u;
  panel(ctx, x, y, pw, 104 * u, 12);
  const stage = STAGES[Math.min(f.stage, STAGES.length - 1)];
  text(ctx, stage.title, x + 16 * u, y + 20 * u, 15 * u + 2, GOLD, 'left', 800);
  const progress = f.stage === 0 ? `${f.ringIndex} / ${RINGS.length} rings`
                 : f.stage === 1 ? `${f.padIndex} / ${PADS.length} delivered · ${f.parcels} aboard`
                 : 'land northbound, gear down';
  text(ctx, progress, x + 16 * u, y + 44 * u, 14 * u + 2, INK, 'left', 600);
  // Progress pips.
  const total = f.stage === 0 ? RINGS.length : f.stage === 1 ? PADS.length : 1;
  const done = f.stage === 0 ? f.ringIndex : f.stage === 1 ? f.padIndex : (f.touchedDown ? 1 : 0);
  for (let i = 0; i < total; i++) {
    ctx.beginPath();
    ctx.arc(x + 22 * u + i * 24 * u, y + 68 * u, 7.5 * u, 0, Math.PI * 2);
    ctx.fillStyle = i < done ? '#8fd49a' : i === done ? GOLD : 'rgba(244,236,216,0.25)';
    ctx.fill();
  }
  text(ctx, `SCORE ${f.score.toLocaleString('en-US')}`, x + pw - 16 * u, y + 20 * u, 15 * u + 2, INK, 'right', 800);
  text(ctx, `⏱ ${fmtTime(f.time)}`, x + pw - 16 * u, y + 44 * u, 13.5 * u + 2, DIM, 'right', 600);
  if (f.combo >= 2) text(ctx, `combo ×${f.combo}`, x + pw - 16 * u, y + 68 * u, 13 * u + 2, GOLD, 'right', 700);
  // Target bearing / distance line.
  const target = targetOf(f);
  if (target) {
    const dist = Math.hypot(target.x - f.pos.x, target.z - f.pos.z);
    const bearing = headingDeg(Math.atan2(target.x - f.pos.x, target.z - f.pos.z));
    text(ctx, `${target.label} · ${dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'} · brg ${String(Math.round(bearing)).padStart(3, '0')}°`,
         x + 16 * u, y + 90 * u, 12.5 * u + 2, DIM, 'left', 600);
  }
}

function minimap(ctx, f, w, h, u) {
  const size = 196 * u, x = w - size - 18 * u, y = 16 * u;
  panel(ctx, x, y, size, size + 26 * u, 12);
  const map = (wx, wz) => [x + size / 2 + (wx / 3600) * size, y + 13 * u + size / 2 - (wz / 3600) * size];
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 4, y + 4, size - 8, size + 18 * u, 9); ctx.clip();
  ctx.fillStyle = '#27506e';
  ctx.fillRect(x, y, size, size + 26 * u);
  // Island blobs (schematic, matching the heightfield's main masses).
  const blobs = [[-80, 60, 1180], [-680, 720, 520], [620, -420, 620], [2150, 1050, 430], [-2050, -1150, 380]];
  for (const [bx, bz, br] of blobs) {
    const [px, py] = map(bx, bz);
    ctx.beginPath(); ctx.arc(px, py, (br / 3600) * size, 0, Math.PI * 2);
    ctx.fillStyle = '#5d7d4e'; ctx.fill();
  }
  const [vx, vy] = map(-680, 720);
  ctx.beginPath(); ctx.arc(vx, vy, 7 * u, 0, Math.PI * 2);
  ctx.fillStyle = '#c4532e'; ctx.fill();
  // Runway tick.
  const [rx, ry] = map(RUNWAY.x, (RUNWAY.z0 + RUNWAY.z1) / 2);
  ctx.fillStyle = '#f4ecd8';
  ctx.fillRect(rx - 2 * u, ry - 16 * u, 4 * u, 32 * u);
  // Objectives.
  const dots = f.stage === 0 ? RINGS.map((r, i) => ({ x: r.x, z: r.z, i }))
             : f.stage === 1 ? PADS.map((p, i) => ({ x: p.x, z: p.z, i }))
             : [{ x: RUNWAY.x, z: -420, i: 0 }];
  const current = f.stage === 0 ? f.ringIndex : f.padIndex;
  for (const dot of dots) {
    const [px, py] = map(dot.x, dot.z);
    ctx.beginPath(); ctx.arc(px, py, dot.i === current ? 6 * u : 4 * u, 0, Math.PI * 2);
    ctx.fillStyle = dot.i < current ? '#8fd49a' : dot.i === current ? GOLD : 'rgba(244,236,216,0.8)';
    ctx.fill();
  }
  // The plane, as a heading arrow.
  const [px, py] = map(f.pos.x, f.pos.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(f.heading);
  ctx.beginPath();
  ctx.moveTo(0, -10 * u); ctx.lineTo(6 * u, 7 * u); ctx.lineTo(0, 3.5 * u); ctx.lineTo(-6 * u, 7 * u);
  ctx.closePath();
  ctx.fillStyle = '#fff6e0'; ctx.fill();
  ctx.strokeStyle = '#8a4a1c'; ctx.lineWidth = 1; ctx.stroke();
  ctx.restore();
  ctx.restore();
  text(ctx, 'ASHEN ISLES', x + size / 2, y + size + 14 * u, 11 * u + 2, DIM, 'center', 700);
  text(ctx, 'N', x + size - 14 * u, y + 15 * u, 12 * u + 2, GOLD, 'center', 800);
}

function targetMarker(ctx, f, renderer, cam, w, h, u, now) {
  const target = targetOf(f);
  if (!target) return;
  const p = renderer.project(cam, w, h, [target.x, target.y, target.z]);
  const dist = Math.hypot(target.x - f.pos.x, target.y - f.pos.y, target.z - f.pos.z);
  let mx, my, offscreen = false;
  if (p && p.x > 30 && p.x < w - 30 && p.y > 30 && p.y < h - 30) {
    mx = p.x; my = p.y;
  } else {
    // Clamp to a screen edge, pointing the way.
    const bearing = Math.atan2(target.x - f.pos.x, target.z - f.pos.z);
    const rel = wrapAngle(bearing - f.heading);
    mx = w / 2 + Math.sin(rel) * w * 0.40;
    my = h * 0.42 - Math.cos(rel) * h * 0.10 + (target.y < f.pos.y ? h * 0.16 : -h * 0.05);
    mx = Math.min(w - 70 * u, Math.max(70 * u, mx));
    my = Math.min(h - 90 * u, Math.max(90 * u, my));
    offscreen = true;
  }
  const pulse = 1 + 0.14 * Math.sin(now * 5);
  const r = 17 * u * pulse;
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2.4;
  ctx.strokeRect(-r / 1.4, -r / 1.4, r * 1.43, r * 1.43);
  ctx.restore();
  ctx.beginPath(); ctx.arc(mx, my, 3 * u, 0, Math.PI * 2);
  ctx.fillStyle = GOLD; ctx.fill();
  const label = `${target.label} · ${dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'}`;
  const tw = ctx.measureText(label).width;
  panel(ctx, mx - tw / 2 - 34 * u, my + r + 6 * u, tw + 68 * u, 26 * u, 7);
  text(ctx, label, mx, my + r + 19 * u, 12.5 * u + 2, INK, 'center', 700);
  if (offscreen) text(ctx, '›', mx, my - r - 12 * u, 20 * u, GOLD, 'center', 800);
}

function centreReticle(ctx, f, w, h, u) {
  const cx = w / 2, cy = h * 0.46;
  ctx.strokeStyle = 'rgba(244,236,216,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 34 * u, cy); ctx.lineTo(cx - 13 * u, cy);
  ctx.moveTo(cx + 13 * u, cy); ctx.lineTo(cx + 34 * u, cy);
  ctx.moveTo(cx, cy - 20 * u); ctx.lineTo(cx, cy - 9 * u);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 3.2 * u, 0, Math.PI * 2);
  ctx.fillStyle = GOLD; ctx.fill();
  // Flight-path marker: where the velocity vector is actually taking you.
  const fpmY = cy - (f.verticalSpeed || 0) * 2.4 * u;
  ctx.strokeStyle = '#8fd49a'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.arc(cx, fpmY, 9 * u, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 17 * u, fpmY); ctx.lineTo(cx - 9 * u, fpmY);
  ctx.moveTo(cx + 9 * u, fpmY); ctx.lineTo(cx + 17 * u, fpmY);
  ctx.stroke();
}

function warnings(ctx, f, w, h, u, now) {
  const list = [];
  const agl = f.pos.y - Math.max(terrainHeight(f.pos.x, f.pos.z), 0);
  if (f.stalled) list.push(['STALL — nose down, add power', '#ff6a55']);
  else if (agl < 90 && (f.verticalSpeed || 0) < -7) list.push(['SINK RATE', '#ff6a55']);
  else if (agl < 70 && f.stage !== 2) list.push(['TERRAIN', '#ffb84d']);
  if (f.fuel < 18 && f.fuel > 0) list.push(['FUEL LOW — land to refuel', '#ffb84d']);
  if (f.fuel <= 0) list.push(['ENGINE OUT — glide to the runway', '#ff6a55']);
  if (f.stage === 2 && agl < 260 && !f.gear) list.push(['GEAR — press G', '#ffb84d']);
  list.slice(0, 2).forEach(([msg, color], i) => {
    if (Math.sin(now * 7) < -0.55 && i === 0) return; // blink the worst one
    const y = h * 0.235 + i * 40 * u;
    panel(ctx, w / 2 - 190 * u, y, 380 * u, 34 * u, 8);
    text(ctx, `⚠ ${msg}`, w / 2, y + 17 * u, 15 * u + 2, color, 'center', 800);
  });
}

// ---------- Screens ----------

export function drawMenu(ctx, w, h, now, selectedStage, best) {
  const u = Math.min(w, h) / 720;
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, 'rgba(10,18,36,0.42)');
  shade.addColorStop(0.55, 'rgba(10,18,36,0.10)');
  shade.addColorStop(1, 'rgba(10,18,36,0.55)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  text(ctx, '✉  THE ASHEN ISLES POSTAL SERVICE PRESENTS', w / 2, h * 0.085, 15 * u + 2, GOLD, 'center', 800);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 18 * u;
  ctx.shadowOffsetY = 4 * u;
  text(ctx, 'CINDER POST', w / 2, h * 0.175, 92 * u, '#fff6e0', 'center', 900);
  ctx.restore();
  text(ctx, 'Dawn Courier of the Ashen Isles', w / 2, h * 0.245, 27 * u + 2, INK, 'center', 600);
  text(ctx, 'Thread the signal rings, drop the mail, and bring her home before the kettle boils.',
       w / 2, h * 0.295, 16.5 * u + 2, DIM, 'center', 500);

  // Mission select cards.
  const cardW = Math.min(330 * u, w * 0.27), cardH = 168 * u, gap = 22 * u;
  const totalW = cardW * 3 + gap * 2;
  STAGES.forEach((stage, i) => {
    const x = (w - totalW) / 2 + i * (cardW + gap), y = h * 0.365;
    const selected = i === selectedStage;
    ctx.beginPath(); ctx.roundRect(x, y, cardW, cardH, 14 * u);
    ctx.fillStyle = selected ? 'rgba(84,52,18,0.78)' : 'rgba(16,24,40,0.66)';
    ctx.fill();
    ctx.strokeStyle = selected ? GOLD : PANEL_EDGE;
    ctx.lineWidth = selected ? 2.6 : 1.2;
    ctx.stroke();
    text(ctx, ['◉', '✉', '🛬'][i], x + cardW / 2, y + 34 * u, 30 * u, selected ? GOLD : INK, 'center', 700);
    text(ctx, stage.title, x + cardW / 2, y + 72 * u, 16.5 * u + 2, selected ? GOLD : INK, 'center', 800);
    wrapText(ctx, stage.brief, x + cardW / 2, y + 98 * u, cardW - 36 * u, 13.5 * u + 2, DIM, 19 * u);
    text(ctx, `press ${i + 1}`, x + cardW / 2, y + cardH - 16 * u, 12 * u + 2, DIM, 'center', 600);
  });

  const pulse = 0.72 + 0.28 * Math.sin(now * 3.2);
  ctx.save();
  ctx.globalAlpha = pulse;
  text(ctx, '▶  PRESS ENTER TO FLY THE DAWN RUN', w / 2, h * 0.635, 24 * u + 2, GOLD, 'center', 900);
  ctx.restore();
  if (best > 0) text(ctx, `best dawn run so far: ${best.toLocaleString('en-US')}`, w / 2, h * 0.685, 15 * u + 2, DIM, 'center', 600);

  // Controls card.
  const cw = Math.min(880 * u, w * 0.92), ch = 128 * u;
  panel(ctx, (w - cw) / 2, h - ch - 26 * u, cw, ch, 14);
  const rows = [
    ['← →  or  A / D', 'bank & turn'], ['↑ ↓', 'climb / descend'],
    ['W / S', 'throttle'], ['Q / E', 'rudder'],
    ['F', 'drop parcel'], ['G', 'landing gear'],
    ['B', 'brake'], ['C', 'camera'],
    ['mouse drag', 'steer'], ['P · R · M', 'pause / restart / mute'],
  ];
  rows.forEach(([key, what], i) => {
    const col = i % 5, row = Math.floor(i / 5);
    const x = (w - cw) / 2 + 26 * u + col * (cw - 40 * u) / 5;
    const y = h - ch - 26 * u + 38 * u + row * 52 * u;
    text(ctx, key, x, y, 14.5 * u + 2, GOLD, 'left', 800);
    text(ctx, what, x, y + 22 * u, 12.5 * u + 2, DIM, 'left', 500);
  });
}

function wrapText(ctx, str, cx, y, maxWidth, size, color, lineHeight) {
  ctx.font = `500 ${size}px system-ui, sans-serif`;
  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) { lines.push(line); line = word; }
    else line = trial;
  }
  if (line) lines.push(line);
  lines.slice(0, 3).forEach((l, i) => text(ctx, l, cx, y + i * lineHeight, size, color, 'center', 500));
}

export function drawEnd(ctx, f, w, h, now) {
  const u = Math.min(w, h) / 720;
  ctx.fillStyle = f.crashed ? 'rgba(40,10,8,0.52)' : 'rgba(10,26,20,0.48)';
  ctx.fillRect(0, 0, w, h);
  const pw = Math.min(680 * u, w * 0.9), ph = 430 * u;
  const x = (w - pw) / 2, y = (h - ph) / 2;
  panel(ctx, x, y, pw, ph, 18);
  if (f.finished) {
    text(ctx, '✉  DAWN RUN COMPLETE', w / 2, y + 52 * u, 34 * u + 2, GOLD, 'center', 900);
    text(ctx, f.grade, w / 2, y + 96 * u, 21 * u + 2, INK, 'center', 700);
    const lines = [
      ['Rings threaded', `${f.ringIndex} / ${RINGS.length}`],
      ['Parcels delivered', `${f.padIndex} / ${PADS.length}`],
      ['Best combo', `×${f.bestCombo}`],
      ['Time aloft', fmtTime(f.time)],
      ['Fuel remaining bonus', `+${f.finalBreakdown?.fuelBonus ?? 0}`],
      ['Airframe intact bonus', `+${f.finalBreakdown?.hullBonus ?? 0}`],
    ];
    lines.forEach(([label, value], i) => {
      const ly = y + 140 * u + i * 34 * u;
      text(ctx, label, x + 60 * u, ly, 16 * u + 2, DIM, 'left', 600);
      text(ctx, value, x + pw - 60 * u, ly, 16 * u + 2, INK, 'right', 800);
    });
    text(ctx, `FINAL SCORE  ${f.score.toLocaleString('en-US')}`, w / 2, y + ph - 76 * u, 27 * u + 2, GOLD, 'center', 900);
  } else {
    text(ctx, '✕  DAWN RUN INTERRUPTED', w / 2, y + 56 * u, 32 * u + 2, '#ff8a70', 'center', 900);
    wrapText(ctx, f.crashReason, w / 2, y + 112 * u, pw - 120 * u, 18 * u + 2, INK, 27 * u);
    const lines = [
      ['Rings threaded', `${f.ringIndex} / ${RINGS.length}`],
      ['Parcels delivered', `${f.padIndex} / ${PADS.length}`],
      ['Time aloft', fmtTime(f.time)],
      ['Score banked', f.score.toLocaleString('en-US')],
    ];
    lines.forEach(([label, value], i) => {
      const ly = y + 196 * u + i * 36 * u;
      text(ctx, label, x + 60 * u, ly, 16 * u + 2, DIM, 'left', 600);
      text(ctx, value, x + pw - 60 * u, ly, 16 * u + 2, INK, 'right', 800);
    });
  }
  const pulse = 0.72 + 0.28 * Math.sin(now * 3.2);
  ctx.save(); ctx.globalAlpha = pulse;
  text(ctx, 'PRESS ENTER TO FLY AGAIN · ESC FOR THE MENU', w / 2, y + ph - 30 * u, 15.5 * u + 2, GOLD, 'center', 800);
  ctx.restore();
}

export function drawPaused(ctx, w, h) {
  const u = Math.min(w, h) / 720;
  ctx.fillStyle = 'rgba(10,16,30,0.55)';
  ctx.fillRect(0, 0, w, h);
  text(ctx, '⏸  PAUSED', w / 2, h * 0.42, 44 * u, INK, 'center', 900);
  text(ctx, 'The mail waits. Press P to resume, R to restart the run.', w / 2, h * 0.50, 17 * u + 2, DIM, 'center', 600);
}
