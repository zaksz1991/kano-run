// When the player leaves the game (home button, phone call, another app, screen off) the drive pauses
// and the sound stops, so the keke never keeps driving or the radio playing in the background.
(function () {
  if (typeof document === 'undefined') return;
  let silenced = [];
  function mediaOf(game) {
    const a = game && game.audio;
    return a ? [a.engineAudio, a.radioAudio, a.hornAudio].filter(Boolean) : [];
  }
  function onHide() {
    const game = window.kanoGame;
    if (!game) return;
    try {
      if (game.state === 'PLAY' && !game.s?.event) game.menu();
    } catch { /* never block leaving the app */ }
    try {
      silenced = mediaOf(game).filter((el) => !el.paused);
      silenced.forEach((el) => el.pause());
      game.audio?.ctx?.suspend?.();
    } catch { /* optional */ }
  }
  function onShow() {
    const game = window.kanoGame;
    if (!game) return;
    try {
      game.audio?.ctx?.resume?.();
      silenced.forEach((el) => { const r = el.play(); if (r && r.catch) r.catch(() => {}); });
      silenced = [];
    } catch { /* optional */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) onHide(); else onShow(); });
})();
