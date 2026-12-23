import { save } from './storage.js';
import { nextUnlock } from './KanoLifeGate.js';
/**
 * Start screen pages. The start screen used to be one long scrolling column (title, handler, route, actions, wallet, career, extras,
 * tribe challenges, credits). It is now three pages with a tab bar: PLAY, CAREER and MORE. Other modules keep adding their own
 * panels to the start card, so every child is classified by a rule (unknown panels land on MORE) and re-classified when it changes.
 */
const PAGES = [
  { id: 'play', label: 'PLAY', icon: '🛺' },
  { id: 'career', label: 'MY LIFE', icon: '👤' },
  { id: 'more', label: 'CHALLENGES', icon: '🏁' },
  { id: 'missions', label: 'MISSIONS', icon: '🎯' },
];

const PLAY = '.brand-mark,.eyebrow,h1,.subtitle,.kano-keke-hero,.start-fields,.start-actions,#kano-resume-run-button,.kano-legal';
const CAREER = '#kano-life-lock,.start-meta,#kano-career-progress,#kano-economy-guidance,#kano-social-drama-btn,#life-career-btn,.kano-wallet,.kano-daily';

function css() {
  if (document.getElementById('kano-start-pages-css')) return;
  const s = document.createElement('style');
  s.id = 'kano-start-pages-css';
  s.textContent = `
#start-screen .start-card{padding-bottom:78px!important;max-height:100%;overflow-y:auto;overscroll-behavior:contain}
#start-screen[data-kpage] .start-card [data-kp]{display:none!important}
#start-screen[data-kpage="play"] .start-card [data-kp="play"],
#start-screen[data-kpage="career"] .start-card [data-kp="career"],
#start-screen[data-kpage="more"] .start-card [data-kp="more"],
#start-screen[data-kpage="missions"] .start-card [data-kp="missions"]{display:revert!important}
#kano-road-choice{display:flex;gap:8px;align-items:center;margin:6px 0 8px;font:800 12px system-ui,sans-serif;color:#eef3f7;letter-spacing:.06em}
#kano-road-choice span{flex:0 0 auto}
#kano-road-choice button{flex:1;min-height:42px;border-radius:12px;border:2px solid #ffffff40;background:rgba(255,255,255,.08);color:#fff;font:800 13px system-ui,sans-serif}
#kano-road-choice button[aria-pressed="true"]{background:#f5c431;color:#1b1405;border-color:#f5c431}
#kano-missions-panel{text-align:left;color:#eef3f7;font:600 14px/1.4 system-ui,sans-serif}
#kano-missions-panel h3{margin:12px 0 6px;font:800 13px system-ui;letter-spacing:.08em;color:#f5c431}
#kano-missions-panel .m{padding:9px 11px;margin:0 0 7px;border-radius:12px;background:rgba(255,255,255,.07);border-left:4px solid #f5c431}
#kano-missions-panel .m.done{border-left-color:#3ecf7a}
#kano-missions-panel .m b{display:block;font-size:14px}
#kano-missions-panel .m span{opacity:.85;font-size:12.5px}
#start-screen .start-card .start-extra{display:contents!important}
#start-screen .start-card .kano-legal{display:flex;justify-content:center;gap:8px;margin:10px 0 2px;font:700 11px system-ui,sans-serif;letter-spacing:.1em}
#start-screen .start-card .kano-legal a{padding:6px 4px;min-height:32px;display:inline-flex;align-items:center}
#start-screen[data-kpage] .start-card #kano-economy-guidance,#start-screen[data-kpage] .start-card #kano-career-progress>span,#start-screen[data-kpage] .start-card .kano-tribe-challenges-note,#start-screen[data-kpage] .start-card #daily-streak,#start-screen[data-kpage] .start-card #kano-resume-run-button:empty{display:none!important}
#start-screen[data-kpage="career"] .start-card .start-meta{display:grid!important;grid-template-columns:1fr 1fr;gap:8px;margin:6px 0}
#start-screen[data-kpage="career"] .start-card #kano-career-progress{display:block!important;margin:4px 0 10px}
#start-screen[data-kpage="career"] .start-card button[data-kp="career"]{display:flex!important;align-items:center;justify-content:center;width:100%;min-height:58px;margin:0 0 10px;font-size:16px;letter-spacing:.06em}
#start-screen[data-kpage="play"] .start-card>.kano-keke-hero{height:min(23vh,178px)!important;margin:2px 0 8px!important}
#start-screen[data-kpage="play"] .start-card>.subtitle{margin-bottom:4px!important}
#start-screen[data-kpage="play"] .start-card .kano-legal{display:flex!important;justify-content:center;gap:8px;margin:6px 0 0!important;opacity:.7}
#start-screen[data-kpage="play"] .start-card>#kano-resume-run-button[data-kp]:not(:empty){display:block!important}
#kano-start-tabs{position:absolute;left:50%;bottom:calc(10px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:5;display:flex;gap:6px;width:min(94%,440px);padding:6px;border-radius:16px;background:rgba(9,14,20,.94);border:1px solid rgba(245,196,49,.5);box-shadow:0 8px 24px #0009}
#kano-start-tabs button{flex:1;min-height:44px;border-radius:11px;border:1px solid transparent;background:transparent;color:#cfd8df;font:800 12px/1.1 system-ui,sans-serif;letter-spacing:.08em;cursor:pointer;touch-action:manipulation}
#kano-start-tabs button span{display:block;font-size:17px;margin-bottom:2px}
#kano-start-tabs button[aria-selected="true"]{background:#f5c431;color:#1b1405}
`;
  document.head.appendChild(s);
}

// Plain wording: the start screen used game-developer terms. Text is rewritten in place, whichever module wrote it.
const WORDS = [
  [/^HANDLE$/, 'YOUR NAME'],
  [/^BANKED WALLET$/, 'MY MONEY'],
  [/^COMPLETED-RUN PAYOUTS$/, 'EARNINGS FROM FINISHED DAYS'],
  [/Current streak:\s*(\d+)\s*day\(s\)/, 'Days in a row: $1'],
  [/CAREER LEVEL (\d+) · (\d+) TOTAL XP/, 'LEVEL $1 · $2 XP'],
  [/([\d.]+) lifetime km · (\d+) runs/, '$1 km driven · $2 days played'],
  [/^RUN SCORE = points.*$/, 'You are paid 65% of the fares you earn, plus a bonus for a good score.'],
  [/^PEOPLE · RELATIONSHIPS & SOCIAL LIFE$/, '👥  PEOPLE'],
  [/^PEOPLE$/, '👥  PEOPLE'],
  [/^LIFE & CAREER · SIMS & SETTINGS$/, '⚙️  SETTINGS'],
  [/^SETTINGS$/, '⚙️  SETTINGS'],
  [/Cleared (\d+)× · Best (\d+) · Not selected/, 'Done $1 times · Best $2'],
  [/Cleared (\d+)× · Best (\d+) · Selected/, 'Done $1 times · Best $2 · Chosen'],
  [/Challenge progress and career XP are saved in this browser\./, 'Your progress is saved on this phone.'],
  [/^GARAGE · DRIVERS & PAINT$/, '🛠  GARAGE'],
  [/^GARAGE$/, '🛠  GARAGE'],
];
function plain(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const raw = node.nodeValue;
    const t = raw.trim();
    if (t.length < 3) continue;
    for (const [re, to] of WORDS) {
      if (re.test(t)) { const next = raw.replace(t, t.replace(re, to)); if (next !== raw) node.nodeValue = next; break; }
    }
  }
}

function roadChoice(card) {
  let el = card.querySelector('#kano-road-choice');
  const sel = document.getElementById('road-select');
  if (!el) {
    el = document.createElement('div'); el.id = 'kano-road-choice'; el.dataset.kp = 'play';
    el.innerHTML = '<span>ROAD</span><button type="button" data-road="oneway">ONE-WAY</button><button type="button" data-road="twoway">TWO-WAY</button>';
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-road]'); if (!b) return;
      const s2 = document.getElementById('road-select');
      if (s2) { s2.value = b.dataset.road; s2.dispatchEvent(new Event('change', { bubbles: true })); }
      else { try { save.roadMode = b.dataset.road; } catch (_) { /* optional */ } }
      roadChoice(card);
    });
    const anchor = card.querySelector('.start-actions,#start-button,button.primary');
    if (anchor && anchor.parentNode === card) card.insertBefore(el, anchor); else card.appendChild(el);
  }
  const cur = (sel && sel.value) || save.roadMode || 'oneway';
  el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.road === cur)));
}

function missionsPanel(card) {
  let el = card.querySelector('#kano-missions-panel');
  if (!el) { el = document.createElement('div'); el.id = 'kano-missions-panel'; el.dataset.kp = 'missions'; card.appendChild(el); }
  // The level shown here is the same mission level as the board in the run (save.driveMissionLevel).
  const cur = Math.max(1, Math.min(20, Math.floor(Number(save.driveMissionLevel) || 1)));
  const done = cur - 1;
  const nu = nextUnlock(cur);
  const nuText = nu ? ` Next reward: ${nu.name} at level ${nu.level}.` : '';
  const money = Math.floor(Number(save.money) || 0).toLocaleString();
  const row = (title, text, ok) => `<div class="m${ok ? ' done' : ''}"><b>${ok ? '✅ ' : '▶ '}${title}</b><span>${text}</span></div>`;
  const html = `<h3>YOUR MISSION NOW</h3>${row('Level ' + cur + ' challenge', 'Finish it to open Level ' + Math.min(20, cur + 1) + '. Every level is harder and pays more.' + nuText, false)}
<h3>MISSION ACCOMPLISHED</h3>${row(done + ' challenge level' + (done === 1 ? '' : 's') + ' finished', done ? 'Well done. Keep going for the next level.' : 'Nothing finished yet. Start a run and complete your first challenge.', done > 0)}
<h3>HOW IT WORKS</h3>
${row('Passengers', 'Look for the green PICK UP sign on the side of the road. Pull over onto the grey shoulder beside it and wait for them to board.', false)}
${row('Where is the passenger?', 'The top-left box tells you the pick-up place and the distance in metres.', false)}
${row('Drop-off and pay', 'Drive to the drop-off place. The customer pays. If they have no change or no cash, you can accept a transfer.', false)}
${row('Unlock a new keke or driver', 'Earn money from fares, open GARAGE on MY LIFE. You have ₦' + money + '. Pick what you can afford.', false)}
${row('Flyover', 'Drive on the bridge, or stay on the side roads. Both work.', false)}
${row('Pedestrians and traffic', 'Slow down for people crossing, goats and cows. Karota officers check your driving.', false)}
${row('Real life', 'Your driver gets hungry and tired, so stop to eat and rest. Rent and daily needs come out of your money.', false)}
${(() => { const f = (save.lifestyle && save.lifestyle.family) || {}; const mood = (n) => (n >= 4 ? 'Very close' : n >= 1 ? 'Happy' : n <= -2 ? 'Upset' : 'Okay'); return row('Your people', 'Girlfriend: ' + mood(Number(f.girlfriend) || 0) + ' · Home: ' + mood(Number(f.home) || 0) + ' · Relatives: ' + mood(Number(f.kin) || 0) + ' · Friends: ' + (Number(save.lifestyle && save.lifestyle.friends) || 0) + '. Answer their calls and send what you can. They remember you.', false); })()}
<details style="margin-top:10px;font:600 12px/1.5 system-ui,sans-serif;opacity:.85"><summary style="cursor:pointer">About · Privacy · Version 1.0.0</summary><p style="margin:6px 0 0">Kano Run by Ruffneck Entertainment, Lagos.</p><p style="margin:6px 0 0">Your progress is saved on this phone. If you enter a handle and play online, only your handle, score, tribe and an anonymous player ID are sent to the leaderboard. The game does not collect your name, contacts or location.</p><p style="margin:6px 0 0"><a href="/privacy" target="_blank" rel="noopener" style="color:inherit">Read the full Privacy Policy</a> · <a href="/terms" target="_blank" rel="noopener" style="color:inherit">Terms of Use</a></p></details>`;
  if (el.__html !== html) { el.__html = html; el.innerHTML = html; }
}

function classify(card) {
  missionsPanel(card);
  roadChoice(card);
  const setKp = (el, page) => { if (el.dataset.kp !== page) el.dataset.kp = page; };
  for (const child of card.children) {
    if (child.id === 'kano-missions-panel' || child.id === 'kano-road-choice' || child.id === 'kano-progress-hub') continue;
    if (child.classList.contains('start-extra')) {
      for (const btn of child.children) setKp(btn, btn.id === 'garage-btn' ? 'career' : 'more');
      continue;
    }
    setKp(child, child.matches(PLAY) ? 'play' : child.matches(CAREER) ? 'career' : 'more');
  }
}

function show(screen, page) {
  screen.dataset.kpage = page;
  // The sponsored-routes card is only fetched when someone opens CHALLENGES.
  if (page === 'more') import('./KanoSponsoredRoutesUi.js').catch(() => {});
  // The goals hub (daily, weekly, level, achievements) is only fetched when MISSIONS is opened.
  if (page === 'missions') {
    const startCard = screen.querySelector('.start-card');
    import('./KanoProgressionUi.js').then((m) => { if (startCard) m.mountHub(startCard); }).catch(() => {});
  }
  screen.querySelectorAll('#kano-start-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.page === page)));
  const card = screen.querySelector('.start-card');
  if (card) { missionsPanel(card); card.scrollTop = 0; }
}

function setup() {
  const screen = document.getElementById('start-screen');
  const card = screen?.querySelector('.start-card');
  if (!screen || !card) return false;
  css();
  if (!screen.querySelector('#kano-start-tabs')) {
    const bar = document.createElement('div');
    bar.id = 'kano-start-tabs';
    bar.setAttribute('role', 'tablist');
    for (const page of PAGES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.page = page.id;
      b.setAttribute('role', 'tab');
      b.innerHTML = `<span>${page.icon}</span>${page.label}`;
      b.addEventListener('click', () => show(screen, page.id));
      bar.appendChild(b);
    }
    screen.appendChild(bar);
  }
  classify(card);
  if (!screen.dataset.kpage) show(screen, 'play');
  if (!card.__kanoPagesObserved) {
    card.__kanoPagesObserved = true;
    new MutationObserver(() => classify(card)).observe(card, { childList: true });
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => { queued = false; plain(card); }, 120);
    }).observe(card, { childList: true, subtree: true, characterData: true });
    plain(card);
  }
  return true;
}

function boot() {
  if (setup()) return;
  let tries = 0;
  const timer = setInterval(() => { tries += 1; if (setup() || tries > 80) clearInterval(timer); }, 250);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
}
