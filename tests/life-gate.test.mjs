import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';

const gate = await import('../js/KanoLifeGate.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('MY LIFE opens at mission level 5 and not before', () => {
  assert.equal(gate.LIFE_UNLOCK_LEVEL, 5);
  for (const level of [undefined, 0, 1, 2, 3, 4]) assert.equal(gate.lifeStatus({ driveMissionLevel: level }).unlocked, false, `level ${level}`);
  for (const level of [5, 6, 12, 20]) assert.equal(gate.lifeStatus({ driveMissionLevel: level }).unlocked, true, `level ${level}`);
});

test('the lock card says how far away level 5 is', () => {
  const st = gate.lifeStatus({ driveMissionLevel: 2 });
  assert.equal(st.left, 3);
  const t = gate.lockCardText(st);
  assert.match(t.title, /LEVEL 5/);
  assert.match(t.body, /level 2/);
  assert.match(t.body, /3 more mission levels/);
  assert.match(t.body, /Settings are always open/);
  assert.equal(gate.lockCardText(gate.lifeStatus({ driveMissionLevel: 4 })).body.includes('1 more mission level to'), true);
  assert.equal(gate.lockCardText(gate.lifeStatus({ driveMissionLevel: 1 })).pct, 0);
  assert.equal(gate.lockCardText(gate.lifeStatus({ driveMissionLevel: 4 })).pct, 75);
});

test('an existing player with a played game is opened once; a brand-new save stays locked', () => {
  const veteran = { lastRuns: [{ score: 10 }], banking: { totalEarned: 200 } };
  assert.equal(gate.migrateLifeGate(veteran), true);
  assert.equal(veteran.lifeUnlocked, true);
  assert.equal(gate.lifeStatus(veteran).unlocked, true);
  const fresh = { lastRuns: [], banking: { totalEarned: 0 } };
  assert.equal(gate.migrateLifeGate(fresh), true);
  assert.equal(fresh.lifeUnlocked, undefined);
  assert.equal(gate.lifeStatus(fresh).unlocked, false);
  assert.equal(gate.migrateLifeGate(fresh), false, 'runs once');
  // a new player who then plays is NOT opened later by the migration
  fresh.lastRuns.push({ score: 5 });
  assert.equal(gate.migrateLifeGate(fresh), false);
  assert.equal(gate.lifeStatus(fresh).unlocked, false);
});

test('finishing level 4 is what opens MY LIFE', () => {
  assert.equal(gate.lifeUnlockedByLevel(4, 5), true);
  assert.equal(gate.lifeUnlockedByLevel(3, 4), false);
  assert.equal(gate.lifeUnlockedByLevel(5, 6), false);
});

test('the lock never takes Settings away, and the background life systems are untouched', () => {
  const src = read('js/KanoLifeGate.js');
  // the Life & Career screen (which holds Settings) is never hidden, only its life panels
  assert.match(src, /klc-locked/);
  assert.match(src, /#klc-hub-settings/);
  assert.match(src, /life-career-menu-btn\{display:inline-flex!important\}/);
  assert.doesNotMatch(src, /import\('\.\/KanoNorthernDriver/);
  // it is classified onto the MY LIFE tab and loaded with the start pages
  assert.match(read('js/KanoStartPages.js'), /import \{ nextUnlock \} from '\.\/KanoLifeGate\.js'/);
  assert.match(read('js/KanoStartPages.js'), /const CAREER = '#kano-life-lock,/);
  // finishing level 4 announces it
  assert.match(read('js/KanoStopGuide.js'), /lifeUnlockedByLevel\(challenge\.level, nextLevel\)/);
});

test('the page watcher cannot loop: writes are only made when something changed, and re-runs wait on a timer', () => {
  const src = read('js/KanoLifeGate.js');
  const body = src.slice(src.indexOf('export function applyLifeGate'), src.indexOf('function guardClicks'));
  // an unconditional textContent write inside a watched subtree re-triggers the watcher forever and freezes the page
  assert.doesNotMatch(body, /\.textContent\s*=/, 'use setText(), which skips unchanged text');
  assert.match(src, /function setText\(el, text\) \{ if \(el && el\.textContent !== text\)/);
  assert.match(src, /setTimeout\(\(\) => \{ queued = false; run\(\); \}, 80\)/);
  assert.doesNotMatch(src, /queueMicrotask/);
});

test('the Missions tab shows the same level as the board in the run, and what comes next', () => {
  const src = read('js/KanoStartPages.js');
  assert.match(src, /save\.driveMissionLevel/);
  assert.doesNotMatch(src, /save\.tribeChallenges/);
  // next reward: paints and drivers from MISSION_UNLOCKS, plus MY LIFE while it is locked
  assert.deepEqual(gate.nextUnlock(1, { driveMissionLevel: 1 }), { level: 2, name: 'Arewa Green paint' });
  assert.deepEqual(gate.nextUnlock(4, { driveMissionLevel: 4 }), { level: 5, name: 'MY LIFE' });
  assert.deepEqual(gate.nextUnlock(5, { driveMissionLevel: 5 }), { level: 6, name: 'Radio Lover (driver)' });
  assert.equal(gate.nextUnlock(18, { driveMissionLevel: 18 }), null);
});

// ---------- panel-only life screens load on a tap ----------
const PANEL_ONLY = ['SkillsPathways', 'Parenthood', 'LefeNegotiation', 'SocialNetwork'].map((n) => `js/KanoNorthernDriver${n}Upgrade.js`);

test('four panel-only life screens wait for a tap; the background simulation still loads after the keke', () => {
  const html = read('index.html');
  const tpl = html.slice(html.indexOf('<template id="kano-deferred-modules">'), html.indexOf('</template>'));
  for (const file of PANEL_ONLY) {
    assert.ok(tpl.includes(`<script type="module" data-click="life" src="/${file}"></script>`), `${file} is marked data-click="life" inside the deferred template`);
  }
  const marked = tpl.match(/data-click="life"/g) || [];
  assert.equal(marked.length, 4, 'exactly four');
  // the loader that starts the rest after the keke skips them, and the gate loads them from that same list
  assert.match(html, /querySelectorAll\('script\[src\]:not\(\[data-click\]\)'\)/);
  const gate = read('js/KanoLifeGate.js');
  assert.match(gate, /querySelectorAll\('script\[data-click="life"\]\[src\]'\)/);
  // the background systems (jobs, seasons, adashi, civic projects, social drama, culture, markets) are NOT marked
  for (const keep of ['EmploymentSchedule', 'CareerProgression', 'SeasonalResilience', 'AdashiSupport', 'CivicProjects', 'SocialDrama', 'AureJourney']) {
    assert.ok(!tpl.includes(`data-click="life" src="/js/KanoNorthernDriver${keep}Upgrade.js"`), `${keep} keeps loading in the background`);
  }
});

test('only a tap by an unlocked player loads them', () => {
  const gate = read('js/KanoLifeGate.js');
  const guard = gate.slice(gate.indexOf('function guardClicks'), gate.indexOf('let installed'));
  // the locked branch never loads panels; the unlocked branch loads them for life buttons and the MY LIFE tab
  assert.match(guard, /if \(lifeStatus\(\)\.unlocked\) \{\s*if \(event\.target\?\.closest\?\.\(LIFE_TRIGGERS\)\) void loadLifePanels\(\);\s*return;\s*\}/);
  assert.match(gate, /#kano-start-tabs button\[data-page="career"\]/);
});

test('nothing else imports the panel-only screens, so they really are separate from the start-up and background downloads', async () => {
  const { importsOf, startupFiles } = await import('../scripts/generate-preload.mjs');
  const html = read('index.html');
  const tpl = html.slice(html.indexOf('<template id="kano-deferred-modules">'), html.indexOf('</template>'));
  const roots = [...tpl.matchAll(/<script type="module"([^>]*)src="\/(js\/[^"]+)"/g)].map((m) => ({ file: m[2], lazy: /data-click/.test(m[1]) }));
  const closure = (start) => {
    const seen = new Set(); const stack = [...start];
    while (stack.length) {
      const f = stack.pop();
      if (seen.has(f)) continue;
      seen.add(f);
      let deps = [];
      try { deps = importsOf(f); } catch { /* not a source file */ }
      for (const d of deps) stack.push(relative(process.cwd(), d).split('\\').join('/'));
    }
    return seen;
  };
  const stay = closure([...roots.filter((r) => !r.lazy).map((r) => r.file), ...startupFiles().map((f) => f.replace(/^\//, ''))]);
  const lazy = closure(roots.filter((r) => r.lazy).map((r) => r.file));
  // the check is real: known background modules and start-up files are found on the loaded-without-a-tap side
  for (const known of ['js/main.js', 'js/KanoLifeGate.js', 'js/KanoNorthernDriverAureJourneyUpgrade.js', 'js/KanoNorthernDriverAureAndCultureUpgrade.js', 'js/KanoNorthernDriverSocialDramaUpgrade.js']) {
    assert.ok(stay.has(known), `${known} is on the loaded-without-a-tap side`);
  }
  for (const file of PANEL_ONLY) {
    assert.ok(lazy.has(file));
    assert.ok(!stay.has(file), `${file} must not be imported by anything that loads without a tap`);
  }
  const only = [...lazy].filter((f) => !stay.has(f));
  assert.ok(only.length >= 7, `at least 7 files wait for a tap (found ${only.length})`);
});
