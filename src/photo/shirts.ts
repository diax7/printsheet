/** The shirt colours offered as chips wherever a halftone is set, with their names. */
export const SHIRT_COLOURS: ReadonlyArray<readonly [hex: string, name: string]> = [
  ['#141414', 'Black'],
  ['#ffffff', 'White'],
  ['#1f2a44', 'Navy'],
  ['#8c8f94', 'Grey'],
  ['#b3202a', 'Red'],
];

/** The shirt a new halftone starts on: black, where soft edges show worst as white haze. */
export const DEFAULT_SHIRT = '#141414';

/** The look names, as people see them. */
export const LOOK_NAMES = {
  'clean-fades': 'Clean fades',
  'soft-feel': 'Soft feel',
  vintage: 'Vintage',
  'fine-detail': 'Fine detail',
} as const;
