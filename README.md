# Cinder Post — Dawn Courier of the Ashen Isles

![bounty](https://make.fun/badge/best-flight-game-20261220-1200.svg)
![rank](https://make.fun/badge/best-flight-game-20261220-1200/mietrea519-cyber/best-flight-game-entry-3/rank.svg)
![reward](https://make.fun/badge/best-flight-game-20261220-1200/mietrea519-cyber/best-flight-game-entry-3/reward.svg)

An original flight game built for the [Make the best flight game](https://make.fun/c/best-flight-game-20261220-1200) bounty on make.fun.

You fly the dawn mail run over a volcanic archipelago in a little cream-and-cinder courier plane. The run has three legs: thread eight glowing signal rings around the island, drop parcels by parachute onto the Harbour Town, South Farm and Lighthouse pads, then bring her home to the runway — gear down, slow and straight, into a north-westerly dawn wind.

## Flying

- **Arrow keys / A, D** — bank, turn, climb and descend (or drag the mouse to steer)
- **W / S** (or mouse wheel) — throttle. Watch the stall: slow and banked is how dawn runs end
- **Q / E** — rudder · **F** — drop a parcel (lead the pad, parcels fall forward)
- **G** — landing gear · **B** — brake · **C** — chase / cockpit camera
- **P** pause · **R** restart · **M** mute · **1–3** pick a leg on the menu

Fuel burns with throttle, hull remembers every rough arrival, and landing mid-run refuels and patches you. Score rewards centred rings, accurate drops, combos, speed, and bringing fuel and airframe home intact.

## How it is built

Plain static files, no build step, no network, no libraries and no image or audio assets: a hand-rolled 3D painter on a 2D canvas (`game/src/render.js`), an analytic heightfield island with a smoking volcano, harbour town, farm patchwork, lighthouse, wind turbines, boats and birds (`game/src/world.js`), a small flight model with throttle discipline, stall, wind, fuel and parcel ballistics (`game/src/flight.js`), full flight instruments — compass, speed and altitude tapes, attitude ball, engine cluster, minimap (`game/src/hud.js`) — and fully synthesized engine, wind and chime audio (`game/src/audio.js`).

Open `game/index.html` through any static server to play. `main.ts` hands the entry in: it copies `game/` and `screenshots/` to `/output` (or `MAKEFUN_OUTPUT_DIR`) and writes `dossier.json`.

## License

MIT — see [LICENSE](LICENSE).
