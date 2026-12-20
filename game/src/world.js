// world.js — the Ashen Isles: analytic terrain, placed landmarks, mission data.
// Coordinates: x east, z north, y up, all in metres. Heading 0 is north (+z).

export const RUNWAY = { x: 520, z0: -860, z1: -170, halfWidth: 26, y: 9 };
export const SEA_Y = 0;

function gauss(x, z, cx, cz, radius, height) {
  const dx = x - cx, dz = z - cz;
  const d2 = (dx * dx + dz * dz) / (radius * radius);
  return height * Math.exp(-d2 * 1.65);
}
function smoothstep(a, b, v) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Height of the land at a point. A broad main island, a steep ash volcano with a
// crater bowl in the north-west, rolling farm hills in the south, two satellite
// islets, and a flattened shelf carrying the runway and the harbour town.
export function terrainHeight(x, z) {
  let h = -26;
  h += gauss(x, z, -80, 60, 1500, 215);          // main island body
  h += gauss(x, z, 620, -420, 780, 120);         // south-east shoulder
  h += gauss(x, z, -980, -520, 720, 130);        // south-west hills
  h += gauss(x, z, 240, 980, 820, 150);          // northern ridge
  // Volcano: cone plus a crater dip at the summit.
  const vx = x + 680, vz = z - 720;
  const vd = Math.hypot(vx, vz);
  h += 470 * Math.exp(-(vd * vd) / (560 * 560));
  h -= 95 * Math.exp(-(vd * vd) / (150 * 150));
  // Satellite islets.
  h += gauss(x, z, 2150, 1050, 520, 150);
  h += gauss(x, z, -2050, -1150, 460, 120);
  h += gauss(x, z, 1750, -1500, 380, 80);
  // Gentle detail so slopes are not billiard-smooth.
  h += 7 * Math.sin(x * 0.011 + z * 0.006) * Math.cos(z * 0.009 - x * 0.004);
  h += 3.5 * Math.sin(x * 0.045) * Math.sin(z * 0.038);
  // Flatten the airfield shelf and the town terrace.
  const shelf = smoothstep(430, 210, Math.hypot(x - RUNWAY.x, z + 515) - 260);
  h = h * (1 - shelf) + RUNWAY.y * shelf;
  const town = smoothstep(360, 170, Math.hypot(x - 760, z + 60));
  h = h * (1 - town * 0.85) + 14 * (town * 0.85);
  const farm = smoothstep(330, 150, Math.hypot(x + 420, z + 760));
  h = h * (1 - farm * 0.8) + 34 * (farm * 0.8);
  return h;
}

export function isOnRunway(x, z, pad = 0) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.halfWidth + pad &&
         z >= RUNWAY.z0 - pad && z <= RUNWAY.z1 + pad;
}

// Deterministic scatter so every visit (and every screenshot) sees the same isles.
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildWorld() {
  const rand = mulberry(20261220);
  const trees = [], houses = [], rocks = [], boats = [], turbines = [], clouds = [], birds = [];
  for (let i = 0; i < 2600 && trees.length < 720; i++) {
    const x = (rand() - 0.5) * 4600, z = (rand() - 0.5) * 4600;
    const h = terrainHeight(x, z);
    if (h < 16 || h > 265 || isOnRunway(x, z, 70)) continue;
    if (Math.hypot(x - 760, z + 60) < 210) continue;      // keep the town clear
    if (Math.hypot(x + 420, z + 760) < 170) continue;     // keep the farm clear
    trees.push({ x, z, y: h, s: 0.75 + rand() * 0.9, hue: rand() });
  }
  // Harbour town: rows of little gabled houses around the bay east of the runway.
  const roofPalette = ['#c4532e', '#a83e2a', '#d9763a', '#8c4a34', '#b85c38'];
  const wallPalette = ['#f3e3c2', '#ecd9b8', '#f7ecd4', '#e8cfa9', '#f1dfc0'];
  for (let i = 0; i < 46; i++) {
    const lane = i % 4, along = Math.floor(i / 4);
    const x = 660 + lane * 58 + (rand() - 0.5) * 16;
    const z = -300 + along * 52 + (rand() - 0.5) * 14;
    houses.push({ x, z, y: terrainHeight(x, z), w: 26 + rand() * 12, d: 22 + rand() * 10,
                  h: 15 + rand() * 13, rot: (rand() - 0.5) * 0.24,
                  roof: roofPalette[i % roofPalette.length], wall: wallPalette[i % wallPalette.length] });
  }
  // Farm barns and cottages in the south-west fields.
  for (let i = 0; i < 9; i++) {
    const x = -560 + (i % 3) * 130 + (rand() - 0.5) * 30;
    const z = -860 + Math.floor(i / 3) * 120 + (rand() - 0.5) * 26;
    houses.push({ x, z, y: terrainHeight(x, z), w: 34, d: 24, h: 16, rot: 0.3,
                  roof: i % 2 ? '#7d4a2d' : '#96502e', wall: i % 2 ? '#e9d8b4' : '#d9c49a' });
  }
  for (let i = 0; i < 90; i++) {
    const x = (rand() - 0.5) * 4800, z = (rand() - 0.5) * 4800;
    const h = terrainHeight(x, z);
    if (h < -4 || h > 60) continue;
    rocks.push({ x, z, y: Math.max(h, -2), s: 6 + rand() * 16, rot: rand() * 6.28 });
  }
  const boatSpots = [[980, -240], [1060, -60], [930, 130], [-1500, -420], [1560, 620], [-1180, 980], [420, -1420]];
  for (const [x, z] of boatSpots) boats.push({ x, z, rot: rand() * 6.28, hue: rand() });
  for (let i = 0; i < 5; i++) {
    const x = -1080 + i * 150, z = 240 - i * 42;
    turbines.push({ x, z, y: terrainHeight(x, z), phase: rand() * 6.28 });
  }
  for (let i = 0; i < 64; i++) {
    clouds.push({ x: (rand() - 0.5) * 6400, z: (rand() - 0.5) * 6400,
                  y: 680 + rand() * 380, s: 90 + rand() * 170, drift: 2 + rand() * 3 });
  }
  for (let i = 0; i < 26; i++) {
    birds.push({ cx: (rand() - 0.5) * 2600, cz: (rand() - 0.5) * 2600,
                 y: 240 + rand() * 220, r: 90 + rand() * 180, phase: rand() * 6.28,
                 speed: 0.05 + rand() * 0.05 });
  }
  return { trees, houses, rocks, boats, turbines, clouds, birds,
           lighthouse: { x: 1180, z: 420 }, crater: { x: -680, z: 720 } };
}

// The dawn mail run, in three legs. Rings first to wake the pilot up, then
// parcel drops, then bring her home.
export const RINGS = [
  { x: 520, y: 300, z: -1250 }, { x: 240, y: 340, z: -760 },
  { x: -260, y: 390, z: -430 }, { x: -760, y: 470, z: -60 },
  { x: -880, y: 560, z: 430 },  { x: -420, y: 610, z: 900 },
  { x: 180, y: 520, z: 1120 },  { x: 760, y: 420, z: 820 },
];
export const PADS = [
  { x: 760, z: -60, name: 'Harbour Town pad' },
  { x: -420, z: -760, name: 'South Farm pad' },
  { x: 1180, z: 470, name: 'Lighthouse pad' },
];
export const STAGES = [
  { id: 'rings', title: 'LEG 1 · SIGNAL RINGS',
    brief: 'Thread all 8 dawn signal rings. The gold ring is next.' },
  { id: 'drops', title: 'LEG 2 · PARCEL DROPS',
    brief: 'Press F over each glowing pad to drop the mail. Lead your target — parcels fall forward.' },
  { id: 'landing', title: 'LEG 3 · BRING HER HOME',
    brief: 'Gear down (G), slow and straight, and land on the runway heading north.' },
];
