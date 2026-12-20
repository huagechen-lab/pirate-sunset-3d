// In-run upgrade pool (choices are presented as pure icons in the HUD).
export const UPGRADES = [
  { id: 'reload', max: 3, weight: 1.0 },
  { id: 'armor', max: 3, weight: 1.0 },
  { id: 'scatter', max: 2, weight: 0.9 },
  { id: 'incendiary', max: 2, weight: 0.85 },
  { id: 'steering', max: 2, weight: 0.85 },
  { id: 'ram', max: 2, weight: 0.8 },
  { id: 'loot', max: 2, weight: 0.9 },
  { id: 'hull', max: 3, weight: 0.95 },
  { id: 'regen', max: 2, weight: 0.8 },
];

export const MEDALS = [
  { id: 'treasure' }, { id: 'swift' }, { id: 'flawless' }, { id: 'hunter' },
  { id: 'wave' }, { id: 'timed' }, { id: 'anchor' }, { id: 'boss' }, { id: 'daily' },
];

export const MODE_INFO = [
  { id: 'adventure', icon: 'chest' },
  { id: 'endless', icon: 'wave' },
  { id: 'timed', icon: 'hourglass' },
  { id: 'daily', icon: 'calendar' },
  { id: 'escort', icon: 'anchor' },
];
