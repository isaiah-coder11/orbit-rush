import {
  EXP_CONFIG,
  SHIELD_CONFIG,
  STAT_CONFIG,
  STAT_ORDER,
  STORM_CONFIG,
  SUPPORT_CONFIG,
  type PlayerStat,
  type SupportKind,
} from './config';

/** Event that asks GameScene to upgrade the selected support unit. */
export const UNIT_UPGRADE_EVENT = 'rotor-rush:unit-upgrade-request';
/** Event from the round-over REJOIN button that asks for the next round. */
export const ROUND_REJOIN_EVENT = 'orbit-rush:round-rejoin';

export type GamePhase = 'menu' | 'playing' | 'gameover' | 'roundover';
/** How the last round ended: the ship fell or the ship outlasted the storm. */
export type RoundOutcome = 'destroyed' | 'survived';
export type GameStateListener = (state: Readonly<GameState>) => void;
/** Why a factory can or cannot be built at the copter right now. */
export type FactoryBuildStatus = 'ready' | 'too-close' | 'maxed';
/** Storm stage: waiting to start, shrinking, or resting at its smallest ring. */
export type StormPhase = 'waiting' | 'closing' | 'final';
/** Why a support unit can or cannot be bought right now. */
export type SupportStatus = 'ready' | 'need-credits' | 'maxed';

const BEST_SCORE_STORAGE_KEY = 'rotor-rush.best-score.v1';
const RECORD_STORAGE_KEY = 'orbit-rush.record.v1';

export function formatScore(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(6, '0');
}

/** K/D ratio with two decimals. Zero deaths counts as one for the math. */
export function computeKd(kills: number, deaths: number): string {
  return (Math.max(0, kills) / Math.max(1, deaths)).toFixed(2);
}

/**
 * XP needed to go from `level` to the next level. Later levels cost more.
 * Each level adds xpStepGrowthPerLevel more XP to the step than the level before.
 */
export function xpForLevel(level: number): number {
  const n = level - 1;
  return (
    EXP_CONFIG.baseXpToLevel +
    n * EXP_CONFIG.xpStepPerLevel +
    ((n * (n - 1)) / 2) * EXP_CONFIG.xpStepGrowthPerLevel
  );
}

/** Value of a stat at a given upgrade level (0 = base, not upgraded yet). */
export function statValueAt(stat: PlayerStat, statLevel: number): number {
  const def = STAT_CONFIG[stat];
  return def.base + def.perLevel * statLevel;
}

function createStatLevels(): Record<PlayerStat, number> {
  return { damage: 0, reload: 0, speed: 0, health: 0, shield: 0, bulletSpeed: 0 };
}

/**
 * The single source of truth for one round of Orbit Rush.
 *
 * Scenes read from this object and call its methods to change it. Nothing here
 * depends on Phaser or on pixels, so a later multiplayer version can replace
 * the setters with messages from a server while the scenes stay the same.
 */
export class GameState {
  phase: GamePhase = 'menu';
  alive = false;
  score = 0;
  bestScore = 0;
  /** Current round number. Each new run, including a rejoin, adds one. */
  round = 0;
  /** Kills in the current round. */
  kills = 0;
  /** Deaths in the current round: 0 while alive, 1 after the ship falls. */
  roundDeaths = 0;
  /** How the last round ended, or null while the round is still live. */
  roundOutcome: RoundOutcome | null = null;
  /** Career kills and deaths, saved between rounds and page reloads. */
  careerKills = 0;
  careerDeaths = 0;
  health = 0;
  maxHealth = STAT_CONFIG.health.base;
  shield = 0;
  maxShield = STAT_CONFIG.shield.base;
  level = 1;
  /** XP collected toward the next level. */
  xp = 0;
  xpToNextLevel = xpForLevel(1);
  /** Level-ups the player has not spent on a stat yet. */
  pendingUpgrades = 0;
  /** Upgrade count for each stat. 0 means the low base value. */
  statLevels: Record<PlayerStat, number> = createStatLevels();
  /** Living factories on the map. */
  factoryCount = 0;
  /** Total EXP per second made by every living factory. */
  factoryXpPerSec = 0;
  /** Live build check at the copter, shown in the HUD. */
  factoryBuildStatus: FactoryBuildStatus = 'ready';
  /** Storm stage and HUD readout. */
  stormPhase: StormPhase = 'waiting';
  /** Seconds until the storm starts (waiting) or finishes closing (closing). */
  stormSecondsLeft = Math.ceil(STORM_CONFIG.graceMs / 1000);
  /** True while the copter is outside the safe ring. */
  stormInStorm = false;
  /** Current storm damage per second on the copter. */
  stormDps = 0;
  /** Credits from kills. Spent on tanks and planes. */
  credits = 0;
  /** Spendable EXP for support unit upgrades. Filled by the same EXP orbs. */
  unitXp = 0;
  /** True while the player holds E to command or upgrade support units. */
  commandMode = false;
  /** Support unit currently selected for upgrade, if any. */
  selectedUnitKind: SupportKind | null = null;
  selectedUnitLevel = 1;
  /** Living support units and their purchase status. */
  tankCount = 0;
  planeCount = 0;
  tankStatus: SupportStatus = 'need-credits';
  planeStatus: SupportStatus = 'need-credits';
  /** True while the guided start sandbox is running. */
  tutorialOpen = false;

  /** Scene time of the last hit. Old enough that the shield starts full. */
  private lastDamageAtMs = Number.NEGATIVE_INFINITY;
  private readonly listeners = new Set<GameStateListener>();

  constructor() {
    this.bestScore = this.loadBestScore();
    this.loadRecord();
  }

  /** Round K/D, using the current round kills and deaths. */
  get roundKd(): string {
    return computeKd(this.kills, this.roundDeaths);
  }

  /** Career K/D across every round on this browser. */
  get careerKd(): string {
    return computeKd(this.careerKills, this.careerDeaths);
  }

  subscribe(listener: GameStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Start a fresh round at level 1, with base stats and full hull. */
  startRun(): void {
    this.round += 1;
    this.roundDeaths = 0;
    this.roundOutcome = null;
    this.statLevels = createStatLevels();
    this.level = 1;
    this.xp = 0;
    this.xpToNextLevel = xpForLevel(1);
    this.pendingUpgrades = 0;
    this.maxHealth = statValueAt('health', 0);
    this.health = this.maxHealth;
    this.maxShield = statValueAt('shield', 0);
    this.shield = this.maxShield;
    this.factoryCount = 0;
    this.factoryXpPerSec = 0;
    this.factoryBuildStatus = 'ready';
    this.stormPhase = 'waiting';
    this.stormSecondsLeft = Math.ceil(STORM_CONFIG.graceMs / 1000);
    this.stormInStorm = false;
    this.stormDps = 0;
    this.credits = 0;
    this.unitXp = 0;
    this.commandMode = false;
    this.selectedUnitKind = null;
    this.selectedUnitLevel = 1;
    this.tankCount = 0;
    this.planeCount = 0;
    this.tankStatus = 'need-credits';
    this.planeStatus = 'need-credits';
    this.tutorialOpen = true;
    this.lastDamageAtMs = Number.NEGATIVE_INFINITY;
    this.score = 0;
    this.kills = 0;
    this.alive = true;
    this.phase = 'playing';
    this.saveRecord();
    this.emit();
  }

  /** Close the controls tutorial and let the run begin. */
  dismissTutorial(): void {
    if (!this.tutorialOpen) return;
    this.tutorialOpen = false;
    this.emit();
  }

  /** Current value of a stat, including upgrades. */
  statValue(stat: PlayerStat): number {
    return statValueAt(stat, this.statLevels[stat]);
  }

  /** True while the stat still has upgrade levels left. */
  canUpgrade(stat: PlayerStat): boolean {
    return this.statLevels[stat] < STAT_CONFIG[stat].levels;
  }

  /** Called by GameScene when the factory summary or build check changes. */
  syncFactories(count: number, xpPerSec: number, buildStatus: FactoryBuildStatus): void {
    if (
      this.factoryCount === count &&
      this.factoryXpPerSec === xpPerSec &&
      this.factoryBuildStatus === buildStatus
    ) {
      return;
    }
    this.factoryCount = count;
    this.factoryXpPerSec = xpPerSec;
    this.factoryBuildStatus = buildStatus;
    this.emit();
  }

  /** Called by GameScene as the storm advances or the copter enters it. */
  syncStorm(phase: StormPhase, secondsLeft: number, inStorm: boolean, dps: number): void {
    if (
      this.stormPhase === phase &&
      this.stormSecondsLeft === secondsLeft &&
      this.stormInStorm === inStorm &&
      this.stormDps === dps
    ) {
      return;
    }
    this.stormPhase = phase;
    this.stormSecondsLeft = secondsLeft;
    this.stormInStorm = inStorm;
    this.stormDps = dps;
    this.emit();
  }

  /** Called by GameScene when the tanks, planes or their buy status change. */
  syncSupport(
    tankCount: number,
    planeCount: number,
    tankStatus: SupportStatus,
    planeStatus: SupportStatus,
  ): void {
    if (
      this.tankCount === tankCount &&
      this.planeCount === planeCount &&
      this.tankStatus === tankStatus &&
      this.planeStatus === planeStatus
    ) {
      return;
    }
    this.tankCount = tankCount;
    this.planeCount = planeCount;
    this.tankStatus = tankStatus;
    this.planeStatus = planeStatus;
    this.emit();
  }

  /** Add credits without a kill, used by practice targets in the sandbox. */
  addCredits(amount: number): void {
    if (!this.alive || amount <= 0) return;
    this.credits += amount;
    this.emit();
  }

  /** Spend credits on a support unit. Returns false when there are not enough. */
  spendCredits(amount: number): boolean {
    if (!this.alive || amount <= 0 || this.credits < amount) return false;
    this.credits -= amount;
    this.emit();
    return true;
  }

  /** Spend UNIT EXP on a support unit upgrade. Returns false when there is not enough. */
  spendUnitXp(amount: number): boolean {
    if (!this.alive || amount <= 0 || this.unitXp < amount) return false;
    this.unitXp -= amount;
    this.emit();
    return true;
  }

  /** Called by GameScene while the player holds or releases E. */
  setCommandMode(active: boolean): void {
    const next = active && this.alive;
    if (this.commandMode === next) return;
    this.commandMode = next;
    this.emit();
  }

  /** Called by GameScene when a support unit is selected for upgrade or cleared. */
  syncSelectedUnit(kind: SupportKind | null, level: number): void {
    const nextLevel = kind === null ? 1 : level;
    if (this.selectedUnitKind === kind && this.selectedUnitLevel === nextLevel) return;
    this.selectedUnitKind = kind;
    this.selectedUnitLevel = nextLevel;
    this.emit();
  }

  /**
   * Remove health. Shield absorbs damage first; the rest goes to the hull.
   * Sets the run to game over when hull reaches zero.
   */
  damage(amount: number, nowMs: number): void {
    if (!this.alive || amount <= 0) return;

    this.lastDamageAtMs = nowMs;

    const absorbed = Math.min(this.shield, amount);
    this.shield -= absorbed;
    this.health = Math.max(0, this.health - (amount - absorbed));

    if (this.health === 0) {
      this.alive = false;
      this.phase = 'gameover';
      this.roundOutcome = 'destroyed';
      this.roundDeaths = 1;
      this.careerDeaths += 1;
      this.pendingUpgrades = 0;
      this.tutorialOpen = false;
      this.commandMode = false;
      this.selectedUnitKind = null;
      this.saveBestScore();
      this.saveRecord();
    }
    this.emit();
  }

  /** Add health up to the maximum. */
  heal(amount: number): void {
    if (!this.alive || amount <= 0) return;

    const next = Math.min(this.maxHealth, this.health + amount);
    if (next === this.health) return;

    this.health = next;
    this.emit();
  }

  /**
   * Shield refills slowly once enough time has passed since the last hit.
   * GameScene calls this every frame.
   */
  tick(nowMs: number, dtSec: number): void {
    if (!this.alive || this.shield >= this.maxShield) return;
    if (nowMs - this.lastDamageAtMs < SHIELD_CONFIG.regenDelayMs) return;

    this.shield = Math.min(this.maxShield, this.shield + SHIELD_CONFIG.regenPerSec * dtSec);
    this.emit();
  }

  /**
   * Add experience from collected EXP orbs. Returns the number of levels gained.
   * Each level gives one upgrade for the player to spend on a stat.
   */
  addXp(amount: number): number {
    if (!this.alive || amount <= 0) return 0;

    this.xp += amount;
    this.unitXp += amount;
    let levelsGained = 0;

    while (this.xp >= this.xpToNextLevel) {
      this.xp -= this.xpToNextLevel;
      this.level += 1;
      levelsGained += 1;
      this.xpToNextLevel = xpForLevel(this.level);
    }

    // Only offer upgrades while at least one stat can still grow.
    if (levelsGained > 0 && STAT_ORDER.some((stat) => this.canUpgrade(stat))) {
      this.pendingUpgrades += levelsGained;
    }

    this.emit();
    return levelsGained;
  }

  /** Spend one level-up on a stat. Returns false when it cannot be used. */
  applyUpgrade(stat: PlayerStat): boolean {
    if (!this.alive || this.pendingUpgrades <= 0 || !this.canUpgrade(stat)) return false;

    this.statLevels[stat] += 1;

    if (stat === 'health') {
      this.maxHealth = this.statValue('health');
      this.health = Math.min(this.maxHealth, this.health + STAT_CONFIG.health.perLevel);
    } else if (stat === 'shield') {
      this.maxShield = this.statValue('shield');
      this.shield = Math.min(this.maxShield, this.shield + STAT_CONFIG.shield.perLevel);
    }

    this.pendingUpgrades -= 1;
    this.emit();
    return true;
  }

  /** Register one enemy kill, add its points and give credits for support units. */
  addKill(points: number): void {
    if (!this.alive) return;

    this.kills += 1;
    this.careerKills += 1;
    this.score += points;
    this.credits += SUPPORT_CONFIG.creditsPerKill;
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      this.saveBestScore();
    }
    this.saveRecord();
    this.emit();
  }

  /** End the round as a win when the ion storm closes around a living ship. */
  finishRoundSurvived(): void {
    if (this.phase !== 'playing') return;

    this.alive = false;
    this.phase = 'roundover';
    this.roundOutcome = 'survived';
    this.pendingUpgrades = 0;
    this.tutorialOpen = false;
    this.commandMode = false;
    this.selectedUnitKind = null;
    this.saveBestScore();
    this.saveRecord();
    this.emit();
  }

  /** Force a round loss when the ship falls. Safe to call more than once. */
  endRun(): void {
    if (this.phase === 'gameover' || this.phase === 'roundover') return;

    this.alive = false;
    this.phase = 'gameover';
    this.roundOutcome = 'destroyed';
    this.roundDeaths = 1;
    this.careerDeaths += 1;
    this.pendingUpgrades = 0;
    this.tutorialOpen = false;
    this.commandMode = false;
    this.selectedUnitKind = null;
    this.saveBestScore();
    this.saveRecord();
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this);
    }
  }

  private loadBestScore(): number {
    try {
      const raw = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
      const parsed = raw === null ? 0 : Number.parseInt(raw, 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      // Storage can be blocked by browser privacy settings. The game still works.
      return 0;
    }
  }

  private saveBestScore(): void {
    try {
      window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(this.bestScore));
    } catch {
      // Ignore storage errors.
    }
  }

  private loadRecord(): void {
    try {
      const raw = window.localStorage.getItem(RECORD_STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as {
        round?: number;
        careerKills?: number;
        careerDeaths?: number;
      };
      if (Number.isFinite(data.round)) this.round = Math.max(0, Math.floor(data.round as number));
      if (Number.isFinite(data.careerKills)) {
        this.careerKills = Math.max(0, Math.floor(data.careerKills as number));
      }
      if (Number.isFinite(data.careerDeaths)) {
        this.careerDeaths = Math.max(0, Math.floor(data.careerDeaths as number));
      }
    } catch {
      // Storage can be blocked or hold old data. Start the record at zero.
    }
  }

  private saveRecord(): void {
    try {
      window.localStorage.setItem(
        RECORD_STORAGE_KEY,
        JSON.stringify({
          round: this.round,
          careerKills: this.careerKills,
          careerDeaths: this.careerDeaths,
        }),
      );
    } catch {
      // Ignore storage errors.
    }
  }
}

/** Shared game state for this browser tab. */
export const gameState = new GameState();
