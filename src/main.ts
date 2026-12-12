import * as THREE from 'three';
import './style.css';
import type { Surroundings as SoundSurroundings } from './audio/ambience';
import { GameAudio } from './audio/gameAudio';
import { createBlockMaterials, createBlockTextures } from './engine/blockMaterial';
import { ChunkRenderer } from './engine/chunkRenderer';
import { IDLE_INPUT, Input, type InputState } from './engine/input';
import { Sky } from './engine/sky';
import { WorkerPool } from './engine/workerPool';
import { Creatures, KINDS, setWaterTest, type Creature } from './entities/creatures';
import { DroppedItems } from './entities/droppedItems';
import { Particles } from './entities/particles';
import { setSpriteBrightness } from './items/itemSprites';
import { HeldItem } from './player/heldItem';
import { Voices, type Place } from './audio/voices';
import { Dialogue } from './ui/dialogue';
import { TouchControls } from './ui/touchControls';
import { deleteWorld, listWorlds, loadChunks, newWorldId, saveWorld, type WorldMeta } from './save/storage';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, SETTING_RANGES, type Settings } from './save/settings';
import { HOTBAR_SIZE, Inventory, type ItemStack } from './items/inventory';
import { Furnace } from './items/furnace';
import { dropsFor, foodInfo, isBlock, toolInfo } from './items/items';
import { Interaction } from './player/interaction';
import { Player } from './player/player';
import { fallDamage, Vitals, type DamageCause } from './player/vitals';
import { DebugOverlay } from './ui/debugOverlay';
import { Hotbar } from './ui/hotbar';
import { InventoryScreen, type Station } from './ui/inventoryScreen';
import { VitalsBar } from './ui/vitalsBar';
import { BlockId, blockDef } from './world/blocks';
import { CHUNK_SIZE, SEA_LEVEL } from './world/chunk';
import { seedFromString } from './world/rng';
import { Biome } from './world/terrain';
import { clockLabel, DAY_LENGTH_SECONDS, daylight, isNight, START_TIME } from './world/time';
import { World } from './world/world';

const settings: Settings = loadSettings();
const AUTOSAVE_SECONDS = 30;
const START_RADIUS = 4; // chunks that must be ready before play can start
const TITLE_SEED = 'blockwild';

type GameMode = 'survival' | 'creative';
type State = 'title' | 'loading' | 'ready' | 'playing' | 'paused' | 'inventory' | 'dead' | 'talking';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('game');

// ---------- Rendering ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 1000);
const sky = new Sky();
scene.add(sky.mesh);
const fogFar = (r: number) => r * CHUNK_SIZE - 6;
const materials = createBlockMaterials(createBlockTextures(), {
  color: sky.uniforms.horizon.value, near: fogFar(settings.renderDistance) * 0.55, far: fogFar(settings.renderDistance),
});
// Leave one core for the game itself; use up to 4 for building the world.
const workers = new WorkerPool(Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)));

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- Player, inventory and HUD ----------
const player = new Player(camera);
const input = new Input(canvas);
const inventory = new Inventory();
const hotbar = new Hotbar($('hud'), inventory);
const inventoryScreen = new InventoryScreen(document.body, inventory);
const debug = new DebugOverlay($<HTMLPreElement>('debug'));
const vitals = new Vitals();
const vitalsBar = new VitalsBar($('hud'));
const dialogue = new Dialogue(document.body, inventory);
const heldItem = new HeldItem(materials.opaque);
const touch = input.touch ? new TouchControls(document.body, input) : null;
if (touch) {
  document.body.classList.add('touch');
  touch.onInventory = () => { if (state === 'playing') openInventory(); };
  touch.onPause = () => { if (state === 'playing') input.unlock(); };
  touch.onDrop = () => { if (state === 'playing') throwSelected(); };
  touch.holdUses = () => {
    const held = inventory.selectedStack;
    return !!held && !!foodInfo(held.id) && mode === 'survival';
  };
  // Tap a hotbar slot to choose it.
  document.querySelectorAll('.hotbar .slot').forEach((el, i) =>
    el.addEventListener('touchstart', (e) => { e.preventDefault(); input.chooseSlot(i); }, { passive: false }));
}
const particles = new Particles(scene, materials.opaque);
renderer.info.autoReset = false;
let voices: Voices | null = null;
inventory.onChange = () => {
  hotbar.render();
  inventoryScreen.render();
};

let toastTimer = 0;
function toast(text: string, seconds = 1.4) {
  $('mode-toast').textContent = text;
  $('mode-toast').classList.add('show');
  toastTimer = seconds;
}

/** On phones, the first few times play starts, say how to break and place blocks. */
function touchTip() {
  const shown = Number(localStorage.getItem('blockwild-touch-tips') ?? 0);
  if (shown >= 3) return;
  localStorage.setItem('blockwild-touch-tips', String(shown + 1));
  toast('Hold your finger on a block to break it · tap to place', 5);
}

// ---------- The world being played (or shown behind the title) ----------
interface Session {
  seedText: string;
  world: World;
  chunks: ChunkRenderer;
  interaction: Interaction;
  drops: DroppedItems;
  spawn: THREE.Vector3;
  /** Furnaces placed in this world, by "x,y,z". */
  furnaces: Map<string, Furnace>;
  creatures: Creatures;
}
let session: Session;
let mode: GameMode = 'survival';
let state: State = 'title';
let titleAngle = 0;
/** Time of day, 0..1 (see world/time.ts). */
let dayTime = START_TIME;

function isSolidIn(world: World) {
  return (x: number, y: number, z: number) => {
    if (!world.isLoaded(x, z)) return true; // unloaded ground counts as solid, so nothing falls out of the world
    const r = blockDef(world.getBlock(x, y, z)).render;
    return r === 'opaque' || r === 'cutout';
  };
}

/** The nearest dry land to the middle of the world. */
function findSpawn(world: World): THREE.Vector3 {
  const g = world.generator;
  for (let r = 0; r < 2000; r += 8) {
    for (let a = 0; a < 16; a++) {
      const x = Math.round(8 + r * Math.cos((a / 16) * Math.PI * 2));
      const z = Math.round(8 + r * Math.sin((a / 16) * Math.PI * 2));
      const h = g.heightAt(x, z);
      const biome = g.biomeAt(x, z, h);
      if (h > SEA_LEVEL && biome !== Biome.Ocean && biome !== Biome.Highlands && !g.isCave(x, h, z, h)) return new THREE.Vector3(x + 0.5, h + 1.01, z + 0.5);
    }
  }
  return new THREE.Vector3(8.5, g.heightAt(8, 8) + 1.01, 8.5);
}

function startSession(seedText: string) {
  session?.chunks.dispose();
  session?.interaction.dispose();
  session?.drops.dispose();
  session?.creatures.dispose();
  const world = new World(seedFromString(seedText));
  const chunks = new ChunkRenderer(world, scene, materials, settings.renderDistance, workers);
  const interaction = new Interaction(world, chunks, scene);
  const drops = new DroppedItems(scene, materials.opaque);
  const furnaces = new Map<string, Furnace>();
  const creatures = new Creatures(scene, {
    attack: (c) => {
      if (mode !== 'survival') return;
      if (vitals.damage(3, 'creature')) {
        const dx = player.body.pos.x - c.body.pos.x, dz = player.body.pos.z - c.body.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        player.body.vel.x += (dx / len) * 7;
        player.body.vel.z += (dz / len) * 7;
        player.body.vel.y = 5;
      }
    },
    call: (c) => voices?.call(c.kind, placeOf(c), c.id),
    hurt: (c) => {
      voices?.hurt(c.kind, placeOf(c), c.id);
      if (c.kind === 'wayfolk') toast(`${c.name}: “${Dialogue.complaint()}”`);
    },
    die: (c) => {
      voices?.death(c.kind, placeOf(c));
      for (const stack of KINDS[c.kind].drops(Math.random)) drops.spawnFromBlock(stack, Math.floor(c.body.pos.x), Math.floor(c.body.pos.y), Math.floor(c.body.pos.z));
    },
  });
  setWaterTest((x, y, z) => world.getBlock(x, y, z) === BlockId.Water);
  session = { seedText, world, chunks, interaction, drops, spawn: findSpawn(world), furnaces, creatures };

  interaction.breakTime = (id) => breakTime(id);
  interaction.onHit = (id) => {
    audio?.sounds.dig(id);
    heldItem.swingNow();
  };
  interaction.onBreak = (id, x, y, z) => {
    audio?.sounds.breakBlock(id);
    particles.burst(id, x, y, z);
    heldItem.swingNow();
    const key = `${x},${y},${z}`;
    const furnace = furnaces.get(key);
    if (furnace) {
      for (const stack of furnace.contents()) drops.spawnFromBlock(stack, x, y, z);
      furnaces.delete(key);
    }
    if (mode !== 'survival') return;
    const tool = heldTool();
    const def = blockDef(id);
    const tier = tool && tool.type === def.tool ? tool.tier : 0;
    for (const stack of dropsFor(id, tier, Math.random())) drops.spawnFromBlock(stack, x, y, z);
    // Tools wear with use (swords wear double on blocks).
    if (tool && def.hardness > 0 && inventory.wearSelected(tool.durability / (tool.type === 'sword' ? 2 : 1))) audio?.sounds.toolBreak();
  };
  interaction.onUse = (id, x, y, z) => {
    if (id === BlockId.CraftingTable) { openInventory('table'); return true; }
    if (id === BlockId.Furnace) {
      const key = `${x},${y},${z}`;
      let f = furnaces.get(key);
      if (!f) furnaces.set(key, (f = new Furnace()));
      openInventory('furnace', f);
      return true;
    }
    return false;
  };
  interaction.onPlace = (id) => {
    heldItem.swingNow();
    audio?.sounds.placeBlock(id);
    if (mode === 'survival') inventory.take(inventory.selected, 1);
  };
}

// ---------- Audio (browsers only allow it after a click) ----------
let audio: GameAudio | null = null;
function startAudio() {
  if (audio) return;
  audio = GameAudio.start();
  if (!audio) return;
  audio.music.onPieceStart = (title) => {
    $('now-playing').textContent = `♪ ${title}`;
    $('now-playing').classList.add('show');
    setTimeout(() => $('now-playing').classList.remove('show'), 6000);
  };
  const below = () => session.world.getBlock(Math.floor(player.body.pos.x), Math.floor(player.body.pos.y - 0.1), Math.floor(player.body.pos.z));
  player.events = {
    step: (sprinting) => audio?.sounds.step(below(), sprinting),
    land: (speed) => {
      audio?.sounds.land(below(), speed);
      if (mode === 'survival') vitals.damage(fallDamage(speed), 'fall', true);
    },
    splash: (speed) => audio?.sounds.splash(Math.min(1, speed / 15)),
    swimStroke: () => audio?.sounds.swimStroke(),
  };
  inventoryScreen.onClick = () => audio?.sounds.uiClick();
  voices = new Voices(audio.engine);
  applySettings();
  updateMenuLabels();
}

// ---------- Settings ----------
const SETTING_LABELS: Record<keyof Settings, string> = {
  master: 'Master volume', music: 'Music', sfx: 'Sound effects', ambient: 'Ambience',
  renderDistance: 'Render distance', fov: 'Field of view', sensitivity: 'Mouse sensitivity',
};
const SETTING_GROUPS: [string, (keyof Settings)[]][] = [
  ['Sound', ['master', 'music', 'sfx', 'ambient']],
  ['Video', ['renderDistance', 'fov']],
  ['Controls', ['sensitivity']],
];

function settingText(k: keyof Settings, v: number): string {
  if (k === 'renderDistance') return `${v}`;
  if (k === 'fov') return `${v}°`;
  return `${v}%`;
}

function buildSettings() {
  const list = $('settings-list');
  list.innerHTML = '';
  for (const [group, keys] of SETTING_GROUPS) {
    const g = document.createElement('div');
    g.className = 'settings-group';
    g.textContent = group;
    list.appendChild(g);
    for (const k of keys) {
      const [min, max, step] = SETTING_RANGES[k];
      const row = document.createElement('label');
      row.className = 'setting';
      row.innerHTML = `<span>${SETTING_LABELS[k]}</span><input type="range" min="${min}" max="${max}" step="${step}"><output></output>`;
      const range = row.querySelector('input')!;
      const out = row.querySelector('output')!;
      range.value = String(settings[k]);
      out.textContent = settingText(k, settings[k]);
      range.addEventListener('input', () => {
        settings[k] = Number(range.value);
        out.textContent = settingText(k, settings[k]);
        applySettings();
        saveSettings(settings);
      });
      list.appendChild(row);
    }
  }
}

/** Put the current settings into effect: volumes, view distance and fog, field of view, mouse. */
function applySettings() {
  player.sensitivity = settings.sensitivity / 100;
  player.baseFov = settings.fov;
  session?.chunks.setRenderDistance(settings.renderDistance);
  materials.uniforms.fogFar.value = fogFar(settings.renderDistance);
  materials.uniforms.fogNear.value = fogFar(settings.renderDistance) * 0.55;
  if (audio) {
    const e = audio.engine;
    e.master.gain.value = settings.master / 100;
    e.music.gain.value = (settings.music / 100) * 0.8;
    e.sfx.gain.value = (settings.sfx / 100) * 0.95;
    e.ambient.gain.value = (settings.ambient / 100) * 0.8;
  }
}

// ---------- Saving ----------
let currentWorld: WorldMeta | null = null;
let autosaveTimer = AUTOSAVE_SECONDS;

/** Save the world being played: its record plus any chunks changed since the last save. */
function saveCurrent(): Promise<void> {
  const meta = currentWorld;
  if (!meta || state === 'title' || state === 'loading') return Promise.resolve();
  const p = player.body.pos;
  Object.assign(meta, {
    mode,
    lastPlayed: Date.now(),
    player: { x: p.x, y: p.y, z: p.z, yaw: player.yaw, pitch: player.pitch, flying: player.flying },
    vitals: { health: vitals.dead ? 20 : vitals.health, hunger: vitals.hunger, saturation: vitals.saturation, air: vitals.air },
    inventory: inventory.slots.map((st) => (st ? { ...st } : null)),
    selected: inventory.selected,
    dayTime,
    furnaces: [...session.furnaces].map(([key, f]) => ({ key, slots: f.slots.map((st) => (st ? { ...st } : null)), burnLeft: f.burnLeft, burnTotal: f.burnTotal, progress: f.progress })),
  });
  return saveWorld(meta, session.world.takeDirty()).catch((err: Error) => toast(`Could not save the world: ${err.message}`));
}

async function createWorld(name: string, seed: string, gameMode: GameMode) {
  const now = Date.now();
  currentWorld = { id: newWorldId(), name, seed, mode: gameMode, created: now, lastPlayed: now };
  enterWorld(seed, gameMode);
  await saveWorld(currentWorld, []).catch((err: Error) => toast(`Could not save the world: ${err.message}`));
}

async function openSavedWorld(meta: WorldMeta) {
  let chunks: Map<string, Uint8Array>;
  try {
    chunks = await loadChunks(meta.id);
  } catch (err) {
    toast(`Could not load the world: ${(err as Error).message}`);
    return;
  }
  currentWorld = meta;
  enterWorld(meta.seed, meta.mode);
  session.world.restore(chunks);
  if (meta.inventory) {
    meta.inventory.forEach((st, i) => (inventory.slots[i] = st ? { ...st } : null));
    inventory.selected = meta.selected ?? 0;
    inventory.onChange();
  }
  if (meta.vitals) Object.assign(vitals, meta.vitals);
  if (meta.dayTime !== undefined) dayTime = meta.dayTime;
  for (const f of meta.furnaces ?? []) {
    const furnace = new Furnace();
    f.slots.forEach((st, i) => (furnace.slots[i] = st));
    Object.assign(furnace, { burnLeft: f.burnLeft, burnTotal: f.burnTotal, progress: f.progress });
    session.furnaces.set(f.key, furnace);
  }
  if (meta.player) {
    player.setPosition(meta.player.x, meta.player.y, meta.player.z);
    player.yaw = meta.player.yaw;
    player.pitch = meta.player.pitch;
    player.flying = meta.player.flying && meta.mode === 'creative';
    player.update(0, IDLE_INPUT, { isSolid: () => false, isWater: () => false });
  }
}

/** Fill the title screen's Continue button and saved-world list. */
async function refreshWorldList() {
  let worlds: WorldMeta[] = [];
  try {
    worlds = await listWorlds();
  } catch {
    worlds = [];
  }
  const latest = worlds[0];
  $('continue-btn').hidden = !latest;
  $('worlds-btn').hidden = worlds.length === 0;
  $('new-world-btn').classList.toggle('primary', !latest);
  if (latest) $('continue-btn').textContent = `Continue: ${latest.name}`;
  continueWorld = latest ?? null;
  const list = $('world-list');
  list.innerHTML = worlds.length ? '' : '<p class="empty-note">No saved worlds yet.</p>';
  for (const w of worlds) {
    const row = document.createElement('div');
    row.className = 'world-row';
    const when = new Date(w.lastPlayed).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    row.innerHTML = `<div class="info"><div class="name"></div><div class="meta"></div></div><button class="btn primary">Play</button><button class="btn danger">Delete</button>`;
    row.querySelector('.name')!.textContent = w.name;
    row.querySelector('.meta')!.textContent = `${w.mode === 'creative' ? 'Creative' : 'Survival'} · seed ${w.seed} · ${when}`;
    const [play, del] = row.querySelectorAll('button');
    play.addEventListener('click', () => void openSavedWorld(w));
    del.addEventListener('click', async () => {
      // Ask once: the first click arms the button, the second deletes for good.
      if (!del.classList.contains('confirm')) {
        del.classList.add('confirm');
        del.textContent = 'Delete forever?';
        return;
      }
      await deleteWorld(w.id).catch((err: Error) => toast(`Could not delete: ${err.message}`));
      void refreshWorldList();
    });
    list.appendChild(row);
  }
}
let continueWorld: WorldMeta | null = null;

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void saveCurrent();
});
window.addEventListener('pagehide', () => void saveCurrent());

/** Stereo position and loudness of a creature, as heard from the camera. */
function placeOf(c: Creature): Place {
  const dx = c.body.pos.x - camera.position.x, dz = c.body.pos.z - camera.position.z;
  const dist = Math.hypot(dx, dz, c.body.pos.y - camera.position.y);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const pan = dist > 0.01 ? (dx * right.x + dz * right.z) / Math.hypot(dx, dz) : 0;
  return { pan: pan * 0.8, volume: Math.max(0, 1 - dist / 32) };
}

dialogue.onSpeak = (who, text, mood) => voices?.mumble(who.id * 13, Math.min(12, Math.ceil(text.split(' ').length * 0.8)), placeOf(who), mood);
dialogue.onTrade = () => voices?.trade();
dialogue.onClose = () => {
  if (state !== 'talking') return;
  setState('playing');
  input.requestLock();
};

function talkTo(c: Creature) {
  setState('talking');
  input.unlock();
  dialogue.open(c);
}

function heldTool() {
  const s = inventory.selectedStack;
  return s ? toolInfo(s.id) : null;
}

/** Seconds to break a block with what's in hand (Creative: instant). */
function breakTime(id: number): number {
  const def = blockDef(id);
  if (!Number.isFinite(def.hardness)) return Infinity;
  if (mode === 'creative' || def.hardness === 0) return 0;
  const tool = heldTool();
  const right = tool && tool.type === def.tool;
  const speed = right ? tool.speed : 1;
  // Without a good enough tool, tough blocks take much longer (and give nothing).
  const tooWeak = def.tier > 0 && (!right || tool!.tier < def.tier);
  return (def.hardness * (tooWeak ? 2.5 : 1)) / speed;
}

const DEATH_TEXT: Record<DamageCause, string> = {
  fall: 'You hit the ground too hard.',
  drown: 'You ran out of air.',
  starve: 'You starved.',
  creature: 'You were overwhelmed by a creature of the night.',
  cactus: 'You hugged a cactus.',
  void: 'You fell out of the world.',
};

vitals.onDamage = () => {
  audio?.sounds.hurt();
  $('hurt-flash').classList.add('show');
  requestAnimationFrame(() => requestAnimationFrame(() => $('hurt-flash').classList.remove('show')));
  player.hurtShake = 1;
};
vitals.onDeath = (cause) => {
  audio?.sounds.death();
  $('death-cause').textContent = DEATH_TEXT[cause];
  // Everything you carried spills out where you fell.
  for (let i = 0; i < inventory.slots.length; i++) {
    const s = inventory.slots[i];
    if (!s) continue;
    const a = Math.random() * Math.PI * 2;
    session.drops.spawn(s, player.body.pos.x, player.body.pos.y + 0.8, player.body.pos.z, Math.cos(a) * 3, 4, Math.sin(a) * 3);
    inventory.slots[i] = null;
  }
  inventory.onChange();
  if (state === 'inventory') inventoryScreen.close();
  setState('dead');
  input.unlock();
};

function respawn() {
  vitals.reset();
  const s = session.spawn;
  player.setPosition(s.x, s.y, s.z);
  player.body.vel.x = player.body.vel.y = player.body.vel.z = 0;
  setState('playing');
  input.requestLock();
}

const BIRDS: Record<string, number> = { Forest: 1, Meadow: 0.8, Beach: 0.3, Highlands: 0.2, Tundra: 0.1, Desert: 0.05, Ocean: 0.2 };
const WIND: Record<string, number> = { Highlands: 1, Tundra: 0.7, Desert: 0.45, Ocean: 0.45, Beach: 0.35 };
let soundPlace: SoundSurroundings = { outdoors: 1, birds: 0, wind: 0, underwater: false, night: 0 };
let soundPlaceTimer = 0;
/** What the player should hear around them (worked out twice a second; it isn't free). */
function updateSoundPlace(dt: number, at: THREE.Vector3) {
  const world = session.world;
  soundPlaceTimer -= dt;
  const underwater = state !== 'title' && world.getBlock(Math.floor(at.x), Math.floor(at.y), Math.floor(at.z)) === BlockId.Water;
  if (soundPlaceTimer > 0) { soundPlace.underwater = underwater; return; }
  soundPlaceTimer = 0.5;
  const x = Math.floor(at.x), z = Math.floor(at.z);
  const ground = world.generator.heightAt(x, z);
  const biome = world.generator.biomeAt(x, z, ground);
  const outdoors = Math.max(0, Math.min(1, (at.y - 1.6 - (ground - 12)) / 9));
  const high = Math.max(0, Math.min(1, (at.y - 95) / 20));
  const night = state === 'title' ? 0 : 1 - Math.min(1, Math.max(0, (daylight(dayTime) - 0.25) / 0.5));
  soundPlace = { outdoors, birds: BIRDS[biome] ?? 0, wind: Math.max(WIND[biome] ?? 0.2, high), underwater, night };
}

// ---------- Screens and state ----------
const screens = ['title', 'loading', 'pause', 'death'] as const;
function show(screen: (typeof screens)[number] | null) {
  for (const s of screens) $(s).hidden = s !== screen;
}

function setState(next: State) {
  const prev = state;
  state = next;
  document.body.className = (next === 'title' ? 'state-title' : 'state-game') + (touch ? ' touch' : '');
  if (touch && next === 'playing' && prev !== 'playing' && prev !== 'inventory' && prev !== 'talking') touchTip();
  touch?.show(next === 'playing');
  if (next === 'title') show('title');
  else if (next === 'loading') show('loading');
  else if (next === 'ready' || next === 'paused') {
    $('pause-title').textContent = next === 'ready' ? 'World ready' : 'Paused';
    $('resume-btn').textContent = next === 'ready' ? 'Start Playing' : 'Resume';
    $('seed-line').textContent = `Seed: ${session.seedText}`;
    updateMenuLabels();
    show('pause');
  } else if (next === 'dead') show('death');
  else show(null);
}

function updateMenuLabels() {
  $('mode-btn').textContent = `Game mode: ${mode === 'creative' ? 'Creative' : 'Survival'}`;
  $('music-btn').textContent = `Music: ${audio ? (audio.music.enabled ? 'On' : 'Off') : 'On'}`;
}

function setMode(next: GameMode) {
  mode = next;
  if (mode === 'survival') player.flying = false;
  updateMenuLabels();
}

function enterWorld(seedText: string, gameMode: GameMode) {
  setMode(gameMode);
  startSession(seedText);
  inventory.slots.fill(null);
  inventory.selected = 0;
  if (gameMode === 'creative') {
    // A useful starting hotbar for building.
    [BlockId.Grass, BlockId.Dirt, BlockId.Stone, BlockId.Sand, BlockId.Log, BlockId.Leaves, BlockId.Gravel, BlockId.Snow, BlockId.Ice]
      .forEach((id, i) => (inventory.slots[i] = { id, count: 1 }));
  }
  inventory.onChange();
  vitals.reset();
  dayTime = START_TIME;
  const s = session.spawn;
  player.setPosition(s.x, s.y, s.z);
  player.yaw = 0;
  player.pitch = -0.15;
  player.update(0, IDLE_INPUT, { isSolid: () => false, isWater: () => false });
  setState('loading');
}

function quitToTitle() {
  if (state === 'inventory') inventoryScreen.close();
  if (state === 'talking') dialogue.close();
  input.unlock();
  // Saving reads the world right away, so it is safe to replace the world straight after.
  void saveCurrent().then(refreshWorldList);
  currentWorld = null;
  startSession(TITLE_SEED);
  setState('title');
  showTitlePanel('title-main');
}

function showTitlePanel(id: 'title-main' | 'new-world' | 'worlds') {
  for (const p of ['title-main', 'new-world', 'worlds']) $(p).hidden = p !== id;
}

function openInventory(station: Station = 'none', furnace: Furnace | null = null) {
  setState('inventory');
  input.unlock();
  inventoryScreen.open(mode === 'creative', station, furnace);
}

function closeInventory() {
  inventoryScreen.close();
  setState('playing');
  input.requestLock();
}

// ---------- Menus ----------
let chosenMode: GameMode = 'survival';
const MODE_HELP: Record<GameMode, string> = {
  survival: 'Gather blocks by breaking them. What you place comes from your inventory.',
  creative: 'Every block, without limits. Fly with a double-tap of Space.',
};

document.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action], [data-mode]');
  if (!target) return;
  startAudio();
  audio?.sounds.uiClick();
  if (target.dataset.mode) {
    chosenMode = target.dataset.mode as GameMode;
    document.querySelectorAll('#mode-select .seg').forEach((b) => b.classList.toggle('active', b === target));
    $('mode-help').textContent = MODE_HELP[chosenMode];
    return;
  }
  switch (target.dataset.action) {
    case 'new-world':
      showTitlePanel('new-world');
      if (!input.touch) $<HTMLInputElement>('name-input').focus(); // on phones, don't pop up the keyboard
      break;
    case 'back':
      showTitlePanel('title-main');
      break;
    case 'continue':
      if (continueWorld) void openSavedWorld(continueWorld);
      break;
    case 'show-worlds':
      showTitlePanel('worlds');
      break;
    case 'create-world': {
      const typed = $<HTMLInputElement>('seed-input').value.trim();
      const name = $<HTMLInputElement>('name-input').value.trim() || 'My World';
      void createWorld(name, typed || String(Math.floor(Math.random() * 1e9)), chosenMode);
      break;
    }
    case 'show-settings':
      buildSettings();
      $('settings').hidden = false;
      break;
    case 'close-settings':
      $('settings').hidden = true;
      break;
    case 'reset-settings':
      Object.assign(settings, DEFAULT_SETTINGS);
      saveSettings(settings);
      applySettings();
      buildSettings();
      break;
    case 'show-about':
      $('about').hidden = false;
      break;
    case 'close-about':
      $('about').hidden = true;
      break;
    case 'resume':
      input.requestLock();
      break;
    case 'toggle-mode':
      setMode(mode === 'creative' ? 'survival' : 'creative');
      break;
    case 'toggle-music':
      audio?.music.setEnabled(!audio.music.enabled);
      updateMenuLabels();
      break;
    case 'show-controls':
      $('controls').hidden = false;
      break;
    case 'close-controls':
      $('controls').hidden = true;
      break;
    case 'quit':
      quitToTitle();
      break;
    case 'respawn':
      respawn();
      break;
  }
});
$<HTMLInputElement>('seed-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') (document.querySelector('[data-action="create-world"]') as HTMLElement).click();
});

input.onLockChange = (locked) => {
  if (locked && state !== 'dead') setState('playing');
  else if (state === 'playing') {
    setState('paused');
    void saveCurrent();
  }
};
document.addEventListener('pointerlockerror', () => {
  if (state === 'playing' || state === 'inventory') setState('paused');
});

// Keys that work while the mouse is free (menus and the inventory).
document.addEventListener('keydown', (e) => {
  for (const overlay of ['controls', 'settings', 'about']) {
    if (!$(overlay).hidden && e.code === 'Escape') { $(overlay).hidden = true; return; }
  }
  if (state === 'inventory' && (e.code === 'KeyE' || e.code === 'Escape')) { e.preventDefault(); closeInventory(); }
  if (state === 'talking' && e.code === 'Escape') { e.preventDefault(); dialogue.close(true); }
});

// Keys while playing.
input.onKey = (code) => {
  if (code === 'F3') debug.toggle();
  if (code === 'KeyE') openInventory();
  if (code === 'KeyQ') throwSelected();
  if (code === 'KeyM' && audio) {
    audio.music.setEnabled(!audio.music.enabled);
    toast(audio.music.enabled ? 'Music on' : 'Music off');
  }
};

inventoryScreen.onDropOverflow = (stack) => throwStack(stack);

function throwStack(stack: ItemStack) {
  const eye = player.eye();
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  session.drops.spawn(stack, eye.x + dir.x * 0.4, eye.y - 0.3 + dir.y * 0.4, eye.z + dir.z * 0.4, dir.x * 6, dir.y * 6 + 2, dir.z * 6, true);
  audio?.sounds.toss();
}

function throwSelected() {
  const stack = inventory.selectedStack;
  if (!stack) return;
  if (mode === 'survival') inventory.take(inventory.selected, 1);
  throwStack({ id: stack.id, count: 1 });
}

/** Middle click: select the targeted block in the hotbar (Creative also conjures it there). */
function pickBlock() {
  const id = session.interaction.targetedBlock();
  if (id === null) return;
  const slot = inventory.find(id);
  if (slot >= 0 && slot < HOTBAR_SIZE) inventory.selected = slot;
  else if (mode === 'creative') inventory.setSlot(inventory.selected, { id, count: 1 });
  inventory.onChange();
}

// ---------- Main loop ----------
inventoryScreen.onCloseRequest = () => { if (state === 'inventory') closeInventory(); };

// ---------- Fit windows to small screens ----------
const OPEN = '.screen:not(#title):not([hidden]):not(.hidden)';
const FIT_SELECTOR = `#title:not([hidden]) .title-left, ${OPEN} > .card, ${OPEN} > .menu, ${OPEN} > div > .card, .inventory-panel`;
/** Shrink any open window that is taller or wider than the screen so all of it can be seen and tapped. */
function fitWindows() {
  const maxH = innerHeight - 12, maxW = innerWidth - 12;
  document.querySelectorAll<HTMLElement>(FIT_SELECTOR).forEach((el) => {
    if (!el.offsetParent && el.style.zoom === '') return;
    el.style.zoom = '';
    const r = el.getBoundingClientRect();
    if (!r.height) return;
    const k = Math.min(1, maxH / r.height, maxW / r.width);
    if (k < 1) el.style.zoom = String(Math.max(0.45, Math.floor(k * 100) / 100));
  });
}
setInterval(() => { if (state !== 'playing') fitWindows(); }, 250);
addEventListener('resize', fitWindows);

// ---------- Android back button ----------
// Back closes the open window or pauses, like Esc, instead of leaving the app.
const cap = (window as { Capacitor?: { isNativePlatform(): boolean } }).Capacitor;
if (cap?.isNativePlatform()) {
  void import('@capacitor/app').then(({ App }) => {
    void App.addListener('backButton', () => {
      for (const overlay of ['controls', 'settings', 'about']) if (!$(overlay).hidden) { $(overlay).hidden = true; return; }
      if (state === 'inventory') closeInventory();
      else if (state === 'talking') dialogue.close(true);
      else if (state === 'playing') input.unlock();
      else if (state === 'paused' || state === 'ready') input.requestLock();
      else if (state === 'title') {
        if ($('title-main').hidden) showTitlePanel('title-main');
        else void App.minimizeApp();
      }
    });
    // Leaving the app pauses and saves.
    void App.addListener('pause', () => { if (state === 'playing') input.unlock(); void saveCurrent(); });
  });
}

// Inside the Android app there is nothing to download.
if (cap?.isNativePlatform()) $('apk-link').hidden = true;

startSession(TITLE_SEED);
setState('title');
applySettings();
void refreshWorldList();
let last = performance.now();
let time = 0;
/** For automated testing from the console: replaces the keyboard and mouse while playing. */
let inputOverride: InputState | null = null;

function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  tick(dt);
  requestAnimationFrame(frame);
}

let furnaceRedraw = 0;
let campTimer = 0;
/** After hitting a creature, the button does nothing more until released (no digging by accident). */
let attackHeld = false;
let useHeld = false;

/**
 * Left click hits a creature in reach; right click talks to one of the Wayfolk. Creatures closer
 * than the targeted block take the click; otherwise it goes on to blocks as usual.
 */
function creatureActions(controls: typeof IDLE_INPUT): typeof IDLE_INPUT {
  const eye = player.eye();
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const origin = new THREE.Vector3(eye.x, eye.y, eye.z);
  const hit = session.creatures.raycast(origin, dir, 3.6);
  const blockDist = session.interaction.target?.distance ?? Infinity;
  const creature = hit && hit.distance < blockDist ? hit.creature : null;
  let breaking = controls.breaking, placing = controls.placing;

  if (!controls.breaking) attackHeld = false;
  // On a touch screen a tap is the quick action, so tapping a creature (not one of the Wayfolk) attacks it.
  const tapAttack = input.touch && controls.placing && !useHeld && creature && creature.kind !== 'wayfolk';
  if (tapAttack) useHeld = true;
  if ((controls.breaking || tapAttack) && !attackHeld && creature) {
    attackHeld = true;
    heldItem.swingNow();
    const tool = heldTool();
    if (session.creatures.hit(creature, tool ? tool.damage : 1, player.body.pos.x, player.body.pos.z) && mode === 'survival' && tool) {
      if (inventory.wearSelected(tool.durability / (tool.type === 'sword' ? 1 : 2))) audio?.sounds.toolBreak();
    }
  }
  if (attackHeld) breaking = false;

  if (!controls.placing) useHeld = false;
  if (controls.placing && !useHeld && creature?.kind === 'wayfolk') {
    useHeld = true;
    talkTo(creature);
  }
  if (useHeld) placing = false;
  return { ...controls, breaking, placing };
}
let eatTimer = 0;

function headUnderwater(): boolean {
  const e = player.eye();
  return session.world.getBlock(Math.floor(e.x), Math.floor(e.y), Math.floor(e.z)) === BlockId.Water;
}

/** Survival rules each frame: hunger, breath, eating, and hurting things like cacti and the void. */
function updateSurvival(dt: number, usingItem: boolean, moved: number) {
  vitals.update(dt, { moved, sprinting: player.sprinting, headUnderwater: headUnderwater() });
  const held = inventory.selectedStack;
  const food = held ? foodInfo(held.id) : null;
  if (food && usingItem && vitals.canEat() && state === 'playing') {
    eatTimer += dt;
    if (Math.floor(eatTimer / 0.4) !== Math.floor((eatTimer - dt) / 0.4)) audio?.sounds.eat();
    if (eatTimer >= 1.4) {
      eatTimer = 0;
      vitals.eat(food.hunger, food.saturation);
      inventory.take(inventory.selected, 1);
    }
  } else eatTimer = 0;
  const p = player.body.pos;
  if (p.y < -20) vitals.damage(4, 'void', true);
  // Cactus spines: touching one from any side hurts.
  const w = player.body.width / 2 + 0.06;
  for (const [dx, dz] of [[w, 0], [-w, 0], [0, w], [0, -w]]) {
    for (const dy of [0.1, 1]) {
      if (session.world.getBlock(Math.floor(p.x + dx), Math.floor(p.y + dy), Math.floor(p.z + dz)) === BlockId.Cactus) {
        vitals.damage(1, 'cactus');
      }
    }
  }
}

/** Advance the whole game by `dt` seconds and draw it. */
function tick(dt: number) {
  time += dt;
  const { world, chunks, interaction, drops } = session;

  if (state === 'title') {
    // Slow orbit around the spawn point.
    titleAngle += dt * 0.035;
    const c = session.spawn;
    camera.position.set(c.x + Math.cos(titleAngle) * 46, Math.max(c.y, SEA_LEVEL) + 30, c.z + Math.sin(titleAngle) * 46);
    camera.lookAt(c.x, Math.max(c.y, SEA_LEVEL) + 6, c.z);
    camera.fov = 70;
    camera.updateProjectionMatrix();
    chunks.update(c.x, c.z);
  } else {
    const playing = state === 'playing';
    const controls = playing ? inputOverride ?? input.state() : IDLE_INPUT;
    if (playing) {
      const [dx, dy] = input.consumeLook();
      player.look(dx, dy);
      if (input.consumeFlyToggle() && mode === 'creative') {
        player.toggleFlying();
        toast(player.flying ? 'Flying' : 'Walking');
      }
      const slot = input.consumeSlot();
      if (slot.choice !== null || slot.delta) {
        const next = slot.choice ?? inventory.selected + slot.delta;
        inventory.selected = ((next % HOTBAR_SIZE) + HOTBAR_SIZE) % HOTBAR_SIZE;
        hotbar.render();
        audio?.sounds.select();
      }
      if (input.consumePick()) pickBlock();
    }

    const ready = state !== 'loading';
    const isSolid = isSolidIn(world);
    if (ready) {
      const before = { x: player.body.pos.x, z: player.body.pos.z };
      player.update(dt, controls, { isSolid, isWater: (x, y, z) => world.getBlock(x, y, z) === BlockId.Water });
      const held = inventory.selectedStack;
      const acts = state === 'playing' ? creatureActions(controls) : controls;
      interaction.update(dt, player, acts, held && isBlock(held.id) ? held.id : null);
      const simulate = state === 'playing' || state === 'inventory' || state === 'talking' || state === 'dead';
      if (simulate) session.creatures.update(dt, {
        world, isSolid,
        player: new THREE.Vector3(player.body.pos.x, player.body.pos.y, player.body.pos.z),
        playerTargetable: mode === 'survival' && state !== 'dead',
        daylight: daylight(dayTime),
        night: isNight(dayTime),
      }, time);
      if ((campTimer -= dt) <= 0) {
        campTimer = 1;
        session.creatures.spawnCampFolk(Creatures.campsNear(world, player.body.pos.x, player.body.pos.z), camera.position, world);
      }
      if (mode === 'survival' && simulate && state !== 'dead') {
        updateSurvival(dt, controls.placing, Math.hypot(player.body.pos.x - before.x, player.body.pos.z - before.z));
      }
      const feet = new THREE.Vector3(player.body.pos.x, player.body.pos.y, player.body.pos.z);
      drops.update(dt, isSolid, feet, time, (stack) => {
        const left = mode === 'creative' && inventory.find(stack.id) >= 0 ? 0 : inventory.add(stack.id, stack.count);
        if (left < stack.count) audio?.sounds.pickup();
        return left;
      });
    }
    chunks.update(player.body.pos.x, player.body.pos.z);

    if (state === 'loading') {
      const p = chunks.progress(START_RADIUS);
      $('loading-fill').style.width = `${Math.round(p * 100)}%`;
      if (p >= 1) setState('ready');
    }
  }

  hotbar.update(dt);
  dialogue.update(dt);
  $('underwater').classList.toggle('show', state !== 'title' && headUnderwater());
  if (state === 'playing' && (autosaveTimer -= dt) <= 0) {
    autosaveTimer = AUTOSAVE_SECONDS;
    void saveCurrent();
  }
  for (const f of session.furnaces.values()) f.tick(dt);
  if (state === 'inventory' && (furnaceRedraw -= dt) <= 0) { furnaceRedraw = 0.2; inventoryScreen.render(); }
  vitalsBar.visible = mode === 'survival' && state !== 'title';
  vitalsBar.update(vitals, headUnderwater());
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) $('mode-toast').classList.remove('show');
  if (audio) {
    updateSoundPlace(dt, camera.position);
    audio.update(dt, soundPlace);
  }

  if (state === 'playing' || state === 'inventory') dayTime = (dayTime + dt / DAY_LENGTH_SECONDS) % 1;
  const shownTime = state === 'title' ? 0.12 : dayTime;
  sky.update(camera, time, shownTime);
  const light = daylight(shownTime);
  materials.uniforms.time.value = time;
  materials.uniforms.daylight.value = light;
  // Moonlight is cool and blue; daylight is neutral.
  const k = Math.min(1, Math.max(0, (light - 0.1) / 0.7));
  materials.uniforms.skyTint.value.setRGB(0.55 + 0.45 * k, 0.65 + 0.35 * k, 1);
  materials.uniforms.flicker.value = 0.94 + Math.sin(time * 11) * 0.03 + Math.sin(time * 17.3) * 0.03;
  renderer.info.reset();
  renderer.render(scene, camera);
  if (state !== 'title' && state !== 'dead' && state !== 'loading') {
    const held = inventory.selectedStack;
    heldItem.update(dt, held ? held.id : null, player.body.onGround ? Math.hypot(player.body.vel.x, player.body.vel.z) : 0, camera.aspect);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(heldItem.scene, heldItem.camera);
    renderer.autoClear = true;
  }
  particles.update(dt, isSolidIn(session.world));
  setSpriteBrightness(Math.pow(Math.max(0.08, daylight(shownTime)), 2.2));

  const t = interaction.target;
  debug.update(dt, {
    seed: session.seedText,
    position: player.body.pos,
    chunksLoaded: world.chunks.size,
    chunksVisible: chunks.meshedCount,
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    extra: [
      `Time ${clockLabel(dayTime)}${isNight(dayTime) ? ' (night)' : ''}`,
      `Mode ${mode} · ${player.flying ? 'flying' : player.inWater ? 'swimming' : 'walking'}${player.body.onGround ? ' · on ground' : ''}`,
      `Biome ${world.generator.biomeAt(Math.floor(player.body.pos.x), Math.floor(player.body.pos.z))}`,
      `Looking at ${t ? `${blockDef(world.getBlock(t.x, t.y, t.z)).name} ${t.x} ${t.y} ${t.z}` : '—'}`,
      `Items on ground ${drops.count} · creatures ${session.creatures.list.length}`,
      `Workers ${workers.size} · ${chunks.jobsInFlight} jobs running`,
      `Music ${audio ? (audio.music.enabled ? audio.music.playing ?? 'waiting…' : 'off') : 'not started'}`,
    ],
  });
}
requestAnimationFrame(frame);

// Handy for checking things from the browser console.
Object.assign(window, {
  blockwild: {
    get session() { return session; }, get state() { return state; }, get mode() { return mode; },
    camera, renderer, player, inventory, vitals, talkTo, saveCurrent, openSavedWorld, listWorlds, createWorld, settings, applySettings, setDayTime: (t: number) => { dayTime = t; }, inventoryScreen, enterWorld, setState, openInventory, closeInventory, tick,
    setInputOverride: (s: InputState | null) => { inputOverride = s; },
    getAudio: () => audio,
  },
});
