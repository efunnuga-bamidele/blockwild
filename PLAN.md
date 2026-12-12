# Blockwild — Game Design & Build Plan

A voxel sandbox survival game in the same genre as block-building games: explore an endless
world made of cubes, gather, craft, build and survive the night. Everything (name, textures,
creatures, sounds) is original.

---

## 1. Concept

| | |
|---|---|
| **Genre** | First-person voxel sandbox / survival |
| **Platform** | Web browser (desktop, keyboard + mouse) **and Android phone/tablet as an installable APK** (touch controls). One codebase for both. |
| **Look** | Polished, professional: crisp pixel-art blocks with modern lighting (soft shadows, ambient occlusion, glowing sunsets, animated water). See section 3. |
| **Session** | Drop in, build for 10 minutes or 3 hours; world auto-saves |

**Design pillars**
1. **Freedom** — any block can be broken and placed anywhere.
2. **Discovery** — every world is different (seeded generation), caves and biomes reward wandering.
3. **Gentle tension** — nights are dangerous enough to make shelter matter, never punishing.

---

## 2. Gameplay

### Core loop
```
Explore → Gather blocks/resources → Craft tools & items → Build shelter/projects → Survive night → Explore further
```

### Game modes
- **Creative** — fly, unlimited blocks, instant breaking, no damage. For pure building.
- **Survival** — health, hunger, tool tiers, crafting, hostile creatures at night.

### The world
- **Endless terrain** generated in 16×16 columns ("chunks"), 128 blocks tall, streamed in around the player.
- **Seeded** — same seed = same world; seed shown in the pause menu.
- **Biomes:** Meadow (grass, flowers), Forest (dense trees), Desert (sand, cacti), Tundra (snow, ice),
  Highlands (stone peaks), Ocean/lakes (water, sand beaches).
- **Underground:** winding caves, ore veins (coal, iron, gold, crystal) deeper down, bedrock floor.
- **Day/night cycle:** 20-minute day. Sun and moon move across the sky, lighting dims, stars appear.

### Blocks (first set, ~22)
Grass, Dirt, Stone, Cobblestone, Sand, Gravel, Snow, Ice, Water, Bedrock,
Log, Leaves, Planks, Crafting Bench, Furnace, Glass, Brick, Torch,
Coal Ore, Iron Ore, Gold Ore, Crystal Ore.

### Player & controls
| Key | Action |
|---|---|
| W A S D | Move |
| Mouse | Look |
| Space | Jump (double-tap to fly in Creative) |
| Shift | Sneak / fly down |
| Double-tap W | Sprint (Ctrl is avoided: Ctrl+W closes the browser tab) |
| Left click (hold) | Break block / attack |
| Right click | Place block / use |
| 1–9 / scroll | Pick hotbar slot |
| E | Inventory & crafting |
| F3 | Debug info (FPS, position, chunk) |
| Esc | Pause menu (resume, settings, save & quit) |

**Touch controls (Android)**

| Gesture | Action |
|---|---|
| Left-side virtual joystick | Move (push far = sprint) |
| Drag on right side | Look |
| Jump button | Jump (double-tap to fly in Creative) |
| Sneak button | Sneak / fly down |
| Tap a block | Place block / use |
| Press and hold a block | Break block / attack |
| Tap hotbar slot | Pick slot |
| Backpack / pause buttons | Inventory / pause menu |

The game detects a touchscreen and shows the touch layout automatically. Android back button = pause.

### Survival systems
- **Health:** 10 hearts. Damage from falling (>3 blocks), creatures, drowning.
- **Hunger:** 10 drumsticks, drains with sprinting/jumping. Full hunger slowly heals; empty hunger hurts.
- **Food:** berries from bushes, meat from grazers (cooked in furnace = more filling).
- **Breaking speed** depends on block hardness and the tool used.
- **Death:** respawn at spawn point (or your bed), items dropped where you died.

### Crafting
- **2×2 grid** in inventory, **3×3 grid** at a Crafting Bench. Shape-based recipes.
- **Tool tiers:** Wood → Stone → Iron → Crystal (each faster and longer-lasting).
- **Tools:** Pickaxe (stone/ores), Axe (wood), Shovel (dirt/sand), Sword (combat).
- **Furnace:** smelts ore into ingots, sand into glass, cooks meat. Uses coal or wood as fuel.

Example recipes: Log → 4 Planks · 4 Planks → Crafting Bench · 2 Planks → 4 Sticks ·
8 Cobblestone → Furnace · Coal + Stick → 4 Torches.

### Creatures (original designs)
- **Mossbacks** (passive) — slow, shaggy grazers in meadows/forests. Drop meat and wool.
- **Hoppers** (passive) — small bouncing critters, flee when approached.
- **Gloomlings** (hostile) — shadowy figures that spawn in darkness (night / unlit caves), chase and hit.
  Burn away at sunrise. Placing torches stops them spawning nearby.
- **Stonecrawlers** (hostile, caves only) — slow but tough; drop iron nuggets.
- **Villagers** (friendly) — live in small villages of a few houses. They wander, mumble in their own made-up
  language ("hrmm", "heh", "mm-hm", no real words) and react to you: a happy mumble when greeted, a grumble when hit.
  Walk up and right-click (or tap) one to talk: a speech box shows a short line of text — greetings, tips about
  the world ("Iron hides below the hills"), rumours, and a few simple trades. Each villager has a name and a mood.

### Saving
- Auto-save every 30 s and on quit. Multiple world slots on the title screen.
- Only changed chunks are stored (unchanged ones regenerate from the seed).

---

## 3. Visual & audio quality ("look professional")

The goal: screenshots that look like a finished indie game, not a tech demo.

### World rendering
- **Hand-tuned pixel art:** 16×16 block textures with a consistent, limited colour palette, shading and
  variation (several versions of grass/stone tiles, mixed at random so the ground doesn't look tiled).
- **Smooth lighting + ambient occlusion:** corners and crevices darken softly, so builds look solid and deep.
- **Sun shadows** from trees and buildings (desktop; simplified or off on low-end phones).
- **Sky:** gradient sky that shifts through dawn, day, sunset and night, sun and moon discs, stars, drifting clouds.
- **Fog** that matches the sky colour, so distant chunks fade in instead of popping.
- **Water:** see-through, gently animated surface with a blue tint and fog when underwater.
- **Foliage sway:** leaves and grass tufts move slightly in the wind.
- **Post-processing:** colour grading, mild bloom on the sun and torches, a vignette, anti-aliasing.
- **Particles:** block-break debris, torch flames, footstep dust, splashes, rain-like drips in caves.
- **Feel:** gentle view bobbing when walking, an arm/held-item swing, a block-crack animation while breaking,
  a smooth outline on the targeted block.

### Interface
- **One clean UI style:** custom pixel font, semi-transparent dark panels, consistent spacing and icons.
- **Animated title screen:** the camera slowly flies over a live world behind the logo and menu.
- **Polished HUD:** hearts and hunger icons, a hotbar with item counts, durability bars, tooltips.
- **Smooth transitions:** menus fade and slide, a loading screen with progress while the world generates.
- **Item icons:** 3D-rendered little blocks in the inventory, not flat squares.
- **Settings screen:** graphics presets (Low / Medium / High / Ultra), FOV, sensitivity, volume, controls.

### Audio (built after stage 3)
All original and generated in code with the Web Audio API: no sound files, nothing copied from other games.
- **Music:** calm, sparse piano pieces composed on the fly from a seed (slow chords plus a wandering melody
  with rests), each with a title shown briefly when it starts. A piece plays every few minutes with long
  silences between, so the world feels quiet. **M** turns music on/off.
- **Sound effects:** footsteps matched to the ground (grass, dirt, stone, sand, gravel, wood, snow, ice, plants),
  block break and place sounds, landing thuds, splashes and swimming, UI clicks.
- **Ambience:** birds on the surface (most in forests and meadows), wind on peaks, snowfields and deserts,
  echoing drips and a low hum in caves, everything muffled underwater. Crickets at night come with day/night (stage 5).
- **Villager voices** come in stage 6. Volume sliders come with the settings screen in stage 7.

### Android extras
- Proper app icon, splash screen, and app name "Blockwild".
- Touch buttons in the same UI style, resizable and movable in settings.
- Graphics preset picked automatically from the phone's speed.

---

## 4. Technology

| Part | Choice | Why |
|---|---|---|
| Language | **TypeScript** | Type safety for a large codebase |
| Rendering | **Three.js** (WebGL) | Mature 3D engine, fast, runs in any browser |
| Build tool | **Vite** | Instant dev server, simple production build |
| Terrain noise | `simplex-noise` | Fast, seedable 2D/3D noise |
| Background work | **Web Workers** | Terrain generation + meshing off the main thread (no stutter) |
| Saving | **IndexedDB** | Stores large world data in the browser |
| Tests | **Vitest** | Unit tests for world gen, meshing, physics, crafting |
| Android app | **Capacitor** | Wraps the same web game in a native Android app and builds the APK with Gradle |

### Key techniques
- **Chunk meshing with face culling:** only faces touching air/transparent blocks are drawn → huge performance win.
- **Texture atlas:** all block textures painted procedurally onto one canvas, one draw material.
- **Separate meshes** for solid, transparent (glass/leaves) and water.
- **Voxel raycast (DDA)** to find the block the crosshair points at.
- **AABB collision** against the voxel grid for walking, jumping, gravity.
- **Simple per-block lighting:** sunlight + torch light propagated as levels 0–15, baked into vertex colors.
- **Render distance setting** (4–16 chunks) to fit slower PCs. Phones default to 4–6 chunks, with lower pixel ratio and fewer creatures, picked automatically from device speed.
- **Fullscreen, landscape-locked, screen kept awake** on Android.

### Project layout
```
src/
  main.ts              entry, game loop
  engine/              renderer, camera, input, time
  world/               chunk storage, generation, biomes, lighting, meshing
  workers/             worldgen + mesher workers
  player/              controller, physics, raycast, interaction
  items/               blocks, items, tools, recipes, inventory
  entities/            creatures + simple AI
  ui/                  HUD, hotbar, inventory screen, menus
  save/                IndexedDB persistence
  assets/              procedural textures, sounds
  ui/touch/            joystick + on-screen buttons
android/               Capacitor-generated Android project (Gradle)
tests/                 vitest unit tests
```

---

## 5. Build milestones

Each milestone ends with something playable you can try in the browser.

| # | Milestone | What you can do at the end |
|---|---|---|
| **M1** | Engine & first chunk | See a block landscape with the final texture style, sky and fog, and fly around with the mouse |
| **M2** | Player & interaction | Walk with gravity and collision, jump, break and place blocks, crosshair highlight |
| **M3** | Endless world | Infinite terrain with biomes, trees, caves, ores, water; generated smoothly in workers |
| **M4** | Inventory & UI | Hotbar, inventory screen, block drops & pickup, Creative mode, title & pause menus |
| **M5** | Survival | Health, hunger, fall damage, tool tiers, crafting bench, furnace, day/night cycle, lighting & torches |
| **M6** | Creatures & villagers | Passive grazers, night-time hostiles, combat, food; villages with villagers who mumble and show short text lines when you talk to them |
| **M7** | Save & polish | Multiple save slots, auto-save, settings and graphics presets, **visual polish pass** (shadows, post-processing, particles, animated title screen), volume sliders, performance pass |
| **M8** | Android APK | Touch controls in the game's UI style, app icon and splash screen, phone performance settings, Capacitor Android project, installable `Blockwild.apk` (debug build; signed release build if you want to share it or put it on a store) |

The visual style (textures, lighting, UI look) is set in M1 and M4 and used from then on, so the game looks good at every stage; M7 adds the extra effects on top.

Touch controls are designed in from M2 onward (input goes through one layer that both keyboard/mouse and touch feed), so M8 is packaging and phone tuning, not a rewrite.

Later ideas (not in first version): multiplayer, redstone-style circuits, more biomes, boats,
weather, iOS app.

### Progress
- **M1–M7: done** (browser version). Notes on what was built differently from the plan:
  - M6: villagers (the Wayfolk) live in small camps (one hut each) rather than full villages. Each is a
    forager, smith or glazier with three trades.
  - M7: saves go in the browser's IndexedDB (only changed chunks are stored, plus the player, inventory,
    vitals, time and furnaces). Auto-save every 30 s, on pause, and when the tab is hidden. Settings has
    sliders for volume (master, music, effects, ambience), render distance, field of view and mouse
    sensitivity, but no graphics presets yet. Polish added the held item, block-break particles, an
    underwater tint and an About screen with credits. Shadows and post-processing were left out to keep phones fast.
- **M8: next.** Touch controls and the Capacitor Android project. Building the APK needs the JDK and
  Android SDK on this PC (see section 6).

### How each milestone is checked
- Unit tests for pure logic (same seed → same terrain, meshing hides buried faces, collision stops
  the player at walls, recipes match).
- Run the game in the browser, check the milestone's "what you can do" list, and look at FPS (target 60 on a mid-range laptop at render distance 8).

---

## 6. Running it (once built)
```bash
npm install
npm run dev      # open http://localhost:5173
```

Build the APK:
```bash
npm run build && npx cap sync android
cd android && ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

### What this PC needs for the APK
Checked on 2026-12-12: Node 22 is installed; **Java (JDK 21) and the Android SDK are not.** Needed before M8:
- JDK 21
- Android SDK command-line tools (platform-tools, build-tools, an Android platform)

This system looks like an image-based Fedora (home under /var/home), so these go in a toolbox container or under your home folder, not into the base system. I'll set that up at M8, with your OK, since it downloads ~1–2 GB.
