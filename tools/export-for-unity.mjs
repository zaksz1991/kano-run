// Exports Kano Life game data for the Unity 6 project.
// Run from the kano-run repo root:  node tools/export-for-unity.mjs ../kano-unity6/Assets/StreamingAssets/Kano
// (copy this file into the repo's tools/ folder first). It never changes the web game.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const outDir = path.resolve(process.argv[2] || './unity-export');
mkdirSync(outDir, { recursive: true });
const cfg = await import(pathToFileURL(path.resolve('js/config.js')).href);

// JsonUtility cannot read a bare JSON array, so every list is wrapped as { "items": [...] }.
const wrap = (items) => JSON.stringify({ items }, null, 1);
const dump = (name, text) => { writeFileSync(path.join(outDir, name), text); console.log('wrote', name, text.length, 'bytes'); };

dump('routes.json', wrap(cfg.ROUTES.map((r) => ({ ...r, landmarks: r.landmarks || [] }))));
dump('drivers.json', wrap(cfg.DRIVERS.map((d) => ({ id: d.id, name: d.name, blurb: d.blurb, speedMod: d.speedMod ?? 1, fareMult: d.fareMult ?? 1, capacityMod: d.capacityMod ?? 0, damageTakenMod: d.damageTakenMod ?? 1, luck: d.flags?.luck ?? 1 }))));
dump('missions.json', wrap(cfg.MISSION_POOL));
dump('daily_missions.json', wrap(cfg.DAILY_MISSION_POOL));
dump('radio.json', wrap(cfg.RADIO));
dump('paints.json', wrap(cfg.PAINTS));
dump('achievements.json', wrap(cfg.ACHIEVEMENTS));
dump('modes.json', wrap(Object.entries(cfg.MODES).map(([id, m]) => ({ id, label: m.label, target: Number.isFinite(m.target) ? m.target : 0 }))));
dump('dialect.json', wrap(Object.entries(cfg.DIALECT).map(([lang, lines]) => ({ lang, lines: Object.entries(lines).map(([key, text]) => ({ key, text })) }))));

// The model catalog lives in js/ModelManager.js as plain object literals; read them without loading three.js.
const src = readFileSync('js/ModelManager.js', 'utf8');
function literal(name) {
  const start = src.indexOf(`const ${name} = {`);
  if (start < 0) throw new Error(`const ${name} not found`);
  let i = src.indexOf('{', start); let depth = 0; const from = i;
  for (; i < src.length; i += 1) { if (src[i] === '{') depth += 1; else if (src[i] === '}') { depth -= 1; if (!depth) break; } }
  return new Function(`const PI = Math.PI; return (${src.slice(from, i + 1).replace(/Math\.PI/g, 'PI')});`)();
}
const catalog = literal('CATALOG');
const target = literal('TARGET_HEIGHT');
const yaw = literal('MODEL_YAW_FIX');
const upright = new Set([...(src.match(/const UPRIGHT_KEYS = new Set\(\[([\s\S]*?)\]\)/)?.[1].matchAll(/'([^']+)'/g) || [])].map((m) => m[1]));
const entries = Object.entries(catalog).map(([key, files]) => ({
  key,
  files,
  upright: upright.has(key),
  target: Number(target[key]) || 0,   // metres: height for people and props, length for vehicles (see README)
  yawFix: files.map((f) => Number(yaw[f]) || 0),
}));
dump('models.json', wrap(entries));
