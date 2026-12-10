import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (file) => readFileSync(join(root, file), 'utf8');
const U = 'unity6/';
const KANO_DATA = U + 'Assets/StreamingAssets/Kano/';

test('the Unity 6 project sits in the repo and opens as a project', () => {
  for (const file of [
    'Packages/manifest.json', 'ProjectSettings/ProjectVersion.txt', 'README.md', '.gitignore',
    'Assets/Editor/KanoProjectSetup.cs', 'Assets/Scripts/Kano/GameBootstrap.cs', 'Assets/Scripts/Kano/KekeDriver.cs',
    'Assets/Scripts/Kano/WorldBuilder.cs', 'Assets/Scripts/Kano/EnvironmentController.cs', 'Assets/Scripts/Kano/PlaySession.cs',
  ]) assert.ok(existsSync(join(root, U + file)), `unity6/${file}`);
  assert.match(read(U + 'ProjectSettings/ProjectVersion.txt'), /^m_EditorVersion: 6000\.\d+\.\d+f\d+/);
  const manifest = JSON.parse(read(U + 'Packages/manifest.json'));
  assert.match(manifest.dependencies['com.unity.cloud.gltfast'], /^6\.\d+\.\d+$/, 'glTFast loads the GLBs');
  for (const [name, version] of Object.entries(manifest.dependencies)) assert.match(version, /^\d+\.\d+\.\d+$/, name);
});

test('every Unity C# file is balanced and in the Kano namespace', () => {
  const files = [];
  const walk = (dir) => { for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) { const path = dir + entry.name; if (entry.isDirectory()) walk(path + '/'); else if (entry.name.endsWith('.cs')) files.push(path); } };
  walk(U + 'Assets/');
  assert.ok(files.length >= 12, `${files.length} C# files`);
  for (const file of files) {
    // Remove comments, strings and chars in one left-to-right pass (a "//" inside a string is not a comment), then count brackets.
    const code = read(file).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|@"(?:[^"]|"")*"|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)+'/g, '');
    for (const [open, close] of [['{', '}'], ['(', ')'], ['[', ']']]) {
      assert.equal(code.split(open).length, code.split(close).length, `${file}: ${open}${close} balance`);
    }
    assert.match(code, /namespace Kano(\.EditorTools)?\b/, `${file} namespace`);
  }
});

test('the JSON the Unity project reads is exactly what the web game exports today', () => {
  const out = mkdtempSync(join(tmpdir(), 'kano-unity-'));
  try {
    execFileSync(process.execPath, [join(root, 'scripts/export-for-unity.mjs'), out], { stdio: 'pipe' });
    const names = readdirSync(out).filter((n) => n.endsWith('.json')).sort();
    assert.deepEqual(readdirSync(join(root, KANO_DATA)).filter((n) => n.endsWith('.json')).sort(), names, 'same set of files');
    for (const name of names) {
      assert.equal(readFileSync(join(root, KANO_DATA + name), 'utf8'), readFileSync(join(out, name), 'utf8'),
        `${name} is out of date: run "node scripts/export-for-unity.mjs" and commit the result`);
    }
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('every model the Unity project asks for is a file the web game ships', () => {
  const { items } = JSON.parse(read(KANO_DATA + 'models.json'));
  assert.ok(items.length > 40, `${items.length} model keys`);
  const missing = [];
  for (const entry of items) for (const file of entry.files) if (!existsSync(join(root, 'public/assets/models/' + file))) missing.push(file);
  assert.deepEqual(missing, [], 'GLB files named in models.json that are not in public/assets/models');
});

test('the Unity project is never served by the website', () => {
  assert.match(read('.vercelignore'), /^\/unity6$/m);
  const vercel = JSON.parse(read('vercel.json'));
  assert.ok(vercel.redirects.some((r) => /\(.*\bunity6\b.*\)\/\(\.\*\)/.test(r.source)), 'unity6 pages redirect to the game');
  assert.match(read(U + '.gitignore'), /\/Library\//);
  assert.match(read(U + '.gitignore'), /\/Assets\/StreamingAssets\/Models\//, 'the copied models stay out of git');
});

test('the first-open setup copies the web game\'s models and sets the Android build', () => {
  const setup = read(U + 'Assets/Editor/KanoProjectSetup.cs');
  assert.match(setup, /"\.\.", "\.\.", "public", "assets", "models"/, 'reads the web game\'s models folder');
  assert.match(setup, /StreamingAssets", "Models"/);
  assert.match(setup, /ScriptingImplementation\.IL2CPP/);
  assert.match(setup, /AndroidArchitecture\.ARM64/);
  assert.match(setup, /GraphicsDeviceType\.Vulkan, GraphicsDeviceType\.OpenGLES3/);
});
