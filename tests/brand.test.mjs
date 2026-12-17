import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the player sees one name, Kano Run, on the title screen, the installed app and the loading screens', () => {
  const html = read('index.html');
  assert.match(html, /<h1>KANO <em>RUN<\/em><\/h1>/);
  assert.match(html, /<div class="brand-mark">KR<span>\+<\/span><\/div>/);
  assert.doesNotMatch(html, />KANO LIFE<\/div>/, 'loading screens');
  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  assert.match(manifest.name, /^Kano Run/);
  assert.equal(manifest.short_name, 'Kano Run');
  assert.match(read('js/KanoIntroSplash.js'), /<h1>Kano Run<\/h1>/);
  assert.match(read('js/KanoCompactDrivingHudUpgrade.js'), /kcdh-brand">KANO RUN</);
});

test('"Kano Life" survives as an alternate name for search, never as the headline', () => {
  const html = read('index.html');
  assert.match(html, /"alternateName": "Kano Life"/);
  assert.match(html, /<title>Kano Run/);
});

test('file-format identifiers keep their old value so backups saved before the rename still import', () => {
  const cloud = read('js/KanoCloudSave.js');
  assert.match(cloud, /app: 'Kano Life'/);
  assert.match(cloud, /parsed\?\.app === 'Kano Life'/);
  const workshop = read('js/KanoGameplayPresentationRepair.js');
  assert.ok((workshop.match(/application: 'Kano Life'/g) || []).length >= 3);
  assert.match(workshop, /backup\.application !== 'Kano Life'/);
});
