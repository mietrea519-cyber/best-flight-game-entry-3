// flight.js — the little courier plane: throttle discipline, stall, wind,
// fuel and hull, parcel ballistics, and the landing / crash verdicts.
import { terrainHeight, isOnRunway, RUNWAY, RINGS, PADS, STAGES } from './world.js';

export const DEG = Math.PI / 180;
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
export function headingDeg(h) {
  return ((h / DEG) % 360 + 360) % 360;
}

export function newFlight(stageIndex = 0) {
  return {
    // Airborne south of the island at dawn, mail aboard, tank full.
    pos: { x: 520, y: 300, z: -1750 },
    heading: 0, pitch: 0.02, roll: 0,
    speed: 56, throttle: 0.62,          // m/s and 0..1
    fuel: 100, hull: 100, gear: false, brake: false,
    stage: stageIndex, ringIndex: 0, padIndex: 0, parcels: 6,
    score: 0, time: 0, stageTime: 0,
    parcelsFalling: [], message: '', messageUntil: 0,
    stalled: false, wind: 4.5, windFrom: 305 * DEG, // a dawn north-westerly
    touchedDown: null, finished: false, crashed: false, crashReason: '',
    shake: 0, propPhase: 0, bestCombo: 0, combo: 0,
  };
}

export function say(f, text, now, seconds = 3.2) {
  f.message = text; f.messageUntil = now + seconds;
}

export function targetOf(f) {
  if (f.stage === 0) { const r = RINGS[f.ringIndex]; return r && { ...r, label: `Ring ${f.ringIndex + 1}/8` }; }
  if (f.stage === 1) { const p = PADS[f.padIndex];
    return p && { x: p.x, y: terrainHeight(p.x, p.z) + 4, z: p.z, label: p.name }; }
  return { x: RUNWAY.x, y: RUNWAY.y, z: -420, label: 'Home runway' };
}

const GRAVITY = 9.81;

// Advance the flight by dt seconds. `input` carries the pilot's hands:
// pitchIn / rollIn / rudderIn in -1..1, throttleDelta, and one-shot flags
// the caller clears (drop, gearToggle). Events come back as strings so the
// caller can play sounds and announce them.
export function stepFlight(f, input, dt, now) {
  const events = [];
  if (f.finished || f.crashed) return events;
  f.time += dt; f.stageTime += dt;
  f.propPhase += dt * (14 + f.throttle * 46);

  // Throttle lever and engine.
  f.throttle = Math.min(1, Math.max(0, f.throttle + input.throttleDelta * dt));
  const engineOn = f.fuel > 0;
  if (engineOn) f.fuel = Math.max(0, f.fuel - dt * (0.16 + f.throttle * 0.55));
  const thrust = engineOn ? f.throttle * 16.5 : 0;

  // Control authority fades as the wing unloads near the stall.
  const authority = Math.min(1, Math.max(0.18, (f.speed - 16) / 26));
  const targetRoll = input.rollIn * 1.05;
  f.roll += (targetRoll - f.roll) * Math.min(1, dt * 3.4 * authority + dt * 0.6);
  // Pitch stick sets a target attitude (release returns toward level), which
  // keeps keyboard flares and climbs predictable instead of winding up.
  const targetPitch = input.pitchIn > 0 ? input.pitchIn * 0.40 : input.pitchIn * 0.46;
  const pitchRate = (0.55 + Math.abs(targetPitch - f.pitch) * 1.6) * authority;
  f.pitch += Math.max(-pitchRate * dt, Math.min(pitchRate * dt, targetPitch - f.pitch));
  f.pitch = Math.min(0.62, Math.max(-0.66, f.pitch));
  // A banked wing turns the nose; rudder trims it.
  const turnRate = (GRAVITY * Math.tan(f.roll) / Math.max(24, f.speed)) * 1.9
                 + input.rudderIn * 0.16 * authority;
  f.heading = wrapAngle(f.heading + turnRate * dt);

  // Energy: thrust against drag, gravity along the flight path, gear and brake drag.
  const drag = 0.0032 * f.speed * f.speed + (f.gear ? 0.8 : 0) + (f.brake ? 5.5 : 0)
             + Math.abs(f.roll) * 1.1;
  f.speed += (thrust - drag - GRAVITY * Math.sin(f.pitch)) * dt;
  f.speed = Math.min(118, Math.max(f.touchedDown ? 0 : 8, f.speed));

  // Stall: nose drops, wing rocks, lift goes away until speed returns.
  const stallSpeed = 27 + Math.abs(f.roll) * 7;
  const wasStalled = f.stalled;
  f.stalled = !f.touchedDown && f.speed < stallSpeed;
  if (f.stalled) {
    f.pitch -= dt * 0.34;
    f.roll += Math.sin(now * 9) * dt * 0.35;
    if (!wasStalled) events.push('stall');
  }

  // Move through the air, then let the wind push the whole picture sideways.
  const cp = Math.cos(f.pitch);
  const vx = Math.sin(f.heading) * cp * f.speed;
  const vz = Math.cos(f.heading) * cp * f.speed;
  let vy = Math.sin(f.pitch) * f.speed;
  // The wing settles as speed bleeds off in the flare, before the full stall.
  if (!f.touchedDown && f.speed < 38) vy -= (38 - f.speed) * 0.36;
  if (f.touchedDown) vy = 0;
  if (f.stalled) vy -= (stallSpeed - f.speed) * 0.45;
  const windFactor = f.touchedDown ? 0 : 1; // tyres grip; the wind stops mattering
  const windX = -Math.sin(f.windFrom) * f.wind * windFactor;
  const windZ = -Math.cos(f.windFrom) * f.wind * windFactor;
  if (f.touchedDown) {
    // Ground roll tracks straight unless the pilot steers with rudder.
    const straight = Math.abs(wrapAngle(f.heading)) < Math.PI / 2 ? 0 : Math.PI;
    f.heading = wrapAngle(f.heading + wrapAngle(straight - f.heading) * Math.min(1, dt * 1.4)
                          + input.rudderIn * dt * 0.35);
    f.roll *= Math.max(0, 1 - dt * 3);
  }
  f.pos.x += (vx + windX) * dt;
  f.pos.z += (vz + windZ) * dt;
  f.pos.y += vy * dt;
  f.verticalSpeed = vy;
  if (f.pos.y > 1500) { f.pos.y = 1500; f.pitch = Math.min(f.pitch, 0); }
  const bound = 3400;
  f.pos.x = Math.min(bound, Math.max(-bound, f.pos.x));
  f.pos.z = Math.min(bound, Math.max(-bound, f.pos.z));

  if (input.gearToggle) { f.gear = !f.gear; events.push(f.gear ? 'gear-down' : 'gear-up'); }
  f.brake = !!input.brake;

  // Parcels: released with the plane's velocity, then gravity and a little drag.
  if (input.drop && f.stage === 1 && f.parcels > 0) {
    f.parcels--;
    f.parcelsFalling.push({ x: f.pos.x, y: f.pos.y - 3, z: f.pos.z,
                            vx, vy: vy - 1, vz, spin: 0 });
    events.push('drop');
  }
  for (const p of f.parcelsFalling) {
    p.vy -= GRAVITY * dt;
    p.vx *= (1 - 0.22 * dt); p.vz *= (1 - 0.22 * dt);
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.spin += dt * 3;
    const ground = Math.max(terrainHeight(p.x, p.z), 0);
    if (p.y <= ground + 1.2 && !p.landed) {
      p.landed = true; p.y = ground + 1.2;
      const pad = PADS[f.padIndex];
      const dist = pad ? Math.hypot(p.x - pad.x, p.z - pad.z) : 9999;
      if (pad && dist <= 62) {
        const points = Math.round(600 - dist * 6);
        f.score += points; f.combo++; f.bestCombo = Math.max(f.bestCombo, f.combo);
        say(f, `Mail delivered to ${pad.name} — ${Math.round(dist)} m from the pad centre. +${points}`, now, 4);
        events.push('delivered');
        f.padIndex++;
        if (f.padIndex >= PADS.length) advanceStage(f, now, events);
      } else {
        f.combo = 0;
        say(f, `Parcel down ${Math.round(dist)} m from the pad. ${f.parcels} left — lead it less, fly lower.`, now, 4);
        events.push('missed');
        if (f.parcels <= 0 && f.padIndex < PADS.length) {
          // Out of parcels: the leg still ends, scored on what arrived.
          say(f, 'Out of parcels. The postmaster will hear of this — bring her home.', now, 5);
          advanceStage(f, now, events);
        }
      }
    }
  }
  f.parcelsFalling = f.parcelsFalling.filter(p => !p.landed || now - (p.landedAt ??= now) < 6);

  // Rings: crossing near the centre of the gold ring counts.
  if (f.stage === 0) {
    const ring = RINGS[f.ringIndex];
    if (ring) {
      const d = Math.hypot(f.pos.x - ring.x, f.pos.y - ring.y, f.pos.z - ring.z);
      if (d < 46) {
        const centred = Math.max(0, 1 - d / 46);
        const points = 250 + Math.round(350 * centred);
        f.score += points; f.combo++; f.bestCombo = Math.max(f.bestCombo, f.combo);
        say(f, `Ring ${f.ringIndex + 1} threaded${centred > 0.7 ? ' — dead centre' : ''}. +${points}`, now);
        events.push('ring');
        f.ringIndex++;
        if (f.ringIndex >= RINGS.length) advanceStage(f, now, events);
      }
    }
  }

  // Ground contact: a landing, a bounce, or the end of the story.
  const groundY = Math.max(terrainHeight(f.pos.x, f.pos.z), 0);
  const gearHeight = f.gear ? 2.6 : 1.1;
  if (f.pos.y <= groundY + gearHeight) {
    const onRunway = isOnRunway(f.pos.x, f.pos.z, 4);
    const aligned = Math.abs(wrapAngle(f.heading)) < 0.22 || Math.abs(wrapAngle(f.heading - Math.PI)) < 0.22;
    const gentle = vy > -5.6 && f.speed < 52 && Math.abs(f.roll) < 0.3;
    if (onRunway && f.gear && aligned && (gentle || f.touchedDown)) {
      f.pos.y = groundY + gearHeight;
      f.pitch *= 0.4; f.roll *= 0.5;
      f.speed = Math.max(0, f.speed - dt * (f.brake ? 16 : 6));
      f.throttle = Math.min(f.throttle, 0.25);
      if (!f.touchedDown) {
        f.touchedDown = { sink: vy, speed: f.speed, at: now };
        events.push('touchdown');
        const quality = vy > -1.6 ? 'greased' : vy > -2.8 ? 'firm' : 'thumped';
        say(f, `Touchdown — ${quality} it at ${Math.round(f.speed * 1.94)} kt. Brake with B.`, now, 4);
      }
      if (f.speed < 4 && f.stage === 2) finishRun(f, now, events);
      if (f.speed < 4 && f.stage < 2) { // refuel and go again
        f.fuel = 100; f.hull = Math.min(100, f.hull + 30);
        say(f, 'Refuelled and patched. Throttle up (W) and climb away.', now, 4);
        f.touchedDown = null; events.push('refuel');
      }
    } else if (onRunway && !f.gear && vy > -3 && f.speed < 46) {
      crash(f, 'Belly landing — the gear was still up. The mail survived; the paint did not.', events);
    } else if (groundY <= 0.5 && !onRunway) {
      crash(f, 'Ditched in the bay. The harbour boat fished out pilot and post alike.', events);
    } else if (vy > -6 && f.speed < 40 && Math.abs(f.roll) < 0.45) {
      // Rough-field arrival: survivable, expensive.
      f.hull -= 34; f.shake = 1; f.pos.y = groundY + gearHeight + 1;
      f.speed *= 0.45; f.pitch = Math.abs(f.pitch) * 0.3;
      say(f, 'Rough-field arrival! Hull patched with optimism. Climb away gently.', now, 4);
      events.push('rough');
      if (f.hull <= 0) crash(f, 'One arrival too many — the airframe gave up on the hillside.', events);
    } else {
      crash(f, groundY > 300
        ? 'Into the volcano shoulder. The Ashen Isles keep their mail today.'
        : 'Hard impact with the hillside. Dawn patrol ends early.', events);
    }
  }
  if (f.fuel <= 0 && !f.warnedFuel) {
    f.warnedFuel = true;
    say(f, 'Tank dry — you are a glider now. Trade height for speed and find the runway.', now, 5);
    events.push('fuel-out');
  }
  return events;
}

function advanceStage(f, now, events) {
  const bonus = Math.max(0, 900 - Math.round(f.stageTime) * 4);
  f.score += bonus;
  f.stage++; f.stageTime = 0; f.combo = 0;
  if (f.stage >= STAGES.length) return;
  say(f, `${STAGES[f.stage].title} — ${STAGES[f.stage].brief} (leg bonus +${bonus})`, now, 6);
  events.push('stage');
}

function finishRun(f, now, events) {
  f.finished = true;
  const fuelBonus = Math.round(f.fuel * 6);
  const hullBonus = Math.round(f.hull * 4);
  f.score += fuelBonus + hullBonus;
  f.grade = f.score >= 5200 ? 'S — Postmaster of the Dawn'
          : f.score >= 4200 ? 'A — First-Class Courier'
          : f.score >= 3200 ? 'B — Reliable Post'
          : f.score >= 2000 ? 'C — Second-Class, Still Delivered'
          : 'D — The Mail Mostly Arrived';
  f.finalBreakdown = { fuelBonus, hullBonus };
  events.push('finished');
}

function crash(f, reason, events) {
  f.crashed = true; f.crashReason = reason; f.shake = 1.4;
  events.push('crash');
}
