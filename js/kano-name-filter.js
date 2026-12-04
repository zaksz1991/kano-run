// Handle filter: keeps clearly offensive words off the public leaderboard.
// Strong words are matched anywhere in the squashed handle; ambiguous ones (so names like Shittu or Dickson stay allowed) only as whole words.
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };
const STRONG = ['fuck', 'fck', 'bitch', 'cunt', 'pussy', 'nigga', 'nigger', 'whore', 'slut', 'motherfuc', 'faggot', 'asshole', 'bastard', 'rapist', 'ashawo', 'oloshi', 'sharmuta', 'karuwa', 'wanker', 'dickhead'];
const WHOLE = new Set(['shit', 'shits', 'shitty', 'dick', 'cock', 'ass', 'arse', 'anal', 'rape', 'sex', 'porn', 'tits', 'boob', 'boobs', 'penis', 'vagina', 'retard', 'idiot']);
export function isOffensiveHandle(value) {
  const lower = String(value || '').toLowerCase().replace(/[01345 7@$!]/g, (c) => LEET[c] || c === ' ' ? (LEET[c] || ' ') : c);
  const words = lower.split(/[^a-z]+/).filter(Boolean);
  if (words.some((w) => WHOLE.has(w))) return true;
  const squashed = lower.replace(/[^a-z]/g, '').replace(/scunthorpe|nigeria/g, '');
  const collapsed = squashed.replace(/(.)\1+/g, '$1'); // "fuuuck" -> "fuck"
  return STRONG.some((bad) => squashed.includes(bad) || (bad === bad.replace(/(.)\1+/g, '$1') && collapsed.includes(bad)));
}
