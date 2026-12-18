/**
 * Kolkata-flavored roast lines shown during the Epilogue Defector reveal.
 */
export const DEFECTOR_ROASTS: readonly string[] = [
  'Pointed left with full confidence, then watched the tram hit.',
  'Shouting "SLIDE!" on a hurdle like a Park Street traffic cop.',
  'Swore their feed was glitched. Their feed was crystal clear.',
  'Voted Hold during an oncoming barrier. Bold minimalism.',
  'Trusted by the whole row, betrayed them before Sealdah.',
  'Even a dead battery gave better callouts than this one.',
  'Acted shocked every time a heart vanished. Oscar incoming.',
  'Said "trust me bro" three beats in a row and cost a heart.',
];

export function pickDefectorRoast(index: number): string {
  return DEFECTOR_ROASTS[index % DEFECTOR_ROASTS.length]!;
}
