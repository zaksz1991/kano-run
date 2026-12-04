// One-tap radio on the driving screen: shows the current Kano station and changes it without opening the pause menu.
(function () {
  if (typeof document === 'undefined') return;
  function setup() {
    const controls = document.getElementById('drive-controls');
    const source = document.getElementById('radio-btn');
    if (!controls || !source) return false;
    if (document.getElementById('kano-radio-hud')) return true;
    const style = document.createElement('style');
    style.textContent = '#kano-radio-hud{position:fixed;right:8px;top:min(25.5%,206px);z-index:31;padding:6px 12px;border-radius:999px;border:1px solid #f5c431;background:rgba(10,30,24,.82);color:#fff;font:800 12px system-ui,sans-serif;letter-spacing:.02em;display:none;touch-action:manipulation}#kano-radio-hud.on{display:block}';
    document.head.appendChild(style);
    const btn = document.createElement('button');
    btn.id = 'kano-radio-hud';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Change radio station');
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      source.click();
      setTimeout(refresh, 150);
    });
    document.body.appendChild(btn);
    function refresh() {
      const driving = Boolean(controls.offsetParent) && !document.querySelector('.screen:not(.hidden)');
      btn.classList.toggle('on', driving);
      const label = document.getElementById('radio-label');
      const text = (label && label.textContent ? label.textContent.trim() : '') || 'KANO RADIO';
      const next = '📻 ' + text;
      if (btn.textContent !== next) btn.textContent = next;
    }
    setInterval(refresh, 1000);
    refresh();
    return true;
  }
  function boot() {
    if (setup()) return;
    let tries = 0;
    const timer = setInterval(() => { tries += 1; if (setup() || tries > 80) clearInterval(timer); }, 250);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
