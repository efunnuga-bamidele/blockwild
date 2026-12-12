// Draws Blockwild's Android launcher icons and splash screens (a pixel-art grass block) straight
// into the Capacitor project's res folders. No image files or tools needed: run `node scripts/android-assets.mjs`.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';

const RES = 'android/app/src/main/res';
const BG = [14, 17, 22];
const SKY_TOP = [92, 160, 228], SKY_BOTTOM = [170, 214, 245];

// ---------- PNG ----------
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const sizeOf = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

// ---------- Grass block texture (16×16 per face) ----------
const hash = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const GRASS = [[95, 168, 58], [109, 187, 69], [79, 149, 48], [120, 196, 78]];
const DIRT = [[138, 90, 59], [122, 78, 51], [155, 106, 71], [106, 68, 45]];
const pick = (arr, r) => arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];
function texel(face, tx, ty) {
  const r = hash(tx, ty, face);
  if (face === 0) return pick(GRASS, r);
  const drip = 3 + (hash(tx, 99, 7) < 0.45 ? 1 : 0) + (hash(tx, 98, 3) < 0.2 ? 1 : 0);
  return ty < drip ? pick(GRASS, r) : pick(DIRT, r);
}

/** Colour of the cube at (x, y) in a box of side `s` centred at (cx, cy), or null for empty. */
function cube(x, y, cx, cy, s) {
  const a = s * 0.866 / 2, b = s * 0.5 / 2, H = s * 0.58;
  const y0 = cy - (2 * b + H) / 2;
  // Top face: u, v in [0,1].
  let d = (x - cx) / a, e = (y - y0) / b;
  let u = (d + e) / 2, v = (e - d) / 2;
  if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return texel(0, Math.floor(u * 16), Math.floor(v * 16)).map((c) => c * 1.0);
  // Left face (v = 1): x = cx + (u-1)a, y = y0 + (u+1)b + (1-w)H
  u = (x - cx) / a + 1;
  let w = 1 - (y - y0 - (u + 1) * b) / H;
  if (u >= 0 && u <= 1 && w >= 0 && w <= 1) return texel(1, Math.floor(u * 16), Math.floor((1 - w) * 16)).map((c) => c * 0.82);
  // Right face (u = 1): x = cx + (1-v)a, y = y0 + (1+v)b + (1-w)H
  v = 1 - (x - cx) / a;
  w = 1 - (y - y0 - (1 + v) * b) / H;
  if (v >= 0 && v <= 1 && w >= 0 && w <= 1) return texel(2, Math.floor((1 - v) * 16), Math.floor((1 - w) * 16)).map((c) => c * 0.62);
  return null;
}

function draw(w, h, cubeSize, background) {
  const buf = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const c = cube(x + 0.5, y + 0.5, w / 2, h / 2, cubeSize);
    const bg = background ? background(x, y) : null;
    const col = c ?? bg;
    if (!col) continue;
    buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2]; buf[i + 3] = 255;
  }
  return png(w, h, buf);
}

const sky = (h) => (x, y) => SKY_TOP.map((t, k) => t + (SKY_BOTTOM[k] - t) * (y / h));
const round = (w, h, fill) => (x, y) => (Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) <= w / 2 ? fill(x, y) : null);
const rounded = (w, h, r, fill) => (x, y) => {
  const dx = Math.max(0, Math.abs(x + 0.5 - w / 2) - (w / 2 - r)), dy = Math.max(0, Math.abs(y + 0.5 - h / 2) - (h / 2 - r));
  return Math.hypot(dx, dy) <= r ? fill(x, y) : null;
};

const LEGACY = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [dpi, n] of Object.entries(LEGACY)) {
  const dir = join(RES, `mipmap-${dpi}`);
  writeFileSync(join(dir, 'ic_launcher.png'), draw(n, n, n * 0.62, rounded(n, n, n * 0.18, sky(n))));
  writeFileSync(join(dir, 'ic_launcher_round.png'), draw(n, n, n * 0.6, round(n, n, sky(n))));
  const f = Math.round(n * 2.25); // adaptive foreground is 108dp for a 48dp icon
  writeFileSync(join(dir, 'ic_launcher_foreground.png'), draw(f, f, f * 0.5, null));
}
writeFileSync(join(RES, 'values/ic_launcher_background.xml'),
  '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#6FB0E8</color>\n</resources>\n');

// Splash screens: the block on the game's dark background, at each existing splash's size.
for (const dir of readdirSync(RES).filter((d) => d.startsWith('drawable'))) {
  const file = join(RES, dir, 'splash.png');
  if (!existsSync(file)) continue;
  const [w, h] = sizeOf(file);
  writeFileSync(file, draw(w, h, Math.min(w, h) * 0.28, () => BG));
}
console.log('Android icons and splash screens written.');
