// Phone comfort: vibration on crashes and drops, screen stays awake while driving,
// share-score button on the run report, and an install button when the browser offers one.
// Every feature checks that the phone supports it and silently does nothing otherwise.
(function () {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const HAPTICS_KEY = 'kano-haptics';
  const SITE = 'https://kano-run.vercel.app';

  function readFlag() {
    try { return localStorage.getItem(HAPTICS_KEY) !== 'off'; } catch { return true; }
  }
  function writeFlag(on) {
    try { localStorage.setItem(HAPTICS_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
  }
  let hapticsOn = readFlag();

  function buzz(pattern) {
    if (!hapticsOn || typeof navigator.vibrate !== 'function') return;
    try { navigator.vibrate(pattern); } catch { /* not allowed right now */ }
  }
  const game = () => window.kanoGame;
  const playing = () => { const g = game(); return !!g && g.state === 'PLAY'; };

  // ---- Vibration: watch the run counters instead of editing the driving code ----
  let seen = null;
  setInterval(() => {
    const g = game();
    if (!g || !g.s || g.state !== 'PLAY') { seen = null; return; }
    const now = { c: g.s.collisions || 0, p: g.s.potholeHits || 0, d: g.s.drops || 0 };
    if (seen) {
      if (now.c > seen.c) buzz([45, 30, 70]);
      else if (now.p > seen.p) buzz(28);
      else if (now.d > seen.d) buzz([14, 40, 14]);
    }
    seen = now;
  }, 140);

  // ---- Screen stays awake while the player is driving ----
  let lock = null;
  async function holdScreen() {
    if (!('wakeLock' in navigator) || lock || document.hidden || !playing()) return;
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } catch { lock = null; }
  }
  function letScreenSleep() {
    if (!lock) return;
    try { lock.release(); } catch { /* already released */ }
    lock = null;
  }
  setInterval(() => { if (playing()) holdScreen(); else letScreenSleep(); }, 2500);
  document.addEventListener('visibilitychange', () => { if (document.hidden) letScreenSleep(); });

  // ---- Menu: vibration switch and install button ----
  function enhanceMenu() {
    const menu = document.getElementById('menu-screen');
    if (!menu || menu.dataset.kanoComfort) return;
    menu.dataset.kanoComfort = '1';

    if (typeof navigator.vibrate === 'function') {
      const note = menu.querySelector('.menu-settings-note');
      const row = document.createElement('div');
      row.className = 'setting-row';
      row.innerHTML = '<label for="haptics-select">Vibration</label>'
        + '<select id="haptics-select"><option value="on">On</option><option value="off">Off</option></select>';
      (note || menu.querySelector('.panel')).insertAdjacentElement(note ? 'beforebegin' : 'beforeend', row);
      const select = row.querySelector('select');
      select.value = hapticsOn ? 'on' : 'off';
      select.addEventListener('change', () => {
        hapticsOn = select.value === 'on';
        writeFlag(hapticsOn);
        if (hapticsOn) buzz(30);
      });
    }
  }

  let installEvent = null;
  function showInstallButton() {
    const actions = document.querySelector('#menu-screen .menu-actions');
    if (!actions || document.getElementById('kano-install-btn') || !installEvent) return;
    const button = document.createElement('button');
    button.id = 'kano-install-btn';
    button.type = 'button';
    button.textContent = 'INSTALL KANO LIFE ON YOUR PHONE';
    button.addEventListener('click', async () => {
      const ev = installEvent;
      if (!ev) return;
      installEvent = null;
      button.remove();
      try { await ev.prompt(); } catch { /* dismissed */ }
    });
    actions.insertBefore(button, actions.firstChild);
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installEvent = event;
    showInstallButton();
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    document.getElementById('kano-install-btn')?.remove();
  });

  // ---- Run report: share your score ----
  function enhanceRunReport() {
    const actions = document.querySelector('#over-screen .menu-actions');
    if (!actions || document.getElementById('share-score-btn')) return;
    const button = document.createElement('button');
    button.id = 'share-score-btn';
    button.type = 'button';
    button.textContent = 'SHARE MY SCORE';
    button.addEventListener('click', async () => {
      const score = (document.getElementById('over-score')?.textContent || '0').trim();
      const km = (document.getElementById('over-distance')?.textContent || '').trim();
      const text = `I scored ${score}${km ? ` and drove ${km}` : ''} as a Kano keke driver. Can you beat me? 🛺`;
      try {
        if (navigator.share) {
          await navigator.share({ title: 'Kano Life', text, url: SITE });
        } else if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(`${text} ${SITE}`);
          button.textContent = 'COPIED · PASTE IT ANYWHERE';
          setTimeout(() => { button.textContent = 'SHARE MY SCORE'; }, 2500);
        }
      } catch { /* the player closed the share sheet */ }
    });
    actions.insertBefore(button, document.getElementById('home-btn'));
  }

  function init() { enhanceMenu(); enhanceRunReport(); showInstallButton(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  // The screens can be rebuilt by other start-page modules; check again shortly after load.
  setTimeout(init, 2500);
  setTimeout(init, 8000);
})();
