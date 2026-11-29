// Option colours come from CSS variables so slide themes can swap the whole palette.
// Every option also carries a letter, so colour is never the only cue.
export const optionColor = (i: number) => `var(--cp-opt-${(i % 8) + 1})`;
/** A translucent tint of an option colour, for fills behind text. */
export const optionTint = (i: number, pct = 14) => `color-mix(in srgb, ${optionColor(i)} ${pct}%, transparent)`;
export const letter = (i: number) => String.fromCharCode(65 + i);
