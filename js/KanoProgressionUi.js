/**
 * Phase 7 screens, loaded on demand:
 *  - mountHub(card): the goals hub at the top of the MISSIONS page (getting started, today, this week, driver level,
 *    achievements).
 *  - renderClassPanel(ui): "Keke class" in the Garage.
 * Everything is drawn from the save through KanoProgression.mjs; taps go to KanoProgression.js and the existing storage functions.
 */
import { save, dailyLoginStatus, getDailyMissions, claimDailyMission } from './storage.js';
import { DAILY_MISSION_POOL, PAINTS } from './config.js';
import * as P from './KanoProgression.mjs';
import * as runtime from './KanoProgression.js';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};
const ui = () => window.kanoGame?.ui;

const STYLE = `
#kano-progress-hub{text-align:left;color:#eef3f7;font:600 14px/1.4 system-ui,sans-serif;margin-bottom:6px}
#kano-progress-hub h3{margin:14px 0 6px;font:800 13px system-ui;letter-spacing:.08em;color:#f5c431}
#kano-progress-hub .kph-row{padding:9px 11px;margin:0 0 7px;border-radius:12px;background:rgba(255,255,255,.07);border-left:4px solid #f5c431}
#kano-progress-hub .kph-row.done{border-left-color:#3ecf7a}
#kano-progress-hub .kph-row b{display:block;font-size:14px}
#kano-progress-hub .kph-row span.sub{display:block;opacity:.85;font-size:12.5px}
#kano-progress-hub .kph-line{display:flex;align-items:center;justify-content:space-between;gap:10px}
#kano-progress-hub .kph-bar{height:7px;margin-top:6px;border-radius:4px;background:rgba(255,255,255,.14);overflow:hidden}
#kano-progress-hub .kph-bar>i{display:block;height:100%;background:linear-gradient(90deg,#28c4a5,#f5c431)}
#kano-progress-hub button.kph-go{flex:0 0 auto;min-height:40px;padding:0 14px;border:0;border-radius:10px;background:#f5c431;color:#1b1405;font:800 12px system-ui,sans-serif;letter-spacing:.04em}
#kano-progress-hub button.kph-go:disabled{background:rgba(255,255,255,.14);color:#c4ced8}
#kano-progress-hub button.kph-wide{width:100%;min-height:48px;margin:2px 0 8px;font-size:14px}
#kano-progress-hub .kph-pips{display:flex;gap:5px;margin:7px 0 2px}
#kano-progress-hub .kph-pips i{flex:1;height:9px;border-radius:5px;background:rgba(255,255,255,.16)}
#kano-progress-hub .kph-pips i.on{background:#f5c431}
#kano-progress-hub .kph-note{margin:2px 0 6px;opacity:.8;font-size:12px}
#kano-progress-hub details{margin:6px 0}
#kano-progress-hub summary{cursor:pointer;font:800 12px system-ui;letter-spacing:.06em;opacity:.9;padding:6px 0}
#kano-progress-hub .kph-ach{display:flex;justify-content:space-between;gap:8px;padding:5px 2px;font-size:12.5px;border-top:1px solid rgba(255,255,255,.08)}
#kano-progress-hub .kph-ach.done{color:#a4eedb}
`;
function ensureStyle() {
  if (document.getElementById('kano-progress-hub-css')) return;
  const s = document.createElement('style');
  s.id = 'kano-progress-hub-css';
  s.textContent = STYLE;
  document.head.append(s);
}

function row(host, title, sub, { done = false, button = null, bar = null } = {}) {
  const r = el('div', `kph-row${done ? ' done' : ''}`);
  const line = el('div', 'kph-line');
  const copy = el('div');
  copy.append(el('b', '', title));
  if (sub) copy.append(el('span', 'sub', sub));
  line.append(copy);
  if (button) {
    const b = el('button', 'kph-go', button.text);
    b.type = 'button';
    b.disabled = Boolean(button.disabled);
    if (button.action) b.addEventListener('click', button.action);
    line.append(b);
  }
  r.append(line);
  if (bar != null) {
    const pct = Math.round(Math.max(0, Math.min(1, bar)) * 100);
    const track = el('div', 'kph-bar');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', title.replace(/^[^\w₦]+/u, ''));
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    track.setAttribute('aria-valuenow', String(pct));
    const fill = el('i');
    fill.style.width = `${pct}%`;
    track.append(fill);
    r.append(track);
  }
  host.append(r);
}

// ---------------------------------------------------------------------------------------------------------------

function sectionStarter(hub, stats) {
  const prog = P.ensureProgression(save);
  if (prog.starterClaimed) return;
  const view = P.starterView(stats);
  hub.append(el('h3', '', `GETTING STARTED · ${view.items.length - view.left} OF ${view.items.length}`));
  for (const item of view.items) row(hub, `${item.done ? '✅' : '▶'} ${item.text}`, '', { done: item.done });
  hub.append(el('p', 'kph-note', `Finish all five: ${P.naira(P.STARTER_REWARD.money)}, ${P.STARTER_REWARD.xp} XP and a streak saver.`));
}

function sectionToday(hub, rerender) {
  hub.append(el('h3', '', 'TODAY'));
  const st = dailyLoginStatus();
  const shown = st.claimed ? st.streak : st.nextStreak;
  const prog = P.ensureProgression(save);

  const box = el('div', 'kph-row' + (st.claimed ? ' done' : ''));
  const line = el('div', 'kph-line');
  const copy = el('div');
  copy.append(el('b', '', `🔥 ${shown}-day streak${st.claimed ? ' · claimed today' : ''}`));
  const next = P.nextMilestone(shown);
  const left = next ? next.days - shown : 0;
  copy.append(el('span', 'sub', next
    ? `Next streak reward (${next.label.toLowerCase()}) in ${left} day${left === 1 ? '' : 's'}: ${P.naira(next.money)}${next.paint ? ', a paint' : ''}${next.saver ? `, ${next.saver} saver${next.saver > 1 ? 's' : ''}` : ''}.`
    : 'You have every streak reward. Keep it going.'));
  line.append(copy);
  box.append(line);
  const pips = el('div', 'kph-pips');
  pips.setAttribute('role', 'img');
  pips.setAttribute('aria-label', `Streak: ${((shown - 1) % 7) + 1} of 7 days this week`);
  for (let i = 1; i <= 7; i += 1) pips.append(el('i', i <= ((shown - 1) % 7) + 1 ? 'on' : ''));
  box.append(pips);
  box.append(el('span', 'sub', `Streak savers: ${prog.savers} of ${P.MAX_SAVERS}. A saver keeps your streak alive when you miss one day.`));
  hub.append(box);

  const claim = el('button', 'kph-go kph-wide', st.claimed
    ? `COME BACK TOMORROW · DAY ${shown + 1} PAYS ${P.naira(P.dailyReward(shown + 1) + (P.milestoneFor(shown + 1)?.money || 0))}`
    : `CLAIM DAILY REWARD · ${P.naira(st.reward)}`);
  claim.type = 'button';
  claim.disabled = st.claimed;
  claim.addEventListener('click', () => { ui()?.claimDailyLogin?.(); rerender(); });
  if (st.milestone || st.usedSaver || st.welcomeBack) {
    hub.append(el('p', 'kph-note', [
      st.milestone ? `${st.milestone.label}: bonus ${P.naira(st.milestone.money)}${st.milestone.paint ? ' and a new paint' : ''}.` : '',
      st.usedSaver ? 'A streak saver will cover the day you missed.' : '',
      st.welcomeBack ? `${st.welcomeBack.label} Gift: ${P.naira(st.welcomeBack.money)}.` : '',
    ].filter(Boolean).join(' ')));
  }
  hub.append(claim);

  const missions = getDailyMissions(DAILY_MISSION_POOL);
  for (const m of missions) {
    row(hub, `${m.claimed ? '✅' : '▶'} ${m.text}`, `${Math.floor(m.progress)} / ${m.target} · ${P.naira(m.reward)}`, {
      done: m.claimed,
      bar: m.progress / Math.max(1, m.target),
      button: m.claimed ? null : {
        text: m.claimable ? 'CLAIM' : 'IN PROGRESS',
        disabled: !m.claimable,
        action: () => {
          const r = claimDailyMission(m.id, DAILY_MISSION_POOL);
          ui()?.toast?.(r.message);
          ui()?.refreshWallet?.();
          ui()?.refreshDailyMissions?.();
          window.kanoProgression?.checkAll?.();
          rerender();
        },
      },
    });
  }
}

function sectionWeek(hub, rerender) {
  const prog = P.ensureProgression(save);
  const view = P.weeklyView(prog, runtime.today());
  hub.append(el('h3', '', `THIS WEEK · ${view.daysLeft} DAY${view.daysLeft === 1 ? '' : 'S'} LEFT`));
  for (const item of view.items) {
    const shown = item.unit === 'km' ? `${item.progress.toFixed(1)} / ${item.target} km` : `${Math.floor(item.progress).toLocaleString()} / ${item.target.toLocaleString()}`;
    row(hub, `${item.claimed ? '✅' : '▶'} ${item.title}`, `${shown} · ${P.describeReward(item.reward)}`, {
      done: item.claimed,
      bar: item.progress / item.target,
      button: item.claimed ? null : {
        text: item.done ? 'CLAIM' : 'IN PROGRESS',
        disabled: !item.done,
        action: () => { runtime.claimWeekly(item.id); rerender(); },
      },
    });
  }
  row(hub, `${view.bonus.claimed ? '✅' : '⭐'} All three done`, P.describeReward(view.bonus.reward), {
    done: view.bonus.claimed,
    button: view.bonus.claimed ? null : {
      text: view.bonus.ready ? 'CLAIM' : 'LOCKED',
      disabled: !view.bonus.ready,
      action: () => { runtime.claimWeeklyBonus(); rerender(); },
    },
  });
  hub.append(el('p', 'kph-note', 'New challenges every Monday. Claim each one to count it, then the bonus opens.'));
}

function sectionLevel(hub) {
  const career = save.careerProgression || {};
  const lv = P.levelFromXp(career.totalXP);
  hub.append(el('h3', '', 'DRIVER LEVEL'));
  row(hub, `Level ${lv.level} · ${P.titleForLevel(lv.level)}`, `${lv.xpIntoLevel.toLocaleString()} / ${lv.xpToNext.toLocaleString()} XP to level ${lv.level + 1}. XP comes from distance, drop-offs and good ratings.`, { bar: lv.xpIntoLevel / lv.xpToNext });
  const paintName = (id) => PAINTS.find((p) => p.id === id)?.name || id;
  for (let level = lv.level + 1; level <= lv.level + 4; level += 1) {
    const r = P.rewardForLevel(level);
    row(hub, `🔓 Level ${level}`, P.describeReward({ ...r, paintName: r.paint ? paintName(r.paint) : '' }));
  }
  const cls = P.classById(P.ensureProgression(save).classId);
  hub.append(el('p', 'kph-note', `Keke class: ${cls.name}. Change it in the Garage.`));
}

function sectionAchievements(hub) {
  const stats = P.statsFromSave(save);
  const view = P.achievementView(save, stats);
  const done = view.filter((a) => a.done).length;
  hub.append(el('h3', '', `ACHIEVEMENTS · ${done} OF ${view.length}`));
  const nearest = view.filter((a) => !a.done).sort((a, b) => (b.current / b.target) - (a.current / a.target)).slice(0, 4);
  for (const a of nearest) {
    const val = a.stat === 'km' ? a.current.toFixed(1) : Math.floor(a.current).toLocaleString();
    row(hub, `▶ ${a.name}`, `${a.desc} ${val} / ${a.target.toLocaleString()} · ${P.naira(a.reward.money)} + ${a.reward.xp} XP`, { bar: a.current / a.target });
  }
  const all = el('details');
  all.append(el('summary', '', 'SEE ALL ACHIEVEMENTS'));
  for (const a of view) {
    const line = el('div', `kph-ach${a.done ? ' done' : ''}`);
    line.append(el('span', '', `${a.done ? '✅' : '▫️'} ${a.name}`), el('span', '', a.done ? 'Earned' : a.desc));
    all.append(line);
  }
  hub.append(all);
}

export function renderHub(hub) {
  const open = hub.querySelector('details')?.open;
  const scroller = hub.parentElement;
  const keep = scroller ? scroller.scrollTop : 0;
  hub.replaceChildren();
  const stats = P.statsFromSave(save);
  const again = () => setTimeout(() => renderHub(hub), 60);
  sectionStarter(hub, stats);
  sectionToday(hub, again);
  sectionWeek(hub, again);
  sectionLevel(hub);
  sectionAchievements(hub);
  if (open) { const d = hub.querySelector('details'); if (d) d.open = true; }
  if (scroller) scroller.scrollTop = keep;
}

export function mountHub(card) {
  ensureStyle();
  let hub = card.querySelector('#kano-progress-hub');
  if (!hub) {
    hub = el('div');
    hub.id = 'kano-progress-hub';
    hub.setAttribute('role', 'region');
    hub.setAttribute('aria-label', 'Goals and rewards');
    hub.dataset.kp = 'missions';
    const missions = card.querySelector('#kano-missions-panel');
    if (missions) card.insertBefore(hub, missions); else card.append(hub);
    window.addEventListener('kano:progress-changed', () => {
      if (document.getElementById('start-screen')?.dataset.kpage === 'missions') renderHub(hub);
    });
  }
  window.kanoProgression?.checkAll?.();
  renderHub(hub);
}

// ---------------------------------------------------------------------------------------------------------------
// Garage: keke class
// ---------------------------------------------------------------------------------------------------------------

export function renderClassPanel(garageUi) {
  const store = document.getElementById('garage-store') || document.getElementById('garage-paints');
  if (!store) return;
  let host = document.getElementById('garage-class');
  if (!host) {
    const heading = el('h3', '', 'KEKE CLASS');
    heading.id = 'garage-class-title';
    const note = el('p', 'garage-wallet-line', 'Same napep, a different set-up under it. Classes open as your driver level grows, and the one you pick applies on your next run.');
    note.id = 'garage-class-note';
    host = el('div', 'garage-list');
    host.id = 'garage-class';
    store.after(heading, note, host);
  }
  host.replaceChildren();
  const prog = P.ensureProgression(save);
  const level = P.levelFromXp(save.careerProgression?.totalXP).level;
  for (const cls of P.KEKE_CLASSES) {
    const owned = prog.classes.includes(cls.id);
    const selected = prog.classId === cls.id;
    const card = el('article', 'garage-item');
    const copy = el('div', 'garage-copy');
    copy.append(el('strong', '', cls.name), el('small', '', owned ? cls.blurb : `${cls.blurb} Opens at driver level ${cls.level}.`));
    const button = el('button', selected ? 'selected-button' : 'garage-action', selected ? 'SELECTED' : owned ? 'SELECT' : `🔓 LEVEL ${cls.level}`);
    button.type = 'button';
    button.disabled = selected || !owned;
    if (!selected && !owned && level >= cls.level) button.textContent = 'OPENING…';
    button.addEventListener('click', () => { if (runtime.setClass(cls.id)) renderClassPanel(garageUi); });
    card.append(copy, button);
    host.append(card);
  }
}
