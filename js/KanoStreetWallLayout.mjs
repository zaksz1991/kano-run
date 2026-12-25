/**
 * Where the extra buildings of the street wall stand. Pure data, no three.js, so it can be tested in Node.
 *
 * The renderer already runs a ring of low blocks beside the road (Renderer3D.buildingSlots: 5 per side on phones,
 * 12 per side on desktop, three rows at x = 9 / 11.8 / 14.6). That ring is low (2-6 m), and on phones it leaves wide gaps,
 * so the street read as an open corridor. This wall adds TALLER buildings from your own models around that ring:
 *   - MID: on phones, one tall building in the middle of each gap between two low blocks (same side, half a slot further on);
 *          on desktop, where the ring is dense, a row just behind it.
 *   - REAR: taller blocks well back (skyline), on stronger devices only.
 * Each companion keeps the ring's own recycling distance, so it never drifts against the blocks it was placed between.
 */

export const NEAR_Z = 12; // the renderer recycles a building once it is this far behind the origin

/** Per-device settings. Faces are the nearest wall's distance from the road centre, in metres. */
export function wallPlan({ mobile = true, tier = 'low' } = {}) {
  if (!mobile) {
    return {
      mid: { every: 2, inGap: false, face: 19.8, faceJitter: 2.2, scale: [2.5, 3.1], tall: [1.0, 1.5] },
      rear: { every: 4, offset: 1, face: 31, faceJitter: 8, scale: [3.6, 4.4], tall: [1.0, 1.4] },
    };
  }
  const mid = { every: 1, inGap: true, face: 10.4, faceJitter: 1.8, scale: [1.7, 2.05], tall: [0.9, 1.6] };
  if (tier === 'low') return { mid, rear: null };
  return { mid, rear: { every: 2, offset: 0, face: 25, faceJitter: 7, scale: [3.0, 3.7], tall: [1.0, 1.4] } };
}

/** Small deterministic random generator (same street every run, and testable). */
export function seeded(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (rand, [lo, hi]) => lo + rand() * (hi - lo);

/**
 * Companions for the renderer's slots. slots: [{ index, side, z }] (side -1 left / +1 right, z = the slot's z now).
 * Returns [{ row, side, z, face, scale, tall, industrial, slotIndex }].
 */
export function companions({ slots, plan }) {
  const rand = seeded(20261224);
  const out = [];
  for (const slot of slots) {
    const pair = Math.floor(slot.index / 2); // the ring alternates sides, so index/2 counts slots along one side
    for (const row of ['mid', 'rear']) {
      const cfg = plan[row];
      if (!cfg) continue;
      if (((pair - (cfg.offset || 0)) % cfg.every + cfg.every) % cfg.every !== 0) continue;
      out.push({
        row,
        side: slot.side,
        slotIndex: slot.index,
        z: slot.z - (cfg.inGap ? 14 : (rand() - 0.5) * 10),
        face: cfg.face + rand() * cfg.faceJitter,
        scale: between(rand, cfg.scale),
        tall: between(rand, cfg.tall),
        industrial: rand() < (row === 'rear' ? 0.3 : 0.22),
      });
    }
  }
  return out;
}

/** The renderer's own recycling rule, so a companion stays in step with the slot it belongs to. */
export function advanceZ(z, scroll, loop) {
  let next = z + scroll;
  if (next > NEAR_Z) next -= loop;
  else if (next < -loop) next += loop;
  return next;
}

/** The pavement ends at x = 8.0 and the kerb is at 4.86: a building's nearest wall must stand behind the pavement. */
export const PAVEMENT_OUTER_X = 8.0;
export const BUILDING_MIN_FACE = 8.6;
