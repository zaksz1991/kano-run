// One-tap radio on the driving screen: shows the current Kano station and changes it without opening the pause menu.
(function () {
  if (typeof document === 'undefined') return;
  function setup() {
    const controls = document.getElementById('drive-controls');
    const source = document.getElementById('radio-btn');
    if (!controls || !source) return false;
    if (document.getElementById('kano-radio-hud')) return true;
    const style = document.createElement('style');
    style.textContent = '#kano-radio-hud{position:fixed;right:8px;top:min(25.5%,206px);z-index:31;padding:6px 12px;border-radius:999px;border:1px solid #f5c431;background:rgba(10,30,24,.82);color:#fff;font:800 12px system-ui,sans-serif;letter-spacing:.02em;display:none;touch-action:manipulation}#kano-radio-hud.on{display:block}#kano-radio-hud-toggle{position:fixed;right:8px;top:calc(min(25.5%,206px) + 38px);z-index:31;min-width:92px;min-height:34px;padding:6px 12px;border-radius:999px;border:1px solid #00b4d8;background:rgba(16,44,67,.9);color:#e7fbff;font:900 11px system-ui,sans-serif;letter-spacing:.04em;display:none;touch-action:manipulation;cursor:pointer}#kano-radio-hud-toggle.on{display:block}';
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
    // RADIO ON / OFF, always one tap away while driving. The saved switch itself lives in radio.js.
    const power = document.createElement('button');
    power.id = 'kano-radio-hud-toggle';
    power.type = 'button';
    power.setAttribute('aria-label', 'Switch the radio on or off');
    power.addEventListener('click', (event) => {
      event.preventDefault();
      try { window.kanoRadioControls && window.kanoRadioControls.toggle(); } catch (error) { console.warn('[Kano Radio] Could not switch the radio.', error); }
      setTimeout(refresh, 60);
    });
    document.body.appendChild(power);
    function refresh() {
      const driving = Boolean(controls.offsetParent) && !document.querySelector('.screen:not(.hidden)');
      btn.classList.toggle('on', driving);
      const label = document.getElementById('radio-label');
      const station = window.kanoRadioControls && window.kanoRadioControls.current && window.kanoRadioControls.current();
      // The saved station is the truth: the HUD label only catches up when the game next draws its HUD (not while paused).
      const text = (station && station.name ? `${station.name} ${station.freq || ''}`.trim().toUpperCase() : '')
        || (label && label.textContent ? label.textContent.trim() : '') || 'KANO RADIO';
      const radio = window.kanoRadioControls;
      const powered = !radio || radio.powerOn() !== false;
      const next = '📻 ' + text + (powered ? '' : ' · OFF');
      if (btn.textContent !== next) btn.textContent = next;
      power.classList.toggle('on', driving);
      if (driving) {
        // Sit directly under the station pill wherever other styles have put it, never on top of it.
        const box = btn.getBoundingClientRect();
        if (box.height > 0) {
          // On a phone held sideways there is no room under the pill (the day card is there), so go to its left instead.
          const sideways = window.innerHeight < 480;
          const top = Math.round(sideways ? box.top + (box.height - 34) / 2 : box.bottom + 5) + 'px';
          const right = Math.max(0, Math.round(sideways ? window.innerWidth - box.left + 6 : window.innerWidth - box.right)) + 'px';
          if (power.style.top !== top) power.style.top = top;
          if (power.style.right !== right) power.style.right = right;
        }
      }
      const word = powered ? 'RADIO ON' : 'RADIO OFF';
      if (power.textContent !== word) power.textContent = word;
      power.setAttribute('aria-pressed', String(powered));
      power.classList.toggle('is-on', powered);
      power.classList.toggle('is-off', !powered);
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
