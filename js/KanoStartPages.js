/**
 * Start screen pages. The start screen used to be one long scrolling column (title, handler, route, actions, wallet, career, extras,
 * tribe challenges, credits). It is now three pages with a tab bar: PLAY, CAREER and MORE. Other modules keep adding their own
 * panels to the start card, so every child is classified by a rule (unknown panels land on MORE) and re-classified when it changes.
 */
const PAGES = [
  { id: 'play', label: 'PLAY', icon: '🛺' },
  { id: 'career', label: 'CAREER', icon: '💼' },
  { id: 'more', label: 'MORE', icon: '☰' },
];

const PLAY = '.brand-mark,.eyebrow,h1,.subtitle,.kano-keke-hero,.start-fields,.start-actions,#kano-resume-run-button';
const CAREER = '.start-meta,#kano-career-progress,#kano-economy-guidance,#kano-social-drama-btn,#life-career-btn,.kano-wallet,.kano-daily';

function css() {
  if (document.getElementById('kano-start-pages-css')) return;
  const s = document.createElement('style');
  s.id = 'kano-start-pages-css';
  s.textContent = `
#start-screen .start-card{padding-bottom:78px!important;max-height:100%;overflow-y:auto;overscroll-behavior:contain}
#start-screen[data-kpage] .start-card>[data-kp]{display:none!important}
#start-screen[data-kpage="play"] .start-card>[data-kp="play"],
#start-screen[data-kpage="career"] .start-card>[data-kp="career"],
#start-screen[data-kpage="more"] .start-card>[data-kp="more"]{display:revert!important}
#start-screen[data-kpage="play"] .start-card>.kano-keke-hero{height:min(20vh,150px)!important;margin:2px 0 8px!important}
#start-screen[data-kpage="play"] .start-card>.subtitle{margin-bottom:4px!important}
#start-screen[data-kpage="play"] .start-card>#kano-resume-run-button[data-kp]{display:block!important}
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
  [/^PEOPLE · RELATIONSHIPS & SOCIAL LIFE$/, 'PEOPLE'],
  [/^LIFE & CAREER · SIMS & SETTINGS$/, 'SETTINGS'],
  [/Cleared (\d+)× · Best (\d+) · Not selected/, 'Done $1 times · Best $2'],
  [/Cleared (\d+)× · Best (\d+) · Selected/, 'Done $1 times · Best $2 · Chosen'],
  [/Challenge progress and career XP are saved in this browser\./, 'Your progress is saved on this phone.'],
  [/^GARAGE · DRIVERS & PAINT$/, 'GARAGE'],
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

function classify(card) {
  for (const child of card.children) {
    const page = child.matches(PLAY) ? 'play' : child.matches(CAREER) ? 'career' : 'more';
    if (child.dataset.kp !== page) child.dataset.kp = page;
  }
}

function show(screen, page) {
  screen.dataset.kpage = page;
  screen.querySelectorAll('#kano-start-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.page === page)));
  const card = screen.querySelector('.start-card');
  if (card) card.scrollTop = 0;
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
