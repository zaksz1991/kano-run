import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A phone keeps every texture in graphics memory with all its smaller copies, so a 1024x1024
// picture costs 5.6 MB and a 2048x2048 one 22 MB however small it looks on screen. New models
// must stay inside these limits; run `python3 scripts/optimize-glb-textures.py --write` to fix.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'models');
const LIMITS = [
  ['vehicles/keke/', null], // the player's own keke keeps every pixel
  ['characters/', 512],
  ['vehicles/', 512],
  ['environment/', 512],
  ['world/', 1024],
];
const limitFor = (rel) => { for (const [prefix, cap] of LIMITS) if (rel.startsWith(prefix)) return cap; return 1024; };

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : name.endsWith('.glb') ? [full] : [];
  });
}
function imageSize(buf) {
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i += 1; continue; }
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}
function images(file) {
  const b = readFileSync(file);
  const jsonLength = b.readUInt32LE(12);
  const json = JSON.parse(b.toString('utf8', 20, 20 + jsonLength));
  const binStart = 20 + jsonLength + 8;
  return (json.images || []).flatMap((im, index) => {
    const view = im.bufferView === undefined ? null : json.bufferViews[im.bufferView];
    if (!view) return [];
    const start = binStart + (view.byteOffset || 0);
    const size = imageSize(b.subarray(start, start + Math.min(view.byteLength, 4096 * 64)));
    return size ? [{ index, size }] : [];
  });
}

test('no model carries a texture bigger than its folder allows', () => {
  const problems = [];
  let checked = 0;
  for (const file of walk(ROOT)) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    const cap = limitFor(rel);
    for (const { index, size } of images(file)) {
      checked += 1;
      if (cap && Math.max(...size) > cap) problems.push(`${rel} image ${index} is ${size.join('x')} (limit ${cap})`);
    }
  }
  assert.ok(checked > 100, `read ${checked} textures`);
  assert.deepEqual(problems, []);
});

test('the stop sign no longer carries two 2048x2048 pictures (44 MB of phone memory)', () => {
  const sizes = images(path.join(ROOT, 'world', 'props', 'Stop-sign.glb')).map((i) => Math.max(...i.size));
  assert.ok(sizes.length > 0 && Math.max(...sizes) <= 1024, sizes.join(','));
});

test('the player keke textures were not touched', () => {
  const sizes = walk(path.join(ROOT, 'vehicles', 'keke')).flatMap((f) => images(f).map((i) => Math.max(...i.size)));
  assert.ok(sizes.some((s) => s >= 1024), 'keke textures keep their full size');
});

test('the texture shrinker script is in the repo and documented', () => {
  const script = readFileSync(path.join(ROOT, '..', '..', '..', 'scripts', 'optimize-glb-textures.py'), 'utf8');
  assert.match(script, /--write/);
  assert.match(script, /--check/);
  assert.match(script, /player's keke/);
});
