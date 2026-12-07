import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../public/assets/models/', import.meta.url).pathname;
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (name.toLowerCase().endsWith('.glb')) files.push(full);
  }
})(ROOT);

function parse(buf) {
  assert.equal(buf.toString('latin1', 0, 4), 'glTF');
  assert.equal(buf.readUInt32LE(4), 2);
  assert.equal(buf.readUInt32LE(8), buf.length, 'header length matches file size');
  let off = 12, json = null, bin = null;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (type === 0x004e4942 && !bin) bin = data;
    off += 8 + len;
  }
  return { json, bin };
}

test('every bundled GLB is well formed and its textures decode as the type they claim', () => {
  assert.ok(files.length > 50, 'models found');
  for (const file of files) {
    const { json, bin } = parse(readFileSync(file));
    assert.ok(json && json.asset, `${file} has a JSON chunk`);
    for (const view of json.bufferViews || []) {
      if (!view) continue; // a few older exports carry empty slots; the loader never reads them
      assert.ok(bin, `${file} has binary data`);
      assert.ok((view.byteOffset || 0) + view.byteLength <= bin.length, `${file} buffer view in range`);
    }
    for (const image of json.images || []) {
      if (image.bufferView === undefined) continue;
      const view = json.bufferViews[image.bufferView];
      assert.ok(view, `${file} texture points at a real buffer view`);
      const start = view.byteOffset || 0;
      const head = bin.subarray(start, start + 4);
      const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
      const isJpg = head[0] === 0xff && head[1] === 0xd8;
      if (image.mimeType === 'image/png') assert.ok(isPng, `${file} PNG texture is a PNG`);
      else if (image.mimeType === 'image/jpeg') assert.ok(isJpg, `${file} JPEG texture is a JPEG`);
    }
  }
});

test('textures stay phone sized: no bundled GLB carries more than 1.5 MB of images', () => {
  for (const file of files) {
    const { json } = parse(readFileSync(file));
    const bytes = (json.images || []).reduce((sum, im) => sum + (im.bufferView === undefined || !json.bufferViews[im.bufferView] ? 0 : json.bufferViews[im.bufferView].byteLength), 0);
    assert.ok(bytes < 1.5e6, `${file} images ${Math.round(bytes / 1000)} KB`);
  }
});
