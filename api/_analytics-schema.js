// What the anonymous-statistics endpoint (api/event.js) will accept.
//
// Every event is a name plus a few properties, and every property is either a short list of
// allowed words or a small whole number. Nothing free-form can get through: no text typed by
// a player, no ID, no URL, no error message. That keeps the stored data small, and it means the
// data cannot identify anybody.
//
// (Underscore file name: Vercel does not publish it as its own endpoint.)
// js/KanoAnalyticsCore.mjs makes the events in the browser. tests/analytics.test.mjs feeds
// everything it can produce through validateEvent(), so the two cannot drift apart.

export const MAX_BATCH = 20;
export const MAX_AGE_DAYS = 90;

const MODES = ['career', 'timeAttack', 'fuel', 'matchDrop', 'potholes', 'freeRoam'];
const DEVICE = ['phone', 'desktop'];
const GFX = ['low', 'medium', 'high', 'ultra', 'unknown'];
const NET = ['slow-2g', '2g', '3g', '4g', 'unknown'];
const COUNT = ['0', '1', '2-5', '6+'];

export const EVENT_SCHEMA = {
  // Once per browser per day. `age` is how many days since this browser first opened the game.
  session_start: {
    age: { int: [0, MAX_AGE_DAYS] },
    device: DEVICE,
    gfx: GFX,
    a11y: ['none', 'some'],
    net: NET,
    streak: ['0', '1', '2-3', '4-6', '7-13', '14+'],
  },
  // How long the player's own keke took to arrive.
  first_playable: { t: ['<5s', '5-15s', '15-30s', '30-60s', '60-120s', '120s+'], device: DEVICE, net: NET },
  run_start: { mode: MODES },
  run_end: {
    mode: MODES,
    drops: ['0', '1-2', '3-5', '6-10', '11+'],
    secs: ['<30', '30-60', '60-120', '120-300', '300-600', '600+'],
  },
  // Average frames per second over a few seconds of real driving.
  perf: { fps: ['<15', '15-29', '30-44', '45-59', '60+'], device: DEVICE, gfx: GFX },
  vitals: {
    lcp: ['<2.5s', '2.5-4s', '4-8s', '8-15s', '15s+'],
    cls: ['<0.1', '0.1-0.25', '0.25+'],
    device: DEVICE,
  },
  // How many errors the page logged. A count only: never the message.
  errors: { js: COUNT, res: COUNT },
};

/** The stored field for one valid event, or null. Example: "run_end|mode=career|drops=3-5|secs=120-300". */
export function validateEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const schema = Object.prototype.hasOwnProperty.call(EVENT_SCHEMA, raw.e) ? EVENT_SCHEMA[raw.e] : null;
  if (!schema) return null;
  const props = raw.p && typeof raw.p === 'object' ? raw.p : null;
  if (!props) return null;
  const parts = [raw.e];
  for (const [name, rule] of Object.entries(schema)) {
    const value = props[name];
    if (Array.isArray(rule)) {
      if (typeof value !== 'string' || !rule.includes(value)) return null;
      parts.push(`${name}=${value}`);
    } else {
      const [lo, hi] = rule.int;
      if (!Number.isInteger(value) || value < lo || value > hi) return null;
      parts.push(`${name}=${value}`);
    }
  }
  return parts.join('|');
}

/** Every event in a request body, or null when the body is not a well-formed batch. Bad events are dropped, not guessed at. */
export function validateBatch(body) {
  if (!body || typeof body !== 'object' || body.v !== 1 || !Array.isArray(body.ev)) return null;
  if (body.ev.length === 0 || body.ev.length > MAX_BATCH) return null;
  return body.ev.map(validateEvent).filter(Boolean);
}
