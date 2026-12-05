import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));

test('link preview uses an absolute picture URL and a large card', () => {
  assert.match(html, /property="og:image" content="https:\/\/kano-run\.vercel\.app\/icons\/share-card\.jpg"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /property="og:image:width" content="1200"/);
  assert.match(html, /property="og:image:height" content="630"/);
});

test('share picture exists and stays small enough for WhatsApp to show it', () => {
  const size = statSync(new URL('../public/icons/share-card.jpg', import.meta.url)).size;
  assert.ok(size > 10_000 && size < 300_000, `share card is ${size} bytes`);
});

test('manifest has a narrow and a wide screenshot for the richer install sheet', () => {
  const forms = (manifest.screenshots || []).map((s) => s.form_factor).sort();
  assert.deepEqual(forms, ['narrow', 'wide']);
  for (const shot of manifest.screenshots) {
    const size = statSync(new URL(`../public${shot.src}`, import.meta.url)).size;
    assert.ok(size > 10_000 && size < 500_000, `${shot.src} is ${size} bytes`);
  }
});
