// Central tuning file for Orbit Rush.
// Change numbers here to adjust the feel of the game without touching game logic.

export const GAME_WIDTH = 1280;
export const GAME_HEIGHT = 720;

// The arena is one large circle. width and height are the square camera bounds
// that hold it; the playable area is the circle of radius `radius`.
export const WORLD = {
  width: 12000,
  height: 12000,
  radius: 6000,
  centerX: 6000,
  centerY: 6000,
} as const;

export const FONTS = {
  display: '"Arial Black", "DejaVu Sans", "Trebuchet MS", sans-serif',
  ui: '"Trebuchet MS", "DejaVu Sans", "Segoe UI", sans-serif',
  mono: '"Consolas", "DejaVu Sans Mono", "Courier New", monospace',
} as const;

// Numeric colors are used by Phaser graphics. cssColor() converts them for canvas and text.
export const PALETTE = {
  bgDeep: 0x050b14,
  bgPanel: 0x071422,
  bgPanelLight: 0x0d2134,
  line: 0x1f425c,
  grid: 0x4d9bb8,
  cyan: 0x35e8e0,
  cyanBright: 0xb8fbff,
  amber: 0xffc857,
  red: 0xff6b5e,
  orange: 0xff8a3d,
  green: 0x6ef7a5,
  xp: 0xa8ff4f,
  shield: 0x8ea9ff,
  shieldBright: 0xdbe6ff,
  storm: 0xb45cff,
  stormBright: 0xff8af0,
  stormDeep: 0x260b40,
  white: 0xf2fbff,
  muted: 0x8cadc2,
  dim: 0x56788f,
} as const;

export function cssColor(color: number, alpha = 1): string {
  const red = (color >> 16) & 0xff;
  const green = (color >> 8) & 0xff;
  const blue = color & 0xff;
  return alpha >= 1 ? `rgb(${red}, ${green}, ${blue})` : `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

/** Compact XP-per-second number, for example "0.5" or "1.25". */
export function formatXpRate(value: number): string {
  return String(Math.round(value * 100) / 100);
}

// Keys for every procedurally drawn texture. See textures.ts.
export const TEXTURES = {
  grid: 'grid-bg',
  vignette: 'vignette',
  spark: 'spark',
  ring: 'ring',
  reticle: 'reticle',
  shipPlayer: 'ship-player',
  shipEnemy: 'ship-enemy',
  rotor: 'rotor',
  tailRotor: 'rotor-tail',
  thruster: 'thruster',
  bulletPlayer: 'bullet-player',
  bulletEnemy: 'bullet-enemy',
  pickupHealth: 'pickup-health',
  pickupXp: 'pickup-xp',
  factory: 'factory',
  factoryGear: 'factory-gear',
  supportTank: 'support-tank',
  supportPlane: 'support-plane',
} as const;

export interface CopterPalette {
  primary: number;
  light: number;
  dark: number;
  accent: number;
  glassMid: number;
  glassDark: number;
  glow: number;
}

export const COPTER_COLORS: Record<'player' | 'enemy', CopterPalette> = {
  player: {
    primary: 0x1eb7c9,
    light: 0xc9fbff,
    dark: 0x0a4f68,
    accent: 0xffd166,
    glassMid: 0x37b4d8,
    glassDark: 0x061d33,
    glow: 0x3df2ff,
  },
  enemy: {
    primary: 0xe45a3c,
    light: 0xffc39d,
    dark: 0x6e2418,
    accent: 0xffe08a,
    glassMid: 0x4b9fc0,
    glassDark: 0x0a1c30,
    glow: 0xff7b45,
  },
};

// Sizes baked into the procedural spaceship textures.
export const COPTER_ART = {
  bodyWidth: 112,
  bodyHeight: 84,
  tailRotorX: -40,
  noseOffset: 44,
  worldMargin: 64,
} as const;

// Fixed player handling. The six upgradable stats live in STAT_CONFIG below.
export const PLAYER_CONFIG = {
  radius: 20,
  acceleration: 1500,
  drag: 1000,
  turnRate: 8.0,
  hitFlashMs: 80,
  startGraceMs: 160,
  rotorSpeed: 24,
  tailRotorSpeed: 34,
  bulletRadius: 5,
  bulletLifeMs: 1000,
} as const;

// Guided start sandbox: a small ring around the helipad where the player
// learns one rule at a time, then fights one practice bot.
export const TUTORIAL_CONFIG = {
  sandboxRadius: 330,
  moveDistance: 90,
  targetHealth: 24,
  targetRadius: 34,
  targetOffset: { x: 150, y: -80 },
  targetCredits: 100,
  orbCount: 5,
  orbRadiusMin: 180,
  orbRadiusMax: 280,
  botRingRadius: 170,
} as const;

export const ENEMY_CONFIG = {
  count: 5,
  maxHealth: 60,
  radius: 20,
  maxSpeed: 150,
  wanderSpeedFactor: 0.6,
  acceleration: 650,
  drag: 450,
  turnRate: 3.0,
  hitFlashMs: 70,
  rotorSpeed: 20,
  tailRotorSpeed: 30,
  detectRange: 620,
  loseRange: 840,
  fireRange: 500,
  preferredRange: 310,
  orbitBuffer: 70,
  fireCooldownMinMs: 1000,
  fireCooldownMaxMs: 1700,
  firstShotDelayMinMs: 500,
  firstShotDelayMaxMs: 1000,
  aimJitter: 0.075,
  bulletSpeed: 460,
  bulletDamage: 8,
  bulletRadius: 5,
  bulletLifeMs: 2000,
  respawnMs: 2600,
  // Each enemy shows its EXP bounty above its head and drops that much EXP.
  // The bounty grows with the player level so later kills stay rewarding.
  bountyBaseXp: 35,
  bountyPerLevelXp: 5,
  // Enemies spawn in separate zones around the center, close enough to find
  // fights quickly. When the storm shrinks, these zones move inside it.
  spawnZones: 6,
  spawnZoneRing: 0.24,
  spawnZoneRadius: 340,
  spawnZoneExclusionRadius: 900,
  spawnZonePlayerClearance: 700,
  spawnMinDistanceFromPlayer: 700,
  spawnMaxDistanceFromPlayer: 1500,
  spawnMinDistanceFromEnemy: 600,
  spawnMargin: 120,
  worldMargin: 70,
  wanderRadialMin: 320,
  wanderRadialMax: 700,
  wanderArriveRadius: 70,
  healthBarWidth: 40,
  healthBarHeight: 5,
  healthBarOffsetY: 52,
} as const;

export const PICKUP_CONFIG = {
  healAmount: 30,
  radius: 28,
  respawnMs: 18000,
  positions: [
    { x: 2300, y: 4000 },
    { x: 9700, y: 4000 },
    { x: 2300, y: 8000 },
    { x: 9700, y: 8000 },
    { x: 6000, y: 1600 },
    { x: 6000, y: 10400 },
    { x: 1600, y: 6000 },
    { x: 10400, y: 6000 },
  ],
} as const;

// EXP orbs and leveling. Every run starts at level 1 with 0 XP.
// Each level costs more XP and gives the player one upgrade to spend on a stat.
// The XP bar cost curve is quadratic: the step starts at xpStepPerLevel and
// grows by xpStepGrowthPerLevel for every later level, so each upgrade costs
// more than the last step by a wider margin (60, 100, 190, 330, 520, ...).
export const EXP_CONFIG = {
  orbRadius: 12,
  orbValue: 10,
  largeOrbChance: 0.18,
  largeOrbValue: 25,
  largeOrbScale: 1.35,
  maxWorldOrbs: 40,
  spawnIntervalMs: 420,
  spawnMargin: 110,
  spawnMinDistanceFromPlayer: 170,
  spawnMaxDistanceFromPlayer: 1300,
  minDistanceBetweenOrbs: 70,
  orbMargin: 40,
  magnetRadius: 110,
  magnetSpeed: 520,
  dropScatterMinSpeed: 160,
  dropScatterMaxSpeed: 420,
  dropDrag: 5.5,
  // Gentle curve: level 8 needs about 1,190 XP, level 16 about 5,790 XP,
  // and level 24 about 15,320 XP.
  baseXpToLevel: 50,
  xpStepPerLevel: 35,
  xpStepGrowthPerLevel: 3,
} as const;

// Shield recharges on its own once the copter has gone this long without a hit.
export const SHIELD_CONFIG = {
  regenDelayMs: 4000,
  regenPerSec: 12,
} as const;

// The storm starts at the map edge, waits, then shrinks to a small ring around
// the helipad. Outside the safe ring the storm hurts the player every tick.
// Damage per second starts at baseDps and is multiplied by growthPerSec for
// each second spent in the storm, so it grows exponentially.
export const STORM_CONFIG = {
  minRadius: 300,
  graceMs: 25000,
  closeDurationMs: 150000,
  baseDps: 2,
  growthPerSec: 1.5,
  damageTickMs: 400,
} as const;

// Player-built factories. Each one has hull, makes EXP orbs over time, and
// can be upgraded when the player is close. A factory never outranks the
// player: its level cannot pass the player's level.
//
// Factories are a small, steady bonus, not a replacement for active play.
// One orb leaves per production cycle: level 1 gives 2 XP, then +1 XP per
// level (2, 3, 4, 5, 6 XP per 4 seconds = 0.5 to 1.5 XP/s per factory).
export const FACTORY_CONFIG = {
  maxCount: 3,
  radius: 36,
  maxHealth: 80,
  maxLevel: 5,
  orbValueBase: 2,
  orbValuePerLevel: 1,
  productionIntervalMs: 4000,
  orbSpeed: 460,
  hitFlashMs: 80,
  minDistanceBetweenFactories: 170,
  upgradeRadius: 150,
  // Keeps the factory and its top prompt clear of the top world edge.
  worldMargin: 120,
  healthBarWidth: 64,
  healthBarHeight: 7,
  healthBarOffsetY: -70,
  labelOffsetY: -88,
  promptOffsetY: -108,
} as const;

// Screen-space card shown in the HUD when a support unit is selected to upgrade.
export const UNIT_UPGRADE_PANEL = { x: 350, y: 510, width: 580, height: 148 } as const;

export type SupportKind = 'tank' | 'plane';

// Support units bought with credits from kills. Q buys a tank, R buys a plane.
// Units are cheap to make, but their upgrades cost a lot of UNIT EXP.
// Tanks drive near the player and shell nearby enemies. Planes circle the
// player and strafe enemies from the air. Both follow the player until they
// find a target in engageRange, and enemy bullets can destroy them.
export const SUPPORT_CONFIG = {
  creditsPerKill: 100,
  maxLevel: 5,
  tank: {
    cost: 100,
    maxCount: 3,
    upgradeCosts: [150, 350, 550, 800],
    upgradeDamagePerLevel: 0.25,
    upgradeFireRatePerLevel: 0.1,
    upgradeHealthPerLevel: 0.25,
    radius: 24,
    maxHealth: 90,
    maxSpeed: 110,
    acceleration: 560,
    drag: 600,
    turnRate: 4.2,
    fireIntervalMs: 750,
    // A new tank is a helper, not a main gun: 8 damage means 8 hits to break
    // a full 60-hull copter. Later levels bring its damage back up.
    damage: 8,
    bulletRadius: 5,
    bulletSpeed: 520,
    bulletLifeMs: 1400,
    range: 560,
    engageRange: 760,
    preferredRange: 320,
    followRadius: 150,
    worldMargin: 80,
    hitFlashMs: 80,
  },
  plane: {
    cost: 200,
    maxCount: 2,
    upgradeCosts: [200, 450, 700, 900],
    upgradeDamagePerLevel: 0.25,
    upgradeFireRatePerLevel: 0.1,
    upgradeHealthPerLevel: 0.25,
    radius: 22,
    maxHealth: 70,
    maxSpeed: 290,
    acceleration: 950,
    drag: 420,
    turnRate: 4.8,
    fireIntervalMs: 450,
    damage: 8,
    bulletRadius: 4,
    bulletSpeed: 700,
    bulletLifeMs: 1300,
    range: 640,
    engageRange: 980,
    preferredRange: 250,
    followRadius: 260,
    worldMargin: 72,
    hitFlashMs: 80,
  },
} as const;

export function supportUpgradeCostAt(kind: SupportKind, level: number): number | null {
  if (level >= SUPPORT_CONFIG.maxLevel) return null;
  const costs = SUPPORT_CONFIG[kind].upgradeCosts;
  const index = Math.max(0, level - 1);
  return index < costs.length ? costs[index] : null;
}

export function supportDamageAt(kind: SupportKind, level: number): number {
  const spec = SUPPORT_CONFIG[kind];
  const steps = Math.max(0, level - 1);
  return Math.round(spec.damage * (1 + spec.upgradeDamagePerLevel * steps));
}

export function supportFireIntervalAt(kind: SupportKind, level: number): number {
  const spec = SUPPORT_CONFIG[kind];
  const steps = Math.max(0, level - 1);
  return Math.round(spec.fireIntervalMs * Math.pow(1 - spec.upgradeFireRatePerLevel, steps));
}

export function supportMaxHealthAt(kind: SupportKind, level: number): number {
  const spec = SUPPORT_CONFIG[kind];
  const steps = Math.max(0, level - 1);
  return Math.round(spec.maxHealth * (1 + spec.upgradeHealthPerLevel * steps));
}

// The six stats the player can upgrade. Every run starts at these low base
// values, and each level-up adds +1 to the stat the player chooses.
// Order here is the card order on the level-up screen (keys 1 to 6).
export const STAT_ORDER = ['damage', 'reload', 'speed', 'health', 'shield', 'bulletSpeed'] as const;
export type PlayerStat = (typeof STAT_ORDER)[number];

export interface StatDefinition {
  name: string;
  description: string;
  base: number;
  perLevel: number;
  /** Number of upgrades the stat accepts. */
  levels: number;
}

// Each stat has 8 small steps. The steps are sized so that one pick gives a
// similar boost to any other pick, and no stat grows far past the others.
export const STAT_CONFIG: Record<PlayerStat, StatDefinition> = {
  damage: { name: 'DAMAGE', description: 'Damage per bullet', base: 12, perLevel: 1, levels: 8 },
  reload: { name: 'RELOAD', description: 'Time between shots', base: 330, perLevel: -15, levels: 8 },
  speed: { name: 'ENGINE', description: 'Copter movement speed', base: 190, perLevel: 12, levels: 8 },
  health: { name: 'HULL', description: 'Maximum hull', base: 70, perLevel: 8, levels: 8 },
  shield: { name: 'SHIELD', description: 'Absorbs hits, then recharges', base: 0, perLevel: 8, levels: 8 },
  bulletSpeed: { name: 'VELOCITY', description: 'Bullet speed', base: 720, perLevel: 35, levels: 8 },
};

export const SCORE_CONFIG = {
  enemyKill: 100,
} as const;

export const TIMING = {
  menuFadeInMs: 260,
  menuFadeOutMs: 200,
  runFadeInMs: 220,
  deathPromptDelayMs: 650,
} as const;
