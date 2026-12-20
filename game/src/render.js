// render.js — a hand-rolled 3D painter: dawn sky, heightfield island, sea,
// landmarks, rings and pads, and the courier plane in chase or cockpit view.
// No library, no images: every polygon below is drawn from the world data.
import { terrainHeight, RUNWAY, RINGS, PADS, SEA_Y } from './world.js';
import { wrapAngle, DEG } from './flight.js';

const SUN = { x: -0.55, y: 0.34, z: 0.76 }; // low dawn sun in the north-east

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function css(c, alpha = 1) {
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${alpha})`;
}
const FOG = [246, 205, 168];
function fogged(color, dist) {
  const t = Math.min(1, Math.max(0, (dist - 900) / 3400));
  return mix(color, FOG, t * 0.82);
}

export class Renderer {
  constructor(canvas) {
    this.ctx = canvas.getContext('2d');
    this.canvas = canvas;
  }

  // Build the camera basis from the flight state. Chase view sits behind and
  // above the plane; cockpit view sits at the pilot's eyes.
  camera(f, view, now, shake) {
    const cp = Math.cos(f.pitch), sp = Math.sin(f.pitch);
    const fwd = [Math.sin(f.heading) * cp, sp, Math.cos(f.heading) * cp];
    let right = [Math.cos(f.heading), 0, -Math.sin(f.heading)];
    // Up completes the frame: fwd × right (north × east = up).
    let up = [
      fwd[1] * right[2] - fwd[2] * right[1],
      fwd[2] * right[0] - fwd[0] * right[2],
      fwd[0] * right[1] - fwd[1] * right[0],
    ];
    // Roll the camera a little less than the plane so the horizon stays readable.
    const cr = Math.cos(-f.roll * 0.55), sr = Math.sin(-f.roll * 0.55);
    const r2 = right.map((v, i) => v * cr + up[i] * sr);
    const u2 = up.map((v, i) => v * cr - right[i] * sr);
    right = r2; up = u2;
    const back = view === 'cockpit' ? -1.5 : 30;
    const lift = view === 'cockpit' ? 2.2 : 9.5;
    const bob = Math.sin(now * 2.1) * 0.35 + (shake > 0 ? (Math.random() - 0.5) * shake * 2.2 : 0);
    return {
      pos: [f.pos.x - fwd[0] * back + up[0] * lift,
            f.pos.y - fwd[1] * back + up[1] * lift + bob,
            f.pos.z - fwd[2] * back + up[2] * lift],
      fwd, right, up,
    };
  }

  project(cam, w, h, p) {
    const dx = p[0] - cam.pos[0], dy = p[1] - cam.pos[1], dz = p[2] - cam.pos[2];
    const z = dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2];
    if (z < 2) return null;
    const x = dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2];
    const y = dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2];
    const focal = h * 1.05;
    return { x: w / 2 + (x / z) * focal, y: h / 2 - (y / z) * focal, z, scale: focal / z };
  }

  poly(ctx, cam, w, h, points, fill, stroke) {
    const pts = [];
    let dist = 0;
    for (const p of points) {
      const q = this.project(cam, w, h, p);
      if (!q) return;
      pts.push(q); dist += q.z;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
    return dist / pts.length;
  }

  draw(f, world, view, now, w, h, opts = {}) {
    const ctx = this.ctx;
    const cam = this.camera(f, view, now, f.shake);
    this.sky(ctx, cam, w, h, now);
    const drawList = [];
    this.collectSea(drawList, cam);
    this.collectTerrain(drawList, cam, f);
    this.collectRunway(drawList, cam, f, now);
    this.collectObjects(drawList, cam, world, f, now);
    this.collectTargets(drawList, cam, f, now);
    drawList.sort((a, b) => b.dist - a.dist);
    for (const item of drawList) item.draw(ctx, cam, w, h);
    this.drawClouds(ctx, cam, world, w, h, now);
    this.drawBirds(ctx, cam, world, w, h, now);
    if (view === 'chase') this.drawPlane(ctx, f, w, h, now, opts.planeDy || 0, opts.planeScale || 1);
    else this.drawCockpit(ctx, f, w, h, now);
    // Dawn vignette + a whisper of film grain warmth at the edges.
    const grad = ctx.createRadialGradient(w / 2, h / 2, h * 0.42, w / 2, h / 2, h * 0.95);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(24,16,38,0.34)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    return cam;
  }

  sky(ctx, cam, w, h, now) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#27406e');
    grad.addColorStop(0.34, '#5d74a8');
    grad.addColorStop(0.55, '#c98d7a');
    grad.addColorStop(0.68, '#f6c98f');
    grad.addColorStop(0.78, '#f9dcb2');
    grad.addColorStop(1, '#e8b98a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    // Stars fading out up top, and the sun disc with its halo.
    ctx.fillStyle = 'rgba(255,244,220,0.75)';
    for (let i = 0; i < 70; i++) {
      const sx = ((i * 173.3) % w), sy = ((i * 97.7) % (h * 0.34));
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(now * 0.7 + i));
      ctx.globalAlpha = tw * (1 - sy / (h * 0.4));
      ctx.fillRect(sx, sy, 1.6, 1.6);
    }
    ctx.globalAlpha = 1;
    const sunDir = [SUN.x * 6000, SUN.y * 6000, SUN.z * 6000];
    const sp = this.project(cam, w, h,
      [cam.pos[0] + sunDir[0], cam.pos[1] + sunDir[1], cam.pos[2] + sunDir[2]]);
    if (sp) {
      const halo = ctx.createRadialGradient(sp.x, sp.y, 4, sp.x, sp.y, h * 0.55);
      halo.addColorStop(0, 'rgba(255,226,160,0.95)');
      halo.addColorStop(0.12, 'rgba(255,196,120,0.55)');
      halo.addColorStop(1, 'rgba(255,180,110,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, w, h);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, h * 0.045, 0, Math.PI * 2);
      ctx.fillStyle = '#fff3d0';
      ctx.fill();
    }
  }

  collectSea(list, cam) {
    // One huge quad; the sparkle comes from sun-glitter strips drawn on top.
    const R = 9000, cx = cam.pos[0], cz = cam.pos[2];
    list.push({ dist: 8000, draw: (ctx, c, w, h) => {
      this.poly(ctx, c, w, h,
        [[cx - R, SEA_Y, cz - R], [cx + R, SEA_Y, cz - R],
         [cx + R, SEA_Y, cz + R], [cx - R, SEA_Y, cz + R]],
        '#2e5f7e');
    }});
    for (let i = 0; i < 26; i++) {
      const gx = cx + Math.sin(i * 12.9898) * 2600 + SUN.x * (300 + i * 90);
      const gz = cz + Math.cos(i * 7.233) * 2600 + SUN.z * (300 + i * 90);
      const len = 90 + (i % 5) * 55;
      list.push({ dist: 6000 - i * 40, draw: (ctx, c, w, h) => {
        this.poly(ctx, c, w, h,
          [[gx - len, 0.4, gz], [gx + len, 0.4, gz + 14],
           [gx + len * 0.7, 0.4, gz + 30], [gx - len * 0.7, 0.4, gz + 16]],
          'rgba(255,205,140,0.20)');
      }});
    }
  }

  terrainColor(x, z, y, slope) {
    let base;
    if (y < 2) base = [196, 172, 128];                    // wet sand
    else if (y < 14) base = [222, 196, 146];              // beach
    else if (y < 90) base = [104, 148, 84];               // low grass
    else if (y < 210) base = [82, 128, 74];               // high grass
    else if (y < 330) base = [110, 104, 88];              // rock
    else base = [128, 112, 104];                          // ash
    // Airfield shelf and town terrace stay grassy, not beach.
    if (y > 4 && y < 26 && Math.hypot(x - RUNWAY.x, z + 515) < 620) base = [118, 148, 88];
    if (y > 4 && y < 30 && Math.hypot(x - 760, z + 60) < 330) base = [126, 150, 92];
    // Farm patchwork in the south-west, harbour scrub in the east.
    if (Math.hypot(x + 420, z + 760) < 330 && y > 12 && y < 90) {
      const cell = (Math.floor(x / 150) + Math.floor(z / 150)) % 3;
      base = [[150, 164, 82], [190, 172, 96], [112, 152, 78]][Math.abs(cell)];
    }
    if (slope > 0.55) base = mix(base, [96, 88, 82], Math.min(0.75, slope - 0.4));
    const shade = 0.86 + 0.28 * Math.max(0, Math.min(1, y / 420));
    return [base[0] * shade, base[1] * shade, base[2] * shade];
  }

  collectTerrain(list, cam, f) {
    // Heightfield mesh centred near the plane, coarser far away. Two rings:
    // a detailed inner patch and a wide outer sheet for the horizon.
    const patches = [
      { step: 62, extent: 1500 }, { step: 170, extent: 3400 },
    ];
    const cx = Math.round(f.pos.x / 62) * 62, cz = Math.round(f.pos.z / 62) * 62;
    for (const { step, extent } of patches) {
      const n = Math.floor(extent / step);
      for (let i = -n; i < n; i++) {
        for (let j = -n; j < n; j++) {
          const x0 = cx + i * step, z0 = cz + j * step;
          const x1 = x0 + step, z1 = z0 + step;
          const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
          const distCam = Math.hypot(mx - cam.pos[0], mz - cam.pos[2]);
          if (distCam > extent + 500) continue;
          if (step > 100 && distCam < 1350) continue; // inner patch covers it
          const h00 = terrainHeight(x0, z0), h10 = terrainHeight(x1, z0);
          const h01 = terrainHeight(x0, z1), h11 = terrainHeight(x1, z1);
          const my = (h00 + h10 + h01 + h11) / 4;
          if (my < -18) continue; // deep sea floor: the sea quad covers it
          const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / step;
          const color = css(fogged(this.terrainColor(mx, mz, my, slope), distCam));
          const quad = [[x0, h00, z0], [x1, h10, z0], [x1, h11, z1], [x0, h01, z1]];
          list.push({ dist: distCam, draw: (ctx, c, w, h) => this.poly(ctx, c, w, h, quad, color) });
        }
      }
    }
  }

  collectRunway(list, cam, f, now) {
    const { x, z0, z1, halfWidth, y } = RUNWAY;
    const dist = Math.hypot(x - cam.pos[0], (z0 + z1) / 2 - cam.pos[2]);
    list.push({ dist: dist - 4, draw: (ctx, c, w, h) => {
      // Apron, strip, threshold bars, centreline dashes, edge lights.
      this.poly(ctx, c, w, h,
        [[x - 70, y + 0.2, z0 - 30], [x + 96, y + 0.2, z0 - 30],
         [x + 96, y + 0.2, z1 + 40], [x - 70, y + 0.2, z1 + 40]], '#8d8578');
      this.poly(ctx, c, w, h,
        [[x - halfWidth, y + 0.5, z0], [x + halfWidth, y + 0.5, z0],
         [x + halfWidth, y + 0.5, z1], [x - halfWidth, y + 0.5, z1]], '#3c4048');
      for (let i = 0; i < 6; i++) {
        const bx = x - halfWidth + 6 + i * 8.4;
        this.poly(ctx, c, w, h,
          [[bx, y + 0.7, z0 + 8], [bx + 4.4, y + 0.7, z0 + 8],
           [bx + 4.4, y + 0.7, z0 + 52], [bx, y + 0.7, z0 + 52]], '#f2ead8');
      }
      for (let z = z0 + 90; z < z1 - 40; z += 74) {
        this.poly(ctx, c, w, h,
          [[x - 1.6, y + 0.7, z], [x + 1.6, y + 0.7, z],
           [x + 1.6, y + 0.7, z + 38], [x - 1.6, y + 0.7, z + 38]], '#f7f0dc');
      }
      const blink = 0.65 + 0.35 * Math.sin(now * 4);
      for (let z = z0; z <= z1; z += 86) {
        for (const side of [-1, 1]) {
          const p = this.project(c, w, h, [x + side * (halfWidth + 5), y + 1.6, z]);
          if (!p) continue;
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(1.4, 0.55 * p.scale), 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255,214,130,${blink})`;
          ctx.fill();
        }
      }
      // Hangar + windsock beside the apron.
      this.box(ctx, c, w, h, x + 62, y, z1 - 90, 44, 20, 58, 0, '#b8a888', '#8a4a30');
      const sock = this.project(c, w, h, [x - 46, y + 17, z0 + 120]);
      const sockBase = this.project(c, w, h, [x - 46, y, z0 + 120]);
      if (sock && sockBase) {
        ctx.strokeStyle = '#e8e0cc'; ctx.lineWidth = Math.max(1, sock.scale * 0.3);
        ctx.beginPath(); ctx.moveTo(sockBase.x, sockBase.y); ctx.lineTo(sock.x, sock.y); ctx.stroke();
        ctx.fillStyle = '#e06a2c';
        ctx.beginPath();
        ctx.moveTo(sock.x, sock.y - 3 * sock.scale * 0.4);
        ctx.lineTo(sock.x + 13 * sock.scale * 0.4, sock.y + 2 * sock.scale * 0.4);
        ctx.lineTo(sock.x, sock.y + 3.4 * sock.scale * 0.4);
        ctx.closePath(); ctx.fill();
      }
    }});
  }

  // Axis-aligned-ish box with a gable roof, drawn as three visible faces.
  box(ctx, cam, w, h, x, y, z, bw, bh, bd, rot, wall, roof) {
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const corner = (lx, ly, lz) => [x + lx * cos - lz * sin, y + ly, z + lx * sin + lz * cos];
    const faces = [
      { pts: [corner(-bw/2,0,bd/2), corner(bw/2,0,bd/2), corner(bw/2,bh,bd/2), corner(-bw/2,bh,bd/2)], fill: wall },
      { pts: [corner(bw/2,0,-bd/2), corner(bw/2,0,bd/2), corner(bw/2,bh,bd/2), corner(bw/2,bh,-bd/2)], fill: shade(wall, 0.78) },
      { pts: [corner(-bw/2,0,-bd/2), corner(-bw/2,0,bd/2), corner(-bw/2,bh,bd/2), corner(-bw/2,bh,-bd/2)], fill: shade(wall, 0.88) },
      { pts: [corner(-bw/2-2,bh,bd/2+2), corner(bw/2+2,bh,bd/2+2), corner(0,bh+bh*0.55,0)], fill: roof },
      { pts: [corner(bw/2+2,bh,-bd/2-2), corner(-bw/2-2,bh,-bd/2-2), corner(0,bh+bh*0.55,0)], fill: shade(roof, 0.8) },
      { pts: [corner(bw/2+2,bh,bd/2+2), corner(bw/2+2,bh,-bd/2-2), corner(0,bh+bh*0.55,0)], fill: shade(roof, 0.92) },
      { pts: [corner(-bw/2-2,bh,-bd/2-2), corner(-bw/2-2,bh,bd/2+2), corner(0,bh+bh*0.55,0)], fill: shade(roof, 0.7) },
    ];
    faces.sort((a, b) => avgDist(cam, b.pts) - avgDist(cam, a.pts));
    for (const face of faces) this.poly(ctx, cam, w, h, face.pts, face.fill);
    // Lit windows on the sunward face — dawn, kettles on.
    const win = this.project(cam, w, h, corner(0, bh * 0.55, bd / 2 + 0.4));
    if (win && win.scale > 0.55) {
      ctx.fillStyle = 'rgba(255,206,120,0.95)';
      const s = Math.max(1.6, win.scale * 1.7);
      ctx.fillRect(win.x - s * 1.7, win.y - s * 0.6, s, s * 1.2);
      ctx.fillRect(win.x + s * 0.8, win.y - s * 0.6, s, s * 1.2);
    }
  }

  collectObjects(list, cam, world, f, now) {
    const near = (x, z, max) => Math.hypot(x - cam.pos[0], z - cam.pos[2]) < max;
    for (const t of world.trees) {
      if (!near(t.x, t.z, 2100)) continue;
      const dist = Math.hypot(t.x - cam.pos[0], t.z - cam.pos[2]);
      list.push({ dist, draw: (ctx, c, w, h) => {
        const base = this.project(c, w, h, [t.x, t.y, t.z]);
        const top = this.project(c, w, h, [t.x, t.y + 21 * t.s, t.z]);
        if (!base || !top) return;
        const width = Math.max(1.2, 6.4 * t.s * base.scale);
        const greens = ['#2e5d3a', '#38684a', '#2a5436', '#43754e'];
        ctx.fillStyle = greens[(t.hue * 4) | 0];
        ctx.beginPath();
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(base.x - width, base.y);
        ctx.lineTo(base.x + width, base.y);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,190,120,0.20)';
        ctx.beginPath();
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(base.x + width * 0.15, base.y);
        ctx.lineTo(base.x + width, base.y);
        ctx.closePath(); ctx.fill();
      }});
    }
    for (const house of world.houses) {
      if (!near(house.x, house.z, 2600)) continue;
      const dist = Math.hypot(house.x - cam.pos[0], house.z - cam.pos[2]);
      list.push({ dist, draw: (ctx, c, w, h) =>
        this.box(ctx, c, w, h, house.x, house.y - 1, house.z, house.w, house.h, house.d, house.rot, house.wall, house.roof) });
    }
    for (const rock of world.rocks) {
      if (!near(rock.x, rock.z, 1900)) continue;
      const dist = Math.hypot(rock.x - cam.pos[0], rock.z - cam.pos[2]);
      list.push({ dist, draw: (ctx, c, w, h) => {
        const a = rock.rot, s = rock.s;
        this.poly(ctx, c, w, h, [
          [rock.x + Math.cos(a) * s, rock.y, rock.z + Math.sin(a) * s],
          [rock.x + Math.cos(a + 2.2) * s, rock.y, rock.z + Math.sin(a + 2.2) * s],
          [rock.x, rock.y + s * 0.85, rock.z],
        ], '#6e655c');
        this.poly(ctx, c, w, h, [
          [rock.x + Math.cos(a + 2.2) * s, rock.y, rock.z + Math.sin(a + 2.2) * s],
          [rock.x + Math.cos(a + 4.2) * s, rock.y, rock.z + Math.sin(a + 4.2) * s],
          [rock.x, rock.y + s * 0.85, rock.z],
        ], '#857a6e');
      }});
    }
    for (const boat of world.boats) {
      if (!near(boat.x, boat.z, 3000)) continue;
      const dist = Math.hypot(boat.x - cam.pos[0], boat.z - cam.pos[2]);
      list.push({ dist, draw: (ctx, c, w, h) => {
        const bobY = Math.sin(now * 0.9 + boat.rot * 4) * 0.7;
        const cos = Math.cos(boat.rot), sin = Math.sin(boat.rot);
        const pt = (lx, ly, lz) => [boat.x + lx * cos - lz * sin, ly + bobY, boat.z + lx * sin + lz * cos];
        this.poly(ctx, c, w, h, [pt(-16, 1, -4), pt(18, 1, 0), pt(-16, 1, 4), pt(-19, 3.4, 0)],
          boat.hue > 0.5 ? '#a84a34' : '#3e6a8a');
        this.poly(ctx, c, w, h, [pt(1, 3, 0), pt(1, 30, 0), pt(15, 4, 0)], 'rgba(248,240,222,0.96)');
        this.poly(ctx, c, w, h, [pt(-1, 3, 0), pt(-1, 26, 0), pt(-13, 4, 0)], 'rgba(238,226,200,0.94)');
      }});
    }
    for (const turbine of world.turbines) {
      if (!near(turbine.x, turbine.z, 3400)) continue;
      const dist = Math.hypot(turbine.x - cam.pos[0], turbine.z - cam.pos[2]);
      list.push({ dist, draw: (ctx, c, w, h) => {
        const base = this.project(c, w, h, [turbine.x, turbine.y, turbine.z]);
        const hub = this.project(c, w, h, [turbine.x, turbine.y + 74, turbine.z]);
        if (!base || !hub) return;
        ctx.strokeStyle = '#e9e4d8';
        ctx.lineWidth = Math.max(1, hub.scale * 1.5);
        ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(hub.x, hub.y); ctx.stroke();
        ctx.strokeStyle = 'rgba(244,240,230,0.95)';
        ctx.lineWidth = Math.max(1, hub.scale * 0.9);
        for (let b = 0; b < 3; b++) {
          const ang = now * 1.5 + turbine.phase + b * (Math.PI * 2 / 3);
          ctx.beginPath();
          ctx.moveTo(hub.x, hub.y);
          ctx.lineTo(hub.x + Math.cos(ang) * 34 * hub.scale, hub.y + Math.sin(ang) * 34 * hub.scale);
          ctx.stroke();
        }
      }});
    }
    // Lighthouse on the east point, lamp sweeping.
    const lh = world.lighthouse;
    const lhDist = Math.hypot(lh.x - cam.pos[0], lh.z - cam.pos[2]);
    const lhBaseY = Math.max(terrainHeight(lh.x, lh.z), 2);
    list.push({ dist: lhDist, draw: (ctx, c, w, h) => {
      const bands = ['#f2ead8', '#c23b2a', '#f2ead8', '#c23b2a', '#f2ead8'];
      for (let i = 0; i < 5; i++) {
        const y0 = lhBaseY + i * 13, r0 = 9 - i * 0.9, r1 = 9 - (i + 1) * 0.9;
        this.poly(ctx, c, w, h,
          [[lh.x - r0, y0, lh.z], [lh.x + r0, y0, lh.z],
           [lh.x + r1, y0 + 13, lh.z], [lh.x - r1, y0 + 13, lh.z]], bands[i]);
      }
      const lamp = this.project(c, w, h, [lh.x, lhBaseY + 70, lh.z]);
      if (lamp) {
        ctx.fillStyle = '#2c3444';
        const s = Math.max(2, lamp.scale * 6);
        ctx.fillRect(lamp.x - s / 2, lamp.y - s * 0.7, s, s * 0.9);
        const sweep = 0.35 + 0.65 * Math.abs(Math.sin(now * 0.55));
        const glow = ctx.createRadialGradient(lamp.x, lamp.y, 1, lamp.x, lamp.y, s * 7);
        glow.addColorStop(0, `rgba(255,230,160,${0.85 * sweep})`);
        glow.addColorStop(1, 'rgba(255,220,140,0)');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(lamp.x, lamp.y, s * 7, 0, Math.PI * 2); ctx.fill();
      }
    }});
    // Volcano crater: ember glow and a lazy smoke column.
    const crater = world.crater;
    const craterY = terrainHeight(crater.x, crater.z);
    list.push({ dist: Math.hypot(crater.x - cam.pos[0], crater.z - cam.pos[2]) - 30,
      draw: (ctx, c, w, h) => {
        const mouth = this.project(c, w, h, [crater.x, craterY + 6, crater.z]);
        if (mouth) {
          const pulse = 0.75 + 0.25 * Math.sin(now * 2.3);
          const glow = ctx.createRadialGradient(mouth.x, mouth.y, 1, mouth.x, mouth.y, 46 * mouth.scale + 8);
          glow.addColorStop(0, `rgba(255,140,60,${0.8 * pulse})`);
          glow.addColorStop(0.5, 'rgba(220,80,40,0.35)');
          glow.addColorStop(1, 'rgba(200,60,30,0)');
          ctx.fillStyle = glow;
          ctx.beginPath(); ctx.arc(mouth.x, mouth.y, 46 * mouth.scale + 8, 0, Math.PI * 2); ctx.fill();
        }
        for (let i = 0; i < 9; i++) {
          const rise = ((now * 14 + i * 47) % 420);
          const p = this.project(c, w, h,
            [crater.x + rise * 0.32 + Math.sin(i * 2.4) * 18, craterY + 24 + rise, crater.z + rise * 0.1]);
          if (!p) continue;
          const r = (16 + rise * 0.16) * p.scale;
          ctx.fillStyle = `rgba(238,226,216,${0.30 * (1 - rise / 460)})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(2, r), 0, Math.PI * 2); ctx.fill();
        }
      }});
    // Falling / landed parcels with their little parachutes.
    for (const parcel of f.parcelsFalling) {
      const dist = Math.hypot(parcel.x - cam.pos[0], parcel.z - cam.pos[2]);
      list.push({ dist, draw: (ctx, c, w, h) => {
        const p = this.project(c, w, h, [parcel.x, parcel.y, parcel.z]);
        if (!p) return;
        const s = Math.max(2.5, p.scale * 2.6);
        if (!parcel.landed) {
          ctx.fillStyle = '#e8b23a';
          ctx.beginPath();
          ctx.arc(p.x, p.y - s * 2.1, s * 2.3, Math.PI, 0);
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = 'rgba(60,44,30,0.8)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(p.x - s * 2.2, p.y - s * 2.1); ctx.lineTo(p.x, p.y - s * 0.4);
          ctx.moveTo(p.x + s * 2.2, p.y - s * 2.1); ctx.lineTo(p.x, p.y - s * 0.4);
          ctx.stroke();
        }
        ctx.fillStyle = '#a8733c';
        ctx.fillRect(p.x - s * 0.8, p.y - s * 0.5, s * 1.6, s * 1.1);
        ctx.fillStyle = '#f3e3c2';
        ctx.fillRect(p.x - s * 0.8, p.y - s * 0.12, s * 1.6, s * 0.22);
      }});
    }
  }

  collectTargets(list, cam, f, now) {
    if (f.stage === 0) {
      RINGS.forEach((ring, i) => {
        const dist = Math.hypot(ring.x - cam.pos[0], ring.z - cam.pos[2]);
        const isNext = i === f.ringIndex, done = i < f.ringIndex;
        list.push({ dist, draw: (ctx, c, w, h) => {
          // Ring faces the incoming pilot: its plane is set by the leg direction.
          const prev = i === 0 ? { x: 520, z: -1750 } : RINGS[i - 1];
          const heading = Math.atan2(ring.x - prev.x, ring.z - prev.z);
          const rx = Math.cos(heading), rz = -Math.sin(heading);
          const radius = 34;
          const pts = [];
          for (let k = 0; k <= 28; k++) {
            const a = (k / 28) * Math.PI * 2;
            pts.push([ring.x + rx * Math.cos(a) * radius,
                      ring.y + Math.sin(a) * radius,
                      ring.z + rz * Math.cos(a) * radius]);
          }
          const projected = pts.map(p => this.project(c, w, h, p));
          if (projected.some(p => !p)) return;
          const scale = projected[0].scale;
          ctx.beginPath();
          projected.forEach((p, k) => k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
          ctx.closePath();
          if (isNext) {
            ctx.strokeStyle = 'rgba(255,190,60,0.35)';
            ctx.lineWidth = Math.max(3, scale * 5.5);
            ctx.stroke();
            ctx.strokeStyle = '#ffc23e';
          } else if (done) ctx.strokeStyle = 'rgba(140,220,150,0.55)';
          else ctx.strokeStyle = 'rgba(240,240,235,0.75)';
          ctx.lineWidth = Math.max(1.6, scale * (isNext ? 2.6 : 1.7));
          ctx.stroke();
          // Buoy lights around the rim.
          for (let k = 0; k < 8; k++) {
            const p = projected[(k * 3.5) | 0];
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(1.3, scale * 1.1), 0, Math.PI * 2);
            ctx.fillStyle = isNext && Math.sin(now * 6 + k) > 0 ? '#fff2c0' : '#ffb84d';
            ctx.fill();
          }
          if (isNext) {
            const centre = this.project(c, w, h, [ring.x, ring.y + radius + 16, ring.z]);
            if (centre) {
              ctx.fillStyle = '#ffe9b0';
              ctx.font = `700 ${Math.max(12, Math.min(26, scale * 13))}px system-ui, sans-serif`;
              ctx.textAlign = 'center';
              ctx.fillText(`▼ ${i + 1}`, centre.x, centre.y);
            }
          }
        }});
      });
    }
    if (f.stage === 1) {
      PADS.forEach((pad, i) => {
        const y = terrainHeight(pad.x, pad.z);
        const dist = Math.hypot(pad.x - cam.pos[0], pad.z - cam.pos[2]);
        const isNext = i === f.padIndex, done = i < f.padIndex;
        list.push({ dist: dist - 6, draw: (ctx, c, w, h) => {
          const ringPts = [];
          for (let k = 0; k <= 30; k++) {
            const a = (k / 30) * Math.PI * 2;
            const px = pad.x + Math.cos(a) * 46, pz = pad.z + Math.sin(a) * 46;
            ringPts.push([px, Math.max(terrainHeight(px, pz), y) + 1.2, pz]);
          }
          this.poly(ctx, c, w, h, ringPts,
            done ? 'rgba(120,220,150,0.30)' : isNext ? 'rgba(255,194,62,0.38)' : 'rgba(240,240,235,0.20)');
          const centre = this.project(c, w, h, [pad.x, y + 2, pad.z]);
          if (centre && centre.scale > 0.22) {
            ctx.fillStyle = isNext ? '#5a3c08' : 'rgba(40,40,40,0.8)';
            ctx.font = `800 ${Math.max(13, Math.min(54, centre.scale * 34))}px system-ui, sans-serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(done ? '✓' : '✉', centre.x, centre.y);
          }
          if (isNext) {
            // Light pillar so the pad reads from a long way off.
            const top = this.project(c, w, h, [pad.x, y + 230, pad.z]);
            if (centre && top) {
              const beam = ctx.createLinearGradient(0, top.y, 0, centre.y);
              beam.addColorStop(0, 'rgba(255,210,100,0)');
              beam.addColorStop(1, 'rgba(255,210,100,0.34)');
              ctx.fillStyle = beam;
              const bw = Math.max(3, centre.scale * 15);
              ctx.fillRect(centre.x - bw / 2, top.y, bw, centre.y - top.y);
            }
          }
        }});
      });
    }
  }

  drawClouds(ctx, cam, world, w, h, now) {
    const sorted = [...world.clouds]
      .map(cloud => ({ cloud, d: Math.hypot(cloud.x - cam.pos[0], cloud.z - cam.pos[2]) }))
      .sort((a, b) => b.d - a.d);
    for (const { cloud, d } of sorted) {
      if (d > 5200) continue;
      const driftX = ((cloud.x + now * cloud.drift + 3400) % 6800) - 3400;
      const p = this.project(cam, w, h, [driftX, cloud.y, cloud.z]);
      if (!p) continue;
      const s = cloud.s * p.scale;
      if (s < 4) continue;
      const alpha = Math.min(0.5, 620 / Math.max(600, d));
      for (let puff = 0; puff < 5; puff++) {
        const ox = (puff - 2) * s * 0.34, oy = Math.sin(puff * 2.2) * s * 0.07;
        const r = s * (0.30 - Math.abs(puff - 2) * 0.045);
        const g = ctx.createRadialGradient(p.x + ox, p.y + oy - r * 0.3, r * 0.1, p.x + ox, p.y + oy, r);
        g.addColorStop(0, `rgba(255,238,224,${alpha})`);
        g.addColorStop(0.7, `rgba(250,214,196,${alpha * 0.75})`);
        g.addColorStop(1, 'rgba(246,205,185,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x + ox, p.y + oy, r, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  drawBirds(ctx, cam, world, w, h, now) {
    ctx.strokeStyle = 'rgba(38,44,66,0.85)';
    for (const bird of world.birds) {
      const a = bird.phase + now * bird.speed;
      const x = bird.cx + Math.cos(a) * bird.r;
      const z = bird.cz + Math.sin(a) * bird.r;
      const p = this.project(cam, w, h, [x, bird.y + Math.sin(now * 0.8 + bird.phase) * 6, z]);
      if (!p || p.scale < 0.05) continue;
      const s = Math.max(2, p.scale * 3.2);
      const flap = Math.sin(now * 9 + bird.phase * 7) * s * 0.55;
      ctx.lineWidth = Math.max(1, s * 0.22);
      ctx.beginPath();
      ctx.moveTo(p.x - s, p.y - flap);
      ctx.quadraticCurveTo(p.x - s * 0.3, p.y + s * 0.25, p.x, p.y);
      ctx.quadraticCurveTo(p.x + s * 0.3, p.y + s * 0.25, p.x + s, p.y - flap);
      ctx.stroke();
    }
  }

  // The courier herself, drawn big in chase view: cream-and-cinder paint,
  // parcel panniers, a spinning prop disc and gear that drops when asked.
  drawPlane(ctx, f, w, h, now, dy = 0, scaleMul = 1) {
    const cx = w / 2, cy = h * 0.70 + dy;
    const s = Math.min(w, h) / 560 * scaleMul;
    const bank = -f.roll * 0.82;
    const pitchShift = f.pitch * h * 0.10;
    ctx.save();
    ctx.translate(cx, cy + pitchShift);
    ctx.rotate(bank);
    ctx.scale(s, s);
    // Soft shadow of the wings on the slipstream — a dark blurred echo.
    ctx.fillStyle = 'rgba(20,26,44,0.18)';
    ctx.beginPath(); ctx.ellipse(0, 44, 252, 30, 0, 0, Math.PI * 2); ctx.fill();
    // Main wing (high-wing monoplane, seen from behind-above).
    const wing = (side) => {
      ctx.beginPath();
      ctx.moveTo(side * 26, -16);
      ctx.lineTo(side * 258, 12 + Math.abs(f.roll) * 6);
      ctx.quadraticCurveTo(side * 272, 20, side * 254, 34);
      ctx.lineTo(side * 30, 26);
      ctx.closePath();
    };
    wing(-1); ctx.fillStyle = '#e8dcc0'; ctx.fill();
    wing(1); ctx.fillStyle = '#f4ead2'; ctx.fill();
    // Cinder-red wing tips and cheatline stripes.
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 208, 6);
      ctx.lineTo(side * 258, 12 + Math.abs(f.roll) * 6);
      ctx.quadraticCurveTo(side * 272, 20, side * 254, 34);
      ctx.lineTo(side * 206, 30);
      ctx.closePath();
      ctx.fillStyle = '#c23b2a'; ctx.fill();
      ctx.fillStyle = '#2e5f7e';
      ctx.fillRect(side > 0 ? 60 : -196, 8, 136, 7);
      // Aileron hinge line.
      ctx.strokeStyle = 'rgba(90,70,50,0.45)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(side * 120, 22); ctx.lineTo(side * 238, 30); ctx.stroke();
      // Nav lights: red left, green right, strobing.
      const strobe = (now % 1.1) < 0.09;
      ctx.beginPath();
      ctx.arc(side * 262, 22, strobe ? 7 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = side < 0 ? '#ff4a3a' : '#3ae08a';
      ctx.fill();
      if (strobe) {
        ctx.beginPath(); ctx.arc(side * 262, 22, 15, 0, Math.PI * 2);
        ctx.fillStyle = side < 0 ? 'rgba(255,74,58,0.25)' : 'rgba(58,224,138,0.25)';
        ctx.fill();
      }
    }
    // Tailplane and fin, close to camera at the bottom of the frame.
    ctx.beginPath();
    ctx.moveTo(-96, 108); ctx.lineTo(96, 108); ctx.lineTo(78, 128); ctx.lineTo(-78, 128);
    ctx.closePath(); ctx.fillStyle = '#e2d4b4'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-7, 122); ctx.lineTo(0, 52); ctx.lineTo(9, 122);
    ctx.closePath(); ctx.fillStyle = '#c23b2a'; ctx.fill();
    ctx.fillStyle = '#f7ecd4';
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('✉', 1, 104);
    // Fuselage tapering away to the prop.
    const body = ctx.createLinearGradient(-40, 0, 40, 0);
    body.addColorStop(0, '#d9c9a4'); body.addColorStop(0.5, '#f7ecd4'); body.addColorStop(1, '#e3d2ac');
    ctx.beginPath();
    ctx.moveTo(-30, 118);
    ctx.quadraticCurveTo(-44, 30, -30, -34);
    ctx.quadraticCurveTo(-16, -74, 0, -78);
    ctx.quadraticCurveTo(16, -74, 30, -34);
    ctx.quadraticCurveTo(44, 30, 30, 118);
    ctx.quadraticCurveTo(0, 132, -30, 118);
    ctx.closePath(); ctx.fillStyle = body; ctx.fill();
    // Cheatline + registration.
    ctx.fillStyle = '#c23b2a';
    ctx.beginPath();
    ctx.moveTo(-38, 44); ctx.quadraticCurveTo(0, 34, 38, 44);
    ctx.lineTo(36, 58); ctx.quadraticCurveTo(0, 48, -36, 58);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#4a3b28';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('CP-DAWN', 0, 86);
    // Parcel panniers under the wings.
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#a8733c';
      ctx.beginPath();
      ctx.roundRect(side * 74 - 21, 30, 42, 30, 6);
      ctx.fill();
      ctx.fillStyle = '#f3e3c2';
      ctx.fillRect(side * 74 - 21, 42, 42, 6);
      ctx.fillStyle = '#5a3c1c';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.fillText('✉', side * 74, 56);
    }
    // Canopy glass with dawn reflection, pilot silhouette inside.
    const glass = ctx.createLinearGradient(0, -64, 0, -6);
    glass.addColorStop(0, '#bfe0f2'); glass.addColorStop(0.55, '#5d84a8'); glass.addColorStop(1, '#33506e');
    ctx.beginPath();
    ctx.moveTo(-24, -6);
    ctx.quadraticCurveTo(-27, -52, 0, -60);
    ctx.quadraticCurveTo(27, -52, 24, -6);
    ctx.quadraticCurveTo(0, 4, -24, -6);
    ctx.closePath(); ctx.fillStyle = glass; ctx.fill();
    ctx.fillStyle = 'rgba(30,34,52,0.85)';
    ctx.beginPath(); ctx.arc(0, -30, 10.5, 0, Math.PI * 2); ctx.fill(); // head
    ctx.beginPath(); ctx.ellipse(0, -8, 15, 10, 0, Math.PI, 0); ctx.fill(); // shoulders
    ctx.strokeStyle = 'rgba(255,226,170,0.9)'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-17, -48); ctx.quadraticCurveTo(-6, -57, 8, -54); ctx.stroke();
    // Prop disc + spinner, blur strength follows the throttle.
    const propR = 58;
    ctx.beginPath();
    ctx.ellipse(0, -80, propR, propR * 0.30, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(40,36,34,${0.10 + f.throttle * 0.16})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(52,44,40,${0.35 + f.throttle * 0.4})`;
    ctx.lineWidth = 5;
    for (let b = 0; b < 2; b++) {
      const a = f.propPhase + b * Math.PI;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * -propR, -80 + Math.sin(a) * -propR * 0.30);
      ctx.lineTo(Math.cos(a) * propR, -80 + Math.sin(a) * propR * 0.30);
      ctx.stroke();
    }
    ctx.beginPath(); ctx.ellipse(0, -80, 11, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#c23b2a'; ctx.fill();
    // Landing gear.
    if (f.gear) {
      ctx.strokeStyle = '#4c4438'; ctx.lineWidth = 6;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 24, 52); ctx.lineTo(side * 44, 96); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(side * 46, 104, 11, 15, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#26262c'; ctx.fill();
        ctx.beginPath(); ctx.ellipse(side * 46, 104, 5, 7, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#cfc4a8'; ctx.fill();
      }
      ctx.beginPath(); ctx.moveTo(0, -52); ctx.lineTo(0, -26); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, -20, 7, 10, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#26262c'; ctx.fill();
    }
    ctx.restore();
  }

  drawCockpit(ctx, f, w, h, now) {
    // Panel, glareshield, yoke and window posts over the same 3D world.
    const panelY = h * 0.76;
    ctx.fillStyle = '#232a36';
    ctx.beginPath();
    ctx.moveTo(0, h); ctx.lineTo(0, panelY + 30);
    ctx.quadraticCurveTo(w / 2, panelY - 46, w, panelY + 30);
    ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#313b4a';
    ctx.fillRect(0, panelY + 26, w, 5);
    // Window posts.
    ctx.strokeStyle = '#1c222d';
    ctx.lineWidth = Math.max(10, w * 0.014);
    ctx.beginPath();
    ctx.moveTo(w * 0.06, h); ctx.lineTo(w * 0.20, 0);
    ctx.moveTo(w * 0.94, h); ctx.lineTo(w * 0.80, 0);
    ctx.moveTo(w / 2, panelY - 30); ctx.lineTo(w / 2, 0);
    ctx.stroke();
    // Round gauges with lit faces.
    const gauges = [
      ['RPM', f.throttle], ['OIL', 0.72], ['FUEL', f.fuel / 100],
      ['AMP', 0.58 + f.throttle * 0.2], ['VAC', 0.66], ['CHT', 0.4 + f.throttle * 0.45],
    ];
    gauges.forEach(([label, value], i) => {
      const gx = w * (0.30 + i * 0.08), gy = panelY + h * 0.085;
      const r = Math.min(w, h) * 0.036;
      ctx.beginPath(); ctx.arc(gx, gy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#10151f'; ctx.fill();
      ctx.strokeStyle = '#8fa3b8'; ctx.lineWidth = 2; ctx.stroke();
      for (let tick = 0; tick <= 8; tick++) {
        const a = Math.PI * 0.75 + tick * Math.PI * 1.5 / 8;
        ctx.beginPath();
        ctx.moveTo(gx + Math.cos(a) * r * 0.78, gy + Math.sin(a) * r * 0.78);
        ctx.lineTo(gx + Math.cos(a) * r * 0.92, gy + Math.sin(a) * r * 0.92);
        ctx.strokeStyle = '#cfe0ee'; ctx.lineWidth = 1.4; ctx.stroke();
      }
      const na = Math.PI * 0.75 + Math.min(1, value) * Math.PI * 1.5;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + Math.cos(na) * r * 0.8, gy + Math.sin(na) * r * 0.8);
      ctx.strokeStyle = '#ffb84d'; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.fillStyle = '#cfe0ee';
      ctx.font = `600 ${Math.max(9, r * 0.34)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(label, gx, gy + r * 0.62);
    });
    // Yoke, turning with the bank.
    ctx.save();
    ctx.translate(w / 2, h * 0.97);
    ctx.rotate(-f.roll * 0.7);
    ctx.strokeStyle = '#141a24';
    ctx.lineWidth = Math.max(9, w * 0.011);
    ctx.beginPath();
    ctx.moveTo(-w * 0.085, 0);
    ctx.quadraticCurveTo(-w * 0.09, -h * 0.075, -w * 0.035, -h * 0.08);
    ctx.lineTo(w * 0.035, -h * 0.08);
    ctx.quadraticCurveTo(w * 0.09, -h * 0.075, w * 0.085, 0);
    ctx.stroke();
    ctx.restore();
    // A parcel on the coaming and a route card taped to the panel.
    ctx.fillStyle = '#a8733c';
    ctx.fillRect(w * 0.135, panelY + h * 0.035, w * 0.055, h * 0.055);
    ctx.fillStyle = '#f3e3c2';
    ctx.fillRect(w * 0.135, panelY + h * 0.058, w * 0.055, 4);
    ctx.save();
    ctx.translate(w * 0.845, panelY + h * 0.075);
    ctx.rotate(0.06);
    ctx.fillStyle = '#f6ecd4';
    ctx.fillRect(-w * 0.038, -h * 0.045, w * 0.076, h * 0.09);
    ctx.fillStyle = '#4a3b28';
    ctx.font = `700 ${Math.max(9, h * 0.016)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('DAWN RUN', 0, -h * 0.02);
    ctx.font = `500 ${Math.max(8, h * 0.013)}px system-ui, sans-serif`;
    ctx.fillText('rings → pads', 0, h * 0.004);
    ctx.fillText('→ home. Fuel!', 0, h * 0.026);
    ctx.restore();
  }
}

function avgDist(cam, pts) {
  let sum = 0;
  for (const p of pts) sum += Math.hypot(p[0] - cam.pos[0], p[1] - cam.pos[1], p[2] - cam.pos[2]);
  return sum / pts.length;
}
function shade(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, ((n >> 16) & 255) * factor) | 0;
  const g = Math.min(255, ((n >> 8) & 255) * factor) | 0;
  const b = Math.min(255, (n & 255) * factor) | 0;
  return `rgb(${r},${g},${b})`;
}
export { wrapAngle, DEG };
