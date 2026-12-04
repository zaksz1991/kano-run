// Plausibility limits for a finished run before it may reach the shared board.
// The client cannot be fully trusted, so a run is rejected when its money or its
// distance could not have been reached in the playing time it reports.
// (Underscore file name: Vercel does not publish it as its own endpoint.)

export const MAX_RUN_SECONDS = 86_400;       // one day of play in a single run
export const MAX_KM_PER_SECOND = 0.05;       // 180 km/h, far above any keke
export const DISTANCE_SLACK_KM = 0.25;
export const SCORE_BASE_ALLOWANCE = 40_000;  // one-off mission and event rewards
export const MAX_NAIRA_PER_SECOND = 150;     // far above the best real earning pace
export const LEGACY_NAIRA_PER_KM = 25_000;   // runs sent by older clients without a time
export const MAX_DISTANCE_KM = 2_000;

export function checkRun({ score, distance, seconds } = {}) {
  if (!Number.isFinite(score) || score < 0) return 'invalid_score';
  if (!Number.isFinite(distance) || distance < 0 || distance > MAX_DISTANCE_KM) return 'invalid_distance';
  if (seconds === undefined || seconds === null || seconds === '') {
    // Older app versions did not send playing time: judge by distance alone.
    return score <= SCORE_BASE_ALLOWANCE + distance * LEGACY_NAIRA_PER_KM ? null : 'implausible_run';
  }
  const playSeconds = Number(seconds);
  if (!Number.isFinite(playSeconds) || playSeconds < 0 || playSeconds > MAX_RUN_SECONDS) return 'invalid_time';
  if (distance > playSeconds * MAX_KM_PER_SECOND + DISTANCE_SLACK_KM) return 'implausible_run';
  if (score > SCORE_BASE_ALLOWANCE + playSeconds * MAX_NAIRA_PER_SECOND) return 'implausible_run';
  return null;
}
