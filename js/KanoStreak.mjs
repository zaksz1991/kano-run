/**
 * Daily-login streak rules (Phase 7). Pure: dates are 'YYYY-MM-DD' strings in Lagos time, as `storage.js` already keeps them.
 *
 * - The base reward is unchanged: N500 + N100 per streak day, counted up to day 7.
 * - Milestones (3, 7, 14, 21, 30, 60, 100 days) add naira, a streak saver and, at 14 / 30 / 60, a paint from the keke store.
 * - A streak saver keeps a streak alive across ONE missed day. At most two can be held.
 * - Coming back after 3+ days away pays a welcome-back gift, so a lapse never feels like a punishment.
 *
 * `storage.js` imports this file at start-up, so it stays small. Everything bigger is in `KanoProgression.mjs`.
 */

export const MAX_SAVERS = 2;

export const dayNumber = (dateText) => {
  const ms = Date.parse(`${String(dateText || '').slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.floor(ms / 86400000) : NaN;
};

/** Whole days from `from` to `to` (1 = the next day). NaN if either date is unreadable. */
export const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);

export const dailyReward = (streak) => 500 + Math.min(Math.max(1, Math.floor(Number(streak) || 1)), 7) * 100;

export const STREAK_MILESTONES = Object.freeze([
  { days: 3, money: 600, saver: 0, paint: null, label: '3 days in a row' },
  { days: 7, money: 2000, saver: 1, paint: null, label: 'A full week' },
  { days: 14, money: 4000, saver: 1, paint: 'festival-orange', label: 'Two weeks' },
  { days: 21, money: 6000, saver: 1, paint: null, label: 'Three weeks' },
  { days: 30, money: 12000, saver: 2, paint: 'golden-keke', label: 'A month of Kano mornings' },
  { days: 60, money: 25000, saver: 2, paint: 'durbar-crimson', label: 'Two months' },
  { days: 100, money: 50000, saver: 2, paint: 'sallah-teal', label: '100 days' },
]);

export const milestoneFor = (streak) => STREAK_MILESTONES.find((m) => m.days === Math.floor(Number(streak) || 0)) || null;
export const nextMilestone = (streak) => STREAK_MILESTONES.find((m) => m.days > Math.floor(Number(streak) || 0)) || null;

/** Welcome-back gift for a player who was away for `gap` days (gap 1 = played yesterday). */
export function welcomeBack(gap) {
  if (!Number.isFinite(gap) || gap < 3) return null;
  if (gap >= 7) return { money: 2500, saver: 1, label: 'Welcome back! The park missed you.' };
  return { money: 1000, saver: 0, label: 'Welcome back, driver.' };
}

/**
 * What a claim today does to the streak.
 * `prev` = { date, streak } (the last claim), `savers` = streak savers held now.
 * Returns { streak, usedSaver, broke, gap }.
 */
export function streakStep(prev, today, savers = 0) {
  const last = prev && typeof prev === 'object' ? prev : {};
  const before = Math.max(0, Math.floor(Number(last.streak) || 0));
  if (!last.date) return { streak: 1, usedSaver: false, broke: false, gap: NaN };
  const gap = daysBetween(last.date, today);
  if (!Number.isFinite(gap) || gap <= 0) return { streak: Math.max(1, before), usedSaver: false, broke: false, gap };
  if (gap === 1) return { streak: before + 1, usedSaver: false, broke: false, gap };
  if (gap === 2 && savers > 0 && before > 0) return { streak: before + 1, usedSaver: true, broke: false, gap };
  return { streak: 1, usedSaver: false, broke: before >= 3, gap };
}

// ---------------------------------------------------------------------------------------------------------------
// Keke classes: the unlockable "vehicles". Same napep body, a different set-up under it. (Here, not in KanoProgression.mjs,
// because the game applies the chosen class when a run starts.)
// ---------------------------------------------------------------------------------------------------------------

export const KEKE_CLASSES = Object.freeze([
  { id: 'standard', name: 'Standard Napep', level: 1, fareMult: 1, damageTakenMod: 1, blurb: 'Your keke as it left the park. Nothing fancy, nothing missing.' },
  { id: 'comfort', name: 'Comfort Napep', level: 6, fareMult: 1.04, damageTakenMod: 1, blurb: 'Padded seats and a clean cabin. Passengers pay 4% more.' },
  { id: 'reinforced', name: 'Reinforced Napep', level: 14, fareMult: 1, damageTakenMod: 0.85, blurb: 'Heavy bumper and strong tyres. Takes 15% less damage.' },
  { id: 'park-special', name: 'Park Special', level: 24, fareMult: 1.03, damageTakenMod: 0.92, blurb: 'The best-kept keke in the park: 3% more fare and 8% less damage.' },
]);
export const classById = (id) => KEKE_CLASSES.find((c) => c.id === id) || KEKE_CLASSES[0];

/** A copy of the chosen driver with the keke class folded in. Identity (`id`, `name`) is unchanged. */
export function applyClass(driver, classId) {
  const cls = classById(classId);
  if (!driver || cls.id === 'standard') return driver;
  const r4 = (n) => Math.round(n * 10000) / 10000;
  return { ...driver, fareMult: r4((driver.fareMult || 1) * cls.fareMult), damageTakenMod: r4((driver.damageTakenMod || 1) * cls.damageTakenMod), kekeClass: cls.id };
}

/** The saved block every Phase 7 feature shares (`save.progression`). Safe to call on any value. */
export function ensureProgression(save) {
  const raw = save && typeof save.progression === 'object' && save.progression && !Array.isArray(save.progression) ? save.progression : {};
  const whole = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const weekly = raw.weekly && typeof raw.weekly === 'object' ? raw.weekly : {};
  const block = {
    version: 1,
    savers: Math.min(MAX_SAVERS, whole(raw.savers)),
    bestLoginStreak: whole(raw.bestLoginStreak),
    levelSeen: Math.max(1, whole(raw.levelSeen) || 1),
    classId: typeof raw.classId === 'string' ? raw.classId.slice(0, 40) : 'standard',
    classes: Array.isArray(raw.classes) ? [...new Set(raw.classes.filter((c) => typeof c === 'string'))].slice(0, 20) : ['standard'],
    weekly: {
      week: whole(weekly.week),
      ids: Array.isArray(weekly.ids) ? weekly.ids.filter((x) => typeof x === 'string').slice(0, 5) : [],
      progress: weekly.progress && typeof weekly.progress === 'object' && !Array.isArray(weekly.progress)
        ? Object.fromEntries(Object.entries(weekly.progress).filter(([, v]) => Number.isFinite(v) && v >= 0).map(([k, v]) => [k.slice(0, 40), v]))
        : {},
      claimed: Array.isArray(weekly.claimed) ? weekly.claimed.filter((x) => typeof x === 'string').slice(0, 5) : [],
      bonusClaimed: Boolean(weekly.bonusClaimed),
      days: Array.isArray(weekly.days) ? weekly.days.filter((x) => typeof x === 'string').slice(0, 8) : [],
    },
    weeklyDone: whole(raw.weeklyDone),
    starterClaimed: Boolean(raw.starterClaimed),
    lastSeenDate: typeof raw.lastSeenDate === 'string' ? raw.lastSeenDate.slice(0, 10) : '',
    achievementXp: whole(raw.achievementXp),
  };
  if (!block.classes.includes('standard')) block.classes.unshift('standard');
  if (!block.classes.includes(block.classId)) block.classId = 'standard';
  if (save && typeof save === 'object') {
    // Keep the same object when there already is one, so a caller holding it sees later changes.
    if (raw === save.progression) { for (const k of Object.keys(raw)) if (!(k in block)) delete raw[k]; Object.assign(raw, block); return raw; }
    save.progression = block;
  }
  return block;
}
