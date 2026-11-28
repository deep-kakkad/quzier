// A small profanity filter for nicknames and typed text.
// Normalises common letter swaps (e.g. "@" -> "a", "1" -> "i") and ignores separators.
const WORDS = [
  'fuck', 'shit', 'bitch', 'cunt', 'dick', 'cock', 'pussy', 'asshole', 'bastard', 'slut',
  'whore', 'wank', 'twat', 'prick', 'nigger', 'nigga', 'faggot', 'fag', 'retard', 'rape',
  'penis', 'vagina', 'porn', 'sex', 'boob', 'tits', 'dildo', 'bollock', 'bugger', 'arse',
  'chutiya', 'madarchod', 'bhenchod', 'behenchod', 'gandu', 'bhosdi',
];
// Words that contain a blocked word but are harmless.
const ALLOW = ['scunthorpe', 'cocktail', 'peacock', 'hancock', 'sussex', 'essex', 'middlesex', 'dickens', 'assess', 'class', 'pass', 'grass', 'bass', 'brass', 'mass', 'glass', 'arsenal', 'shitake', 'therapist', 'grape', 'drape', 'scrape', 'trapez', 'dickson', 'fagan'];

const SWAPS: Record<string, string> = { '@': 'a', '4': 'a', '3': 'e', '1': 'i', '!': 'i', '0': 'o', '$': 's', '5': 's', '7': 't', '+': 't' };

function normalise(text: string): string {
  return text
    .toLowerCase()
    .split('')
    .map((c) => SWAPS[c] ?? c)
    .join('')
    .replace(/[^a-z]/g, '');
}

export function isProfane(text: string): boolean {
  let n = normalise(text);
  for (const ok of ALLOW) n = n.split(ok).join('');
  // Collapse repeated letters ("fuuuck") as a second pass.
  const collapsed = n.replace(/(.)\1+/g, '$1');
  return WORDS.some((w) => n.includes(w) || collapsed.includes(w));
}
