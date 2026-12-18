import Phaser from 'phaser';
import {
  cssColor,
  FACTORY_CONFIG,
  FONTS,
  formatXpRate,
  GAME_HEIGHT,
  GAME_WIDTH,
  PALETTE,
  STAT_CONFIG,
  STAT_ORDER,
  SUPPORT_CONFIG,
  supportDamageAt,
  supportFireIntervalAt,
  supportMaxHealthAt,
  supportUpgradeCostAt,
  TEXTURES,
  TIMING,
  UNIT_UPGRADE_PANEL,
  WORLD,
  type PlayerStat,
  type SupportKind,
} from '../config';
import {
  formatScore,
  gameState,
  ROUND_REJOIN_EVENT,
  statValueAt,
  UNIT_UPGRADE_EVENT,
  type GameState,
  type SupportStatus,
} from '../GameState';

// Flat, low-contrast surfaces for the minimal .io overlay.
const UI_BG = 0x0b1017;
const UI_CARD = 0x10161f;
const UI_CARD_HOVER = 0x161e29;
const UI_KEY = 0x0a0e14;

// ---------------------------------------------------------------------------
// Layout constants (1280 x 720)
// ---------------------------------------------------------------------------

const TOP_LEFT = { x: 24, y: 18, width: 316, height: 96 } as const;
const TOP_RIGHT = { x: 940, y: 18, width: 316, height: 64 } as const;
const STORM_PANEL = { x: 478, y: 22, width: 324, height: 34 } as const;
const INFO_PANEL = { x: 24, y: 536, width: 322, height: 116 } as const;
const MINIMAP_PANEL = { x: 1102, y: 526, width: 158, height: 164 } as const;
const MINIMAP_CENTER = {
  x: MINIMAP_PANEL.x + MINIMAP_PANEL.width / 2,
  y: MINIMAP_PANEL.y + 88,
} as const;
const MINIMAP_RADIUS = 60;

const HEALTH_BAR = { x: 40, y: 54, width: 284, height: 8 } as const;
const SHIELD_BAR = { x: 40, y: 64, width: 284, height: 4 } as const;
const EXP_BAR = { x: 40, y: 97, width: 284, height: 6 } as const;

const UNIT_BUTTON = {
  width: 156,
  height: 46,
  left: UNIT_UPGRADE_PANEL.x + UNIT_UPGRADE_PANEL.width - 22 - 156,
  top: UNIT_UPGRADE_PANEL.y + Math.round((UNIT_UPGRADE_PANEL.height - 46) / 2),
} as const;

// Guided tutorial card: top center, small enough to keep the sandbox visible.
const GUIDE_PANEL = { x: 360, y: 68, width: 560, height: 112 } as const;

const UPGRADE_CARD = {
  width: 288,
  height: 170,
  columnGap: 20,
  rowGap: 18,
  startX: 188,
  startY: 172,
} as const;

const DEATH_CARD = { x: 350, y: 112, width: 580, height: 500 } as const;
const REJOIN_BUTTON = { width: 300, height: 50 } as const;

interface MinimapSource {
  player?: { x: number; y: number };
  enemies?: ReadonlyArray<{ x: number; y: number }>;
  factories?: ReadonlyArray<{ x: number; y: number }>;
  pickups?: ReadonlyArray<{ x: number; y: number; active: boolean }>;
  supportUnits?: ReadonlyArray<{ x: number; y: number }>;
  stormRadius?: number;
}

interface TutorialGuide {
  step: number;
  total: number;
  title: string;
  text: string;
  progress: string;
}

interface TutorialGuideSource {
  getTutorialGuide?: () => TutorialGuide | null;
}

interface UpgradeCard {
  stat: PlayerStat;
  container: Phaser.GameObjects.Container;
  bg: Phaser.GameObjects.Graphics;
  keyText: Phaser.GameObjects.Text;
  nameText: Phaser.GameObjects.Text;
  levelText: Phaser.GameObjects.Text;
  descText: Phaser.GameObjects.Text;
  valueText: Phaser.GameObjects.Text;
  hovered: boolean;
  maxed: boolean;
}

/** Number shown on an upgrade card. All stats use whole numbers. */
function formatStatNumber(value: number): string {
  return String(Math.round(value));
}

/** Countdown as M:SS, for example "1:05". */
function formatCountdown(totalSeconds: number): string {
  const seconds = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/** Short buy line for one tank or plane in the info block. */
function supportLine(
  key: string,
  noun: string,
  status: SupportStatus,
  count: number,
  spec: { cost: number; maxCount: number },
  credits: number,
): { text: string; color: number } {
  if (status === 'maxed') {
    return { text: `${key}  ${noun}  MAX ${spec.maxCount}/${spec.maxCount}`, color: PALETTE.dim };
  }
  if (status === 'ready') {
    return {
      text: `${key}  ${noun}  ${spec.cost} CR  READY ${count}/${spec.maxCount}`,
      color: noun === 'FIGHTER' ? PALETTE.amber : PALETTE.xp,
    };
  }
  const missing = Math.max(0, spec.cost - Math.floor(credits));
  return {
    text: `${key}  ${noun}  ${spec.cost} CR  ${count}/${spec.maxCount}  NEED ${missing}`,
    color: PALETTE.dim,
  };
}

function statUnit(stat: PlayerStat): string {
  switch (stat) {
    case 'reload':
      return 'ms';
    case 'speed':
    case 'bulletSpeed':
      return 'px/s';
    case 'damage':
      return 'dmg';
    case 'health':
      return 'hull';
    case 'shield':
      return 'shield';
  }
}

/** Soft flat card used behind the minimal HUD readouts. */
function drawCard(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  width: number,
  height: number,
  radius = 12,
  alpha = 0.62,
): void {
  g.fillStyle(UI_BG, alpha);
  g.fillRoundedRect(x, y, width, height, radius);
  g.lineStyle(1, 0xffffff, 0.07);
  g.strokeRoundedRect(x + 0.5, y + 0.5, width - 1, height - 1, radius);
}

function textStyle(
  size: string,
  color: number,
  options: { bold?: boolean; alpha?: number; letterSpacing?: number } = {},
): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: FONTS.ui,
    fontSize: size,
    fontStyle: options.bold === false ? 'normal' : 'bold',
    color: cssColor(color, options.alpha ?? 1),
  };
}

/**
 * Minimal .io overlay: compact top-left hull and XP bars, top-right score,
 * a storm timer pill, a small info block, a tutorial step card, and the
 * level-up, unit-upgrade and game-over overlays.
 *
 * This scene reads gameState and calls applyUpgrade(). GameScene owns the run
 * flow and pauses the arena while the upgrade picker is open.
 */
export class HudScene extends Phaser.Scene {
  private healthGfx!: Phaser.GameObjects.Graphics;
  private healthText!: Phaser.GameObjects.Text;
  private shieldGfx!: Phaser.GameObjects.Graphics;
  private shieldText!: Phaser.GameObjects.Text;
  private scoreText!: Phaser.GameObjects.Text;
  private killsText!: Phaser.GameObjects.Text;
  private factoryText!: Phaser.GameObjects.Text;
  private factoryRateText!: Phaser.GameObjects.Text;
  private factoryBuildText!: Phaser.GameObjects.Text;
  private stormTimerText!: Phaser.GameObjects.Text;
  private stormStatusText!: Phaser.GameObjects.Text;
  private creditsText!: Phaser.GameObjects.Text;
  private unitXpText!: Phaser.GameObjects.Text;
  private tankText!: Phaser.GameObjects.Text;
  private planeText!: Phaser.GameObjects.Text;
  private levelText!: Phaser.GameObjects.Text;
  private xpText!: Phaser.GameObjects.Text;
  private xpGfx!: Phaser.GameObjects.Graphics;

  private hintLayer!: Phaser.GameObjects.Container;
  private minimapGfx!: Phaser.GameObjects.Graphics;

  private deathLayer!: Phaser.GameObjects.Container;
  private deathKicker!: Phaser.GameObjects.Text;
  private deathTitle!: Phaser.GameObjects.Text;
  private deathReason!: Phaser.GameObjects.Text;
  private deathScore!: Phaser.GameObjects.Text;
  private deathStats!: Phaser.GameObjects.Text;
  private deathCareer!: Phaser.GameObjects.Text;
  private deathNewBest!: Phaser.GameObjects.Text;
  private deathPrompt!: Phaser.GameObjects.Container;
  private rejoinButtonGfx!: Phaser.GameObjects.Graphics;

  private upgradeLayer!: Phaser.GameObjects.Container;
  private upgradeSubtitle!: Phaser.GameObjects.Text;
  private upgradeCards: UpgradeCard[] = [];

  private guideLayer!: Phaser.GameObjects.Container;
  private guideHeaderText!: Phaser.GameObjects.Text;
  private guideProgressText!: Phaser.GameObjects.Text;
  private guideTitleText!: Phaser.GameObjects.Text;
  private guideBodyText!: Phaser.GameObjects.Text;
  private guideKey = '';

  private commandHintLayer!: Phaser.GameObjects.Container;
  private unitLayer!: Phaser.GameObjects.Container;
  private unitPanelGfx!: Phaser.GameObjects.Graphics;
  private unitKickerText!: Phaser.GameObjects.Text;
  private unitTitleText!: Phaser.GameObjects.Text;
  private unitStatsText!: Phaser.GameObjects.Text;
  private unitFireText!: Phaser.GameObjects.Text;
  private unitCostText!: Phaser.GameObjects.Text;
  private unitButton!: Phaser.GameObjects.Container;
  private unitButtonGfx!: Phaser.GameObjects.Graphics;
  private unitButtonLabel!: Phaser.GameObjects.Text;

  private bestAtRunStart = 0;
  private showingDeath = false;
  private showingUpgrades = false;
  private showingTutorial = false;
  private showingUnitPanel = false;
  private unitKind: SupportKind | null = null;
  private unitButtonEnabled = false;
  private unitButtonHovered = false;
  private unitButtonPressed = false;
  private unsubscribe?: () => void;

  constructor() {
    super('HudScene');
  }

  create(): void {
    this.showingDeath = false;
    this.showingUpgrades = false;
    this.showingTutorial = false;
    this.guideKey = '';
    this.showingUnitPanel = false;
    this.unitKind = null;
    this.unitButtonEnabled = false;
    this.unitButtonHovered = false;
    this.unitButtonPressed = false;
    this.upgradeCards = [];
    this.bestAtRunStart = gameState.bestScore;
    this.unsubscribe = undefined;

    // Light vignette only; the play area stays clean and readable.
    this.add
      .image(GAME_WIDTH / 2, GAME_HEIGHT / 2, TEXTURES.vignette)
      .setDisplaySize(GAME_WIDTH, GAME_HEIGHT)
      .setDepth(0)
      .setAlpha(0.45);

    this.buildTopBar();
    this.buildHint();
    this.buildMinimap();
    this.buildDeathLayer();
    this.buildUpgradeLayer();
    this.buildTutorialGuide();
    this.buildCommandHint();
    this.buildUnitUpgradeLayer();

    this.unsubscribe = gameState.subscribe((state) => this.refresh(state));
    this.input.keyboard?.on('keydown', this.handleUpgradeKey, this);
    this.input.on('pointerdown', this.handleUnitPointerDown, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unsubscribe?.();
      this.unsubscribe = undefined;
      this.input.keyboard?.off('keydown', this.handleUpgradeKey, this);
      this.input.off('pointerdown', this.handleUnitPointerDown, this);
    });

    this.refresh(gameState);
  }

  /** Refresh the tutorial guide and the bottom-right minimap dots. */
  update(): void {
    if (!this.minimapGfx) return;
    const gameScene = this.scene.get('GameScene') as unknown as
      | (MinimapSource & TutorialGuideSource)
      | null;
    if (!gameScene) return;

    const guide =
      gameState.tutorialOpen && gameState.alive && gameScene.getTutorialGuide
        ? gameScene.getTutorialGuide()
        : null;
    this.syncTutorialGuide(guide);

    if (gameScene.player) this.drawMinimap(gameScene);
  }

  // -------------------------------------------------------------------------
  // Static layout
  // -------------------------------------------------------------------------

  private buildTopBar(): void {
    const bg = this.add.graphics().setDepth(2);
    drawCard(bg, TOP_LEFT.x, TOP_LEFT.y, TOP_LEFT.width, TOP_LEFT.height, 12, 0.62);
    drawCard(bg, TOP_RIGHT.x, TOP_RIGHT.y, TOP_RIGHT.width, TOP_RIGHT.height, 12, 0.55);
    drawCard(bg, STORM_PANEL.x, STORM_PANEL.y, STORM_PANEL.width, STORM_PANEL.height, 17, 0.55);
    drawCard(bg, INFO_PANEL.x, INFO_PANEL.y, INFO_PANEL.width, INFO_PANEL.height, 12, 0.55);

    // Top-left: hull, shield, level and XP.
    this.add
      .text(HEALTH_BAR.x, TOP_LEFT.y + 12, 'HULL', textStyle('10px', PALETTE.muted, { alpha: 0.85 }))
      .setLetterSpacing(1.2)
      .setDepth(3);

    this.healthText = this.add
      .text(HEALTH_BAR.x + 48, TOP_LEFT.y + 4, String(gameState.maxHealth), textStyle('22px', PALETTE.white))
      .setDepth(3);

    this.shieldText = this.add
      .text(TOP_LEFT.x + TOP_LEFT.width - 16, TOP_LEFT.y + 14, 'SHIELD 0', textStyle('10px', PALETTE.dim))
      .setOrigin(1, 0)
      .setLetterSpacing(0.6)
      .setDepth(3);

    this.healthGfx = this.add.graphics().setDepth(3);
    this.shieldGfx = this.add.graphics().setDepth(3);

    this.levelText = this.add
      .text(HEALTH_BAR.x, TOP_LEFT.y + 74, 'LV 1', textStyle('15px', PALETTE.white))
      .setDepth(3);

    this.xpText = this.add
      .text(TOP_LEFT.x + TOP_LEFT.width - 16, TOP_LEFT.y + 77, '0 / 60 XP', textStyle('10px', PALETTE.xp))
      .setOrigin(1, 0)
      .setDepth(3);

    this.xpGfx = this.add.graphics().setDepth(3);

    // Top-right: score, round, kills and round K/D.
    this.add
      .text(TOP_RIGHT.x + 16, TOP_RIGHT.y + 12, 'SCORE', textStyle('10px', PALETTE.muted, { alpha: 0.85 }))
      .setLetterSpacing(1.2)
      .setDepth(3);

    this.scoreText = this.add
      .text(TOP_RIGHT.x + TOP_RIGHT.width - 16, TOP_RIGHT.y + 4, '000000', textStyle('28px', PALETTE.white))
      .setOrigin(1, 0)
      .setDepth(3);

    this.killsText = this.add
      .text(
        TOP_RIGHT.x + 16,
        TOP_RIGHT.y + 38,
        'ROUND 1  \u00b7  KILLS 00  \u00b7  DEATHS 0  \u00b7  K/D 0.00',
        textStyle('9px', PALETTE.muted, { alpha: 0.9 }),
      )
      .setLetterSpacing(0.3)
      .setDepth(3);

    // Top-center: ion storm timer pill.
    this.stormTimerText = this.add
      .text(STORM_PANEL.x + 16, STORM_PANEL.y + STORM_PANEL.height / 2, 'ION STORM 0:25', textStyle('11px', PALETTE.storm))
      .setOrigin(0, 0.5)
      .setLetterSpacing(0.7)
      .setDepth(3);

    this.stormStatusText = this.add
      .text(
        STORM_PANEL.x + STORM_PANEL.width - 16,
        STORM_PANEL.y + STORM_PANEL.height / 2,
        'SAFE',
        textStyle('10px', PALETTE.muted, { alpha: 0.9 }),
      )
      .setOrigin(1, 0.5)
      .setLetterSpacing(0.4)
      .setDepth(3);

    // Bottom-left info block: reactors, credits, unit EXP and support buys.
    const left = INFO_PANEL.x + 14;
    const right = INFO_PANEL.x + INFO_PANEL.width - 14;
    const top = INFO_PANEL.y;

    this.factoryText = this.add
      .text(left, top + 13, `REACTOR 0/${FACTORY_CONFIG.maxCount}`, textStyle('11px', PALETTE.muted))
      .setLetterSpacing(0.4)
      .setDepth(3);

    this.factoryRateText = this.add
      .text(right, top + 13, '+0 XP/s', textStyle('11px', PALETTE.dim))
      .setOrigin(1, 0)
      .setDepth(3);

    this.factoryBuildText = this.add
      .text(left, top + 31, 'F  BUILD READY', textStyle('10px', PALETTE.xp))
      .setLetterSpacing(0.3)
      .setDepth(3);

    this.creditsText = this.add
      .text(left, top + 51, 'CREDITS 0', textStyle('11px', PALETTE.amber))
      .setLetterSpacing(0.4)
      .setDepth(3);

    this.unitXpText = this.add
      .text(right, top + 51, 'UNIT EXP 0', textStyle('11px', PALETTE.dim))
      .setOrigin(1, 0)
      .setLetterSpacing(0.4)
      .setDepth(3);

    this.tankText = this.add
      .text(left, top + 71, 'Q  MINI SHIP', textStyle('10px', PALETTE.dim))
      .setLetterSpacing(0.2)
      .setDepth(3);

    this.planeText = this.add
      .text(left, top + 88, 'R  FIGHTER', textStyle('10px', PALETTE.dim))
      .setLetterSpacing(0.2)
      .setDepth(3);
  }

  private buildHint(): void {
    const panelGfx = this.add.graphics();
    const y = 694;
    const text = this.add
      .text(
        GAME_WIDTH / 2,
        y,
        'WASD THRUST  \u2022  MOUSE AIM + FIRE  \u2022  SPACE FIRE  \u2022  F REACTOR  \u2022  TAP E UPGRADE  \u2022  HOLD E COMMAND  \u2022  T AUTO/HOLD  \u2022  Q MINI SHIP  \u2022  R FIGHTER',
        {
          fontFamily: FONTS.ui,
          fontSize: '11px',
          fontStyle: 'bold',
          color: cssColor(PALETTE.muted, 0.85),
        },
      )
      .setOrigin(0.5)
      .setLetterSpacing(0.3);

    const width = Math.ceil(text.width) + 36;
    const height = 26;
    panelGfx.fillStyle(UI_BG, 0.55);
    panelGfx.fillRoundedRect(GAME_WIDTH / 2 - width / 2, y - height / 2, width, height, 13);

    this.hintLayer = this.add.container(0, 0, [panelGfx, text]).setDepth(4);
  }

  /** Small bottom-right map: arena, storm ring, enemies, allies and the player dot. */
  private buildMinimap(): void {
    const bg = this.add.graphics().setDepth(4);
    drawCard(bg, MINIMAP_PANEL.x, MINIMAP_PANEL.y, MINIMAP_PANEL.width, MINIMAP_PANEL.height, 12, 0.58);
    bg.fillStyle(0xffffff, 0.03);
    bg.fillCircle(MINIMAP_CENTER.x, MINIMAP_CENTER.y, MINIMAP_RADIUS);
    bg.lineStyle(1, PALETTE.cyan, 0.28);
    bg.strokeCircle(MINIMAP_CENTER.x, MINIMAP_CENTER.y, MINIMAP_RADIUS);
    bg.lineStyle(1, 0xffffff, 0.05);
    bg.strokeCircle(MINIMAP_CENTER.x, MINIMAP_CENTER.y, MINIMAP_RADIUS * 0.5);

    this.add
      .text(MINIMAP_PANEL.x + 12, MINIMAP_PANEL.y + 11, 'MAP', textStyle('10px', PALETTE.muted, { alpha: 0.85 }))
      .setLetterSpacing(1.2)
      .setDepth(5);

    this.minimapGfx = this.add.graphics().setDepth(5);
  }

  private drawMinimap(gs: MinimapSource): void {
    const player = gs.player;
    if (!player) return;

    const g = this.minimapGfx;
    const cx = MINIMAP_CENTER.x;
    const cy = MINIMAP_CENTER.y;
    const R = MINIMAP_RADIUS;
    const mapX = (wx: number) => cx + ((wx - WORLD.centerX) / WORLD.radius) * R;
    const mapY = (wy: number) => cy + ((wy - WORLD.centerY) / WORLD.radius) * R;

    g.clear();

    // Storm safe ring.
    if (typeof gs.stormRadius === 'number' && gs.stormRadius < WORLD.radius - 1) {
      g.lineStyle(1.5, PALETTE.stormBright, 0.65);
      g.strokeCircle(cx, cy, Math.max(2.5, (gs.stormRadius / WORLD.radius) * R));
    }

    for (const pickup of gs.pickups ?? []) {
      if (!pickup.active) continue;
      g.fillStyle(PALETTE.green, 0.9);
      g.fillCircle(mapX(pickup.x), mapY(pickup.y), 1.6);
    }
    for (const factory of gs.factories ?? []) {
      g.fillStyle(PALETTE.xp, 1);
      g.fillRect(mapX(factory.x) - 2, mapY(factory.y) - 2, 4, 4);
    }
    for (const unit of gs.supportUnits ?? []) {
      g.fillStyle(PALETTE.cyan, 0.9);
      g.fillCircle(mapX(unit.x), mapY(unit.y), 2);
    }
    for (const enemy of gs.enemies ?? []) {
      g.fillStyle(PALETTE.orange, 0.95);
      g.fillCircle(mapX(enemy.x), mapY(enemy.y), 2.4);
    }

    // Player marker: white ring with a bright cyan center.
    const px = mapX(player.x);
    const py = mapY(player.y);
    g.fillStyle(0xffffff, 0.95);
    g.fillCircle(px, py, 5);
    g.fillStyle(PALETTE.cyanBright, 1);
    g.fillCircle(px, py, 3.4);
  }

  private buildDeathLayer(): void {
    const card = DEATH_CARD;
    const centerX = GAME_WIDTH / 2;

    const veil = this.add.rectangle(centerX, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x04070b, 0.78);

    const cardGfx = this.add.graphics();
    cardGfx.fillStyle(UI_CARD, 0.97);
    cardGfx.fillRoundedRect(card.x, card.y, card.width, card.height, 16);
    cardGfx.lineStyle(1, 0xffffff, 0.09);
    cardGfx.strokeRoundedRect(card.x + 0.5, card.y + 0.5, card.width - 1, card.height - 1, 16);

    this.deathKicker = this.add
      .text(centerX, card.y + 34, 'ROUND OVER', textStyle('11px', PALETTE.red))
      .setOrigin(0.5)
      .setLetterSpacing(2.4);

    this.deathTitle = this.add
      .text(centerX, card.y + 74, 'SHIP DESTROYED', textStyle('36px', PALETTE.white))
      .setOrigin(0.5)
      .setLetterSpacing(1.2);

    this.deathReason = this.add
      .text(centerX, card.y + 114, 'YOUR SHIP WAS DESTROYED', textStyle('11px', PALETTE.muted))
      .setOrigin(0.5)
      .setLetterSpacing(1.2);

    const scoreLabel = this.add
      .text(centerX, card.y + 144, 'SCORE', textStyle('10px', PALETTE.muted))
      .setOrigin(0.5)
      .setLetterSpacing(2);

    this.deathScore = this.add
      .text(centerX, card.y + 180, '000000', textStyle('46px', PALETTE.white))
      .setOrigin(0.5);

    this.deathStats = this.add
      .text(centerX, card.y + 238, 'KILLS 00   \u2022   DEATHS 0   \u2022   K/D 0.00', textStyle('14px', PALETTE.white))
      .setOrigin(0.5)
      .setLetterSpacing(0.6);

    this.deathCareer = this.add
      .text(centerX, card.y + 266, 'CAREER K/D 0.00   \u2022   KILLS 0   \u2022   DEATHS 0   \u2022   LV 1', textStyle('11px', PALETTE.muted))
      .setOrigin(0.5)
      .setLetterSpacing(0.4);

    this.deathNewBest = this.add
      .text(centerX, card.y + 294, 'NEW BEST SCORE', textStyle('11px', PALETTE.amber))
      .setOrigin(0.5)
      .setLetterSpacing(2)
      .setVisible(false);

    this.rejoinButtonGfx = this.add.graphics();
    this.drawRejoinButton(false);
    const rejoinLabel = this.add
      .text(0, 1, 'REJOIN', textStyle('16px', PALETTE.bgDeep))
      .setOrigin(0.5)
      .setLetterSpacing(1.4);

    this.deathPrompt = this.add
      .container(centerX, card.y + 392, [this.rejoinButtonGfx, rejoinLabel])
      .setInteractive({
        hitArea: new Phaser.Geom.Rectangle(
          -REJOIN_BUTTON.width / 2,
          -REJOIN_BUTTON.height / 2,
          REJOIN_BUTTON.width,
          REJOIN_BUTTON.height,
        ),
        hitAreaCallback: Phaser.Geom.Rectangle.Contains,
        useHandCursor: true,
      });
    this.deathPrompt.on('pointerover', () => this.drawRejoinButton(true));
    this.deathPrompt.on('pointerout', () => this.drawRejoinButton(false));
    this.deathPrompt.on('pointerup', () => {
      if (!this.showingDeath || !this.deathPrompt.visible) return;
      this.game.events.emit(ROUND_REJOIN_EVENT);
    });
    if (this.deathPrompt.input) this.deathPrompt.input.enabled = false;

    const hint = this.add
      .text(centerX, card.y + 440, 'START THE NEXT ROUND  \u00b7  SPACE / ENTER', textStyle('10px', PALETTE.muted, { alpha: 0.85 }))
      .setOrigin(0.5)
      .setLetterSpacing(1);

    this.deathLayer = this.add
      .container(0, 0, [
        veil,
        cardGfx,
        this.deathKicker,
        this.deathTitle,
        this.deathReason,
        scoreLabel,
        this.deathScore,
        this.deathStats,
        this.deathCareer,
        this.deathNewBest,
        this.deathPrompt,
        hint,
      ])
      .setDepth(50)
      .setVisible(false)
      .setAlpha(0);
  }

  private drawRejoinButton(hovered: boolean): void {
    const g = this.rejoinButtonGfx;
    g.clear();
    g.fillStyle(hovered ? 0x8af6f2 : PALETTE.cyan, 1);
    g.fillRoundedRect(
      -REJOIN_BUTTON.width / 2,
      -REJOIN_BUTTON.height / 2,
      REJOIN_BUTTON.width,
      REJOIN_BUTTON.height,
      10,
    );
  }

  /** Minimal level-up picker: six flat stat cards, one per upgradable stat. */
  private buildUpgradeLayer(): void {
    const centerX = GAME_WIDTH / 2;
    const veil = this.add.rectangle(centerX, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x04070b, 0.78);
    veil.setInteractive();

    const title = this.add
      .text(centerX, 94, 'LEVEL UP', textStyle('34px', PALETTE.white))
      .setOrigin(0.5)
      .setLetterSpacing(1.4);

    this.upgradeSubtitle = this.add
      .text(centerX, 132, '', textStyle('11px', PALETTE.muted))
      .setOrigin(0.5)
      .setLetterSpacing(1.6);

    const hint = this.add
      .text(centerX, 578, 'CLICK A CARD  OR  PRESS 1 - 6', textStyle('11px', PALETTE.muted, { alpha: 0.85 }))
      .setOrigin(0.5)
      .setLetterSpacing(1.2);

    this.upgradeLayer = this.add
      .container(0, 0, [veil, title, this.upgradeSubtitle, hint])
      .setDepth(60)
      .setVisible(false)
      .setAlpha(0);

    this.upgradeCards = STAT_ORDER.map((stat, index) => {
      const column = index % 3;
      const row = Math.floor(index / 3);
      const x = UPGRADE_CARD.startX + column * (UPGRADE_CARD.width + UPGRADE_CARD.columnGap);
      const y = UPGRADE_CARD.startY + row * (UPGRADE_CARD.height + UPGRADE_CARD.rowGap);

      const bg = this.add.graphics();
      const keyText = this.add
        .text(27, 26, String(index + 1), {
          ...textStyle('12px', PALETTE.xp),
          align: 'center',
        })
        .setOrigin(0.5);
      const nameText = this.add
        .text(50, 16, '', textStyle('17px', PALETTE.white))
        .setLetterSpacing(0.5);
      const levelText = this.add
        .text(UPGRADE_CARD.width - 16, 20, '', textStyle('10px', PALETTE.muted))
        .setOrigin(1, 0)
        .setLetterSpacing(0.4);
      const descText = this.add.text(16, 48, '', textStyle('12px', PALETTE.muted, { bold: false }));
      const valueText = this.add.text(16, 76, '', textStyle('21px', PALETTE.white));

      const container = this.add
        .container(x, y, [bg, keyText, nameText, levelText, descText, valueText])
        .setInteractive({
          hitArea: new Phaser.Geom.Rectangle(0, 0, UPGRADE_CARD.width, UPGRADE_CARD.height),
          hitAreaCallback: Phaser.Geom.Rectangle.Contains,
          useHandCursor: true,
        });

      const card: UpgradeCard = {
        stat,
        container,
        bg,
        keyText,
        nameText,
        levelText,
        descText,
        valueText,
        hovered: false,
        maxed: false,
      };

      container.on('pointerover', () => {
        card.hovered = true;
        this.drawUpgradeCard(card);
      });
      container.on('pointerout', () => {
        card.hovered = false;
        this.drawUpgradeCard(card);
      });
      container.on('pointerup', () => this.pickUpgrade(stat));

      this.upgradeLayer.add(container);
      return card;
    });
  }

  /** Small top-center card: one tutorial rule with live progress. */
  private buildTutorialGuide(): void {
    const panel = GUIDE_PANEL;
    const g = this.add.graphics();
    drawCard(g, panel.x, panel.y, panel.width, panel.height, 12, 0.88);
    g.fillStyle(PALETTE.cyan, 0.9);
    g.fillRoundedRect(panel.x + 14, panel.y + 14, 3, 14, 1.5);

    this.guideHeaderText = this.add
      .text(panel.x + 24, panel.y + 11, 'TUTORIAL  \u00b7  STEP 1 / 8', textStyle('10px', PALETTE.cyan))
      .setLetterSpacing(1.2);

    this.guideProgressText = this.add
      .text(panel.x + panel.width - 16, panel.y + 11, '', textStyle('10px', PALETTE.amber))
      .setOrigin(1, 0)
      .setLetterSpacing(0.4);

    this.guideTitleText = this.add.text(
      panel.x + 16,
      panel.y + 29,
      '',
      textStyle('16px', PALETTE.white),
    );

    this.guideBodyText = this.add.text(panel.x + 16, panel.y + 53, '', {
      fontFamily: FONTS.ui,
      fontSize: '12px',
      color: cssColor(PALETTE.white, 0.88),
      lineSpacing: 2,
      wordWrap: { width: panel.width - 32 },
    });

    this.guideLayer = this.add
      .container(0, 0, [
        g,
        this.guideHeaderText,
        this.guideProgressText,
        this.guideTitleText,
        this.guideBodyText,
      ])
      .setDepth(12)
      .setVisible(false);
  }

  /** Show or hide the step card from the live tutorial state. */
  private syncTutorialGuide(guide: TutorialGuide | null): void {
    if (!guide) {
      if (this.showingTutorial) {
        this.showingTutorial = false;
        this.guideKey = '';
        this.guideLayer.setVisible(false);
      }
      return;
    }

    if (!this.showingTutorial) {
      this.showingTutorial = true;
      this.guideLayer.setVisible(true);
    }

    const key = `${guide.step}/${guide.total}|${guide.title}|${guide.text}|${guide.progress}`;
    if (key === this.guideKey) return;
    this.guideKey = key;

    this.guideHeaderText.setText(`TUTORIAL  \u00b7  STEP ${guide.step} / ${guide.total}`);
    this.guideProgressText.setText(guide.progress);
    this.guideTitleText.setText(guide.title);
    this.guideBodyText.setText(guide.text);
  }

  /** Small flat pill that shows while E is held with no unit selected. */
  private buildCommandHint(): void {
    const text = this.add
      .text(
        0,
        1,
        'COMMAND  \u2022  CURSOR: ESCORT SHIPS MOVE  \u2022  RELEASE E: HOLD  \u2022  CLICK UNIT: UPGRADE',
        {
          fontFamily: FONTS.ui,
          fontSize: '11px',
          fontStyle: 'bold',
          color: cssColor(PALETTE.amber),
        },
      )
      .setOrigin(0.5)
      .setLetterSpacing(0.5);

    const width = Math.ceil(text.width) + 32;
    const height = 28;
    const g = this.add.graphics();
    g.fillStyle(UI_BG, 0.82);
    g.fillRoundedRect(-width / 2, -height / 2, width, height, 14);
    g.lineStyle(1, PALETTE.amber, 0.4);
    g.strokeRoundedRect(-width / 2 + 0.5, -height / 2 + 0.5, width - 1, height - 1, 14);

    this.commandHintLayer = this.add.container(GAME_WIDTH / 2, 610, [g, text]).setDepth(8).setVisible(false);
  }

  /** Support unit upgrade card: shows the selected tank or plane and its next level. */
  private buildUnitUpgradeLayer(): void {
    const panel = UNIT_UPGRADE_PANEL;

    this.unitPanelGfx = this.add.graphics();

    this.unitKickerText = this.add
      .text(panel.x + 20, panel.y + 12, 'FIGHTER UPGRADE', textStyle('10px', PALETTE.cyan))
      .setLetterSpacing(1.4);

    const releaseHint = this.add
      .text(panel.x + panel.width - 20, panel.y + 13, 'PRESS 1 OR CLICK  \u00b7  CLICK OFF TO CLOSE', textStyle('9px', PALETTE.dim))
      .setOrigin(1, 0)
      .setLetterSpacing(0.4);

    this.unitTitleText = this.add.text(
      panel.x + 20,
      panel.y + 28,
      'FIGHTER  LV 1 \u2192 LV 2',
      textStyle('20px', PALETTE.white),
    );

    this.unitStatsText = this.add.text(panel.x + 20, panel.y + 62, '', textStyle('11px', PALETTE.white));
    this.unitFireText = this.add.text(panel.x + 20, panel.y + 80, '', textStyle('11px', PALETTE.muted));
    this.unitCostText = this.add.text(panel.x + 20, panel.y + 104, '', textStyle('11px', PALETTE.xp));

    this.unitButtonGfx = this.add.graphics();
    this.unitButtonLabel = this.add
      .text(0, 1, 'UPGRADE', textStyle('14px', PALETTE.bgDeep))
      .setOrigin(0.5)
      .setLetterSpacing(0.6);

    this.unitButton = this.add
      .container(UNIT_BUTTON.left + UNIT_BUTTON.width / 2, UNIT_BUTTON.top + UNIT_BUTTON.height / 2, [
        this.unitButtonGfx,
        this.unitButtonLabel,
      ])
      .setInteractive({
        hitArea: new Phaser.Geom.Rectangle(
          -UNIT_BUTTON.width / 2,
          -UNIT_BUTTON.height / 2,
          UNIT_BUTTON.width,
          UNIT_BUTTON.height,
        ),
        hitAreaCallback: Phaser.Geom.Rectangle.Contains,
        useHandCursor: true,
      });
    this.unitButton.on('pointerover', () => {
      this.unitButtonHovered = true;
      this.drawUnitButton();
    });
    this.unitButton.on('pointerout', () => {
      this.unitButtonHovered = false;
      this.unitButtonPressed = false;
      this.drawUnitButton();
    });
    this.unitButton.on('pointerup', () => {
      if (this.unitButtonPressed && this.showingUnitPanel) {
        this.requestUnitUpgrade();
      }
      this.unitButtonPressed = false;
    });

    this.unitLayer = this.add
      .container(0, 0, [
        this.unitPanelGfx,
        this.unitKickerText,
        releaseHint,
        this.unitTitleText,
        this.unitStatsText,
        this.unitFireText,
        this.unitCostText,
        this.unitButton,
      ])
      .setDepth(46)
      .setVisible(false);
  }

  // -------------------------------------------------------------------------
  // State-driven updates
  // -------------------------------------------------------------------------

  private refresh(state: Readonly<GameState>): void {
    const ratio = Phaser.Math.Clamp(state.health / state.maxHealth, 0, 1);

    this.healthText.setText(String(Math.ceil(state.health)));
    this.healthText.setColor(ratio > 0.28 ? cssColor(PALETTE.white) : cssColor(PALETTE.red));
    this.drawHealthBar(ratio);

    this.shieldText
      .setText(`SHIELD ${Math.round(state.shield)}`)
      .setColor(state.shield > 0 ? cssColor(PALETTE.shield) : cssColor(PALETTE.dim, 0.7));
    this.drawShieldBar(state.maxShield > 0 ? Phaser.Math.Clamp(state.shield / state.maxShield, 0, 1) : 0);

    this.scoreText.setText(formatScore(state.score));
    this.killsText.setText(`KILLS ${String(state.kills).padStart(2, '0')}`);

    this.factoryText
      .setText(`REACTOR ${state.factoryCount}/${FACTORY_CONFIG.maxCount}`)
      .setColor(state.factoryCount > 0 ? cssColor(PALETTE.white, 0.9) : cssColor(PALETTE.muted));
    this.factoryRateText
      .setText(`+${formatXpRate(state.factoryXpPerSec)} XP/s`)
      .setColor(state.factoryXpPerSec > 0 ? cssColor(PALETTE.xp) : cssColor(PALETTE.dim, 0.8));

    const buildStatus = state.factoryBuildStatus;
    const buildLabel =
      buildStatus === 'ready'
        ? 'F  BUILD READY'
        : buildStatus === 'too-close'
          ? 'F  TOO CLOSE TO REACTOR'
          : `F  MAX ${FACTORY_CONFIG.maxCount} REACTORS`;
    const buildColor =
      buildStatus === 'ready' ? PALETTE.xp : buildStatus === 'too-close' ? PALETTE.amber : PALETTE.muted;
    this.factoryBuildText.setText(buildLabel).setColor(cssColor(buildColor, 0.9));

    const stormTimer =
      state.stormPhase === 'waiting'
        ? `ION STORM ${formatCountdown(state.stormSecondsLeft)}`
        : state.stormPhase === 'closing'
          ? `ION STORM ${formatCountdown(state.stormSecondsLeft)}`
          : 'ION STORM FINAL';
    this.stormTimerText
      .setText(stormTimer)
      .setColor(cssColor(state.stormPhase === 'final' ? PALETTE.red : PALETTE.storm));

    if (state.stormInStorm) {
      this.stormStatusText
        .setText(`IN STORM  -${state.stormDps.toFixed(1)} HP/s`)
        .setColor(cssColor(PALETTE.red));
    } else {
      const stormNote =
        state.stormPhase === 'waiting'
          ? 'SAFE'
          : state.stormPhase === 'closing'
            ? 'STAY IN THE RING'
            : 'STAY NEAR CENTER';
      this.stormStatusText.setText(stormNote).setColor(cssColor(PALETTE.muted, 0.9));
    }

    this.creditsText.setText(`CREDITS ${String(Math.floor(state.credits)).padStart(4, '0')}`);
    this.unitXpText
      .setText(`UNIT EXP ${String(Math.floor(state.unitXp)).padStart(4, '0')}`)
      .setColor(state.unitXp > 0 ? cssColor(PALETTE.xp) : cssColor(PALETTE.dim, 0.8));
    const tankLine = supportLine('Q', 'MINI SHIP', state.tankStatus, state.tankCount, SUPPORT_CONFIG.tank, state.credits);
    this.tankText.setText(tankLine.text).setColor(cssColor(tankLine.color, tankLine.color === PALETTE.dim ? 0.85 : 1));
    const planeLine = supportLine(
      'R',
      'FIGHTER',
      state.planeStatus,
      state.planeCount,
      SUPPORT_CONFIG.plane,
      state.credits,
    );
    this.planeText
      .setText(planeLine.text)
      .setColor(cssColor(planeLine.color, planeLine.color === PALETTE.dim ? 0.85 : 1));

    this.killsText.setText(
      `ROUND ${state.round}  \u00b7  KILLS ${String(state.kills).padStart(2, '0')}  \u00b7  DEATHS ${state.roundDeaths}  \u00b7  K/D ${state.roundKd}`,
    );

    this.levelText.setText(`LV ${state.level}`);
    this.xpText.setText(`${Math.floor(state.xp)} / ${state.xpToNextLevel} XP`);
    this.xpText.setColor(
      cssColor(state.xp > state.xpToNextLevel * 0.85 ? PALETTE.xp : PALETTE.muted, 0.95),
    );
    this.drawXpBar(state.xpToNextLevel > 0 ? Phaser.Math.Clamp(state.xp / state.xpToNextLevel, 0, 1) : 0);

    if (state.phase === 'gameover' || state.phase === 'roundover') {
      this.hideUpgrades(false);
      this.showDeath(state);
    } else {
      this.hideDeath();
      this.syncUpgradeOverlay(state);
    }

    this.syncUnitPanel(state);
    this.syncCommandHint(state);
  }

  /** Track whether the pointer went down on the upgrade button of the unit card. */
  private handleUnitPointerDown(pointer: Phaser.Input.Pointer): void {
    this.unitButtonPressed = false;
    if (!this.showingUnitPanel) return;
    this.unitButtonPressed =
      pointer.x >= UNIT_BUTTON.left &&
      pointer.x <= UNIT_BUTTON.left + UNIT_BUTTON.width &&
      pointer.y >= UNIT_BUTTON.top &&
      pointer.y <= UNIT_BUTTON.top + UNIT_BUTTON.height;
  }

  private requestUnitUpgrade(): void {
    if (!this.showingUnitPanel) return;
    this.game.events.emit(UNIT_UPGRADE_EVENT);
  }

  /** Show the selected unit card and refresh its next-level stats and cost. */
  private syncUnitPanel(state: Readonly<GameState>): void {
    const kind = state.selectedUnitKind;
    const shouldShow =
      kind !== null && state.alive && state.phase === 'playing' && !this.showingUpgrades;

    if (!shouldShow || kind === null) {
      if (this.showingUnitPanel) {
        this.showingUnitPanel = false;
        this.unitKind = null;
        this.unitButtonEnabled = false;
        this.unitButtonHovered = false;
        this.unitButtonPressed = false;
        this.unitLayer.setVisible(false);
        if (this.unitButton.input) this.unitButton.input.enabled = false;
      }
      return;
    }

    const spec = SUPPORT_CONFIG[kind];
    const level = Phaser.Math.Clamp(Math.floor(state.selectedUnitLevel), 1, SUPPORT_CONFIG.maxLevel);
    const noun = kind === 'tank' ? 'MINI SHIP' : 'FIGHTER';
    const accent = kind === 'tank' ? PALETTE.amber : PALETTE.cyan;
    const cost = supportUpgradeCostAt(kind, level);
    const maxed = cost === null;
    const affordable = cost !== null && state.unitXp >= cost;
    const nextLevel = Math.min(level + 1, SUPPORT_CONFIG.maxLevel);

    if (this.unitKind !== kind) {
      this.unitButtonHovered = false;
      this.unitButtonPressed = false;
    }
    this.unitKind = kind;
    this.unitButtonEnabled = !maxed && affordable;

    this.unitKickerText.setText(`${noun} UPGRADE`).setColor(cssColor(accent));
    this.unitTitleText.setText(maxed ? `${noun}  LV ${level}  MAX` : `${noun}  LV ${level} \u2192 LV ${nextLevel}`);

    if (maxed) {
      this.unitStatsText.setText(
        `DMG ${supportDamageAt(kind, level)}   \u2022   HULL ${supportMaxHealthAt(kind, level)}`,
      );
      this.unitFireText
        .setText(`FIRE EVERY ${supportFireIntervalAt(kind, level)}ms   \u2022   RANGE ${spec.range}`)
        .setColor(cssColor(PALETTE.amber));
    } else {
      this.unitStatsText.setText(
        `DMG ${supportDamageAt(kind, level)} \u2192 ${supportDamageAt(kind, nextLevel)}   \u2022   HULL ${supportMaxHealthAt(kind, level)} \u2192 ${supportMaxHealthAt(kind, nextLevel)}`,
      );
      this.unitFireText
        .setText(`FIRE EVERY ${supportFireIntervalAt(kind, level)}ms \u2192 ${supportFireIntervalAt(kind, nextLevel)}ms`)
        .setColor(cssColor(PALETTE.muted));
    }

    if (maxed) {
      this.unitCostText.setText('MAX LEVEL REACHED FOR THIS UNIT').setColor(cssColor(PALETTE.amber));
    } else if (affordable) {
      this.unitCostText
        .setText(`COST ${cost} UNIT EXP   \u2022   YOU HAVE ${Math.floor(state.unitXp)}`)
        .setColor(cssColor(PALETTE.xp));
    } else {
      this.unitCostText
        .setText(`COST ${cost} UNIT EXP   \u2022   NEED ${Math.ceil(cost - state.unitXp)} MORE`)
        .setColor(cssColor(PALETTE.red));
    }

    this.unitButtonLabel
      .setText(maxed ? 'MAXED' : affordable ? 'UPGRADE' : 'NEED EXP')
      .setColor(cssColor(this.unitButtonEnabled ? PALETTE.bgDeep : PALETTE.muted));

    const panel = UNIT_UPGRADE_PANEL;
    const g = this.unitPanelGfx;
    g.clear();
    drawCard(g, panel.x, panel.y, panel.width, panel.height, 12, 0.94);
    g.lineStyle(1, accent, 0.45);
    g.strokeRoundedRect(panel.x + 0.5, panel.y + 0.5, panel.width - 1, panel.height - 1, 12);

    this.drawUnitButton();

    this.showingUnitPanel = true;
    this.unitLayer.setVisible(true);
    if (this.unitButton.input) this.unitButton.input.enabled = true;
  }

  private drawUnitButton(): void {
    const g = this.unitButtonGfx;
    const { width, height } = UNIT_BUTTON;
    const enabled = this.unitButtonEnabled;
    const base = enabled ? (this.unitButtonHovered ? 0x8af6f2 : PALETTE.cyan) : 0x1b2632;

    g.clear();
    g.fillStyle(base, 1);
    g.fillRoundedRect(-width / 2, -height / 2, width, height, 8);
  }

  private syncCommandHint(state: Readonly<GameState>): void {
    const show =
      state.commandMode &&
      state.alive &&
      state.phase === 'playing' &&
      !state.selectedUnitKind &&
      !this.showingUpgrades &&
      !this.showingDeath;
    this.commandHintLayer.setVisible(show);
  }

  private drawHealthBar(ratio: number): void {
    const g = this.healthGfx;
    const { x, y, width, height } = HEALTH_BAR;
    g.clear();
    g.fillStyle(0xffffff, 0.12);
    g.fillRoundedRect(x, y, width, height, height / 2);

    if (ratio > 0) {
      const color = ratio > 0.55 ? PALETTE.cyan : ratio > 0.28 ? PALETTE.amber : PALETTE.red;
      g.fillStyle(color, 1);
      g.fillRoundedRect(x, y, Math.max(height, width * ratio), height, height / 2);
    }
  }

  private drawShieldBar(ratio: number): void {
    const g = this.shieldGfx;
    const { x, y, width, height } = SHIELD_BAR;
    g.clear();
    g.fillStyle(0xffffff, 0.07);
    g.fillRoundedRect(x, y, width, height, height / 2);

    if (ratio > 0) {
      g.fillStyle(PALETTE.shield, 1);
      g.fillRoundedRect(x, y, Math.max(height, width * ratio), height, height / 2);
    }
  }

  private drawXpBar(ratio: number): void {
    const g = this.xpGfx;
    const { x, y, width, height } = EXP_BAR;
    g.clear();
    g.fillStyle(0xffffff, 0.1);
    g.fillRoundedRect(x, y, width, height, height / 2);

    if (ratio > 0) {
      g.fillStyle(PALETTE.xp, 0.95);
      g.fillRoundedRect(x, y, Math.max(height, width * ratio), height, height / 2);
    }
  }

  private drawUpgradeCard(card: UpgradeCard): void {
    const g = card.bg;
    const width = UPGRADE_CARD.width;
    const height = UPGRADE_CARD.height;
    const def = STAT_CONFIG[card.stat];
    const statLevel = gameState.statLevels[card.stat];
    const active = !card.maxed && card.hovered;

    g.clear();

    g.fillStyle(active ? UI_CARD_HOVER : UI_CARD, 0.98);
    g.fillRoundedRect(0, 0, width, height, 12);
    g.lineStyle(active ? 1.5 : 1, active ? PALETTE.xp : 0xffffff, active ? 0.9 : 0.08);
    g.strokeRoundedRect(0.75, 0.75, width - 1.5, height - 1.5, 12);

    // Number key chip.
    if (!card.maxed) {
      g.fillStyle(UI_KEY, 1);
      g.fillRoundedRect(15, 15, 24, 22, 5);
    }

    // One pip per upgrade level. Filled pips are the levels already bought.
    for (let i = 0; i < def.levels; i += 1) {
      const filled = i < statLevel;
      g.fillStyle(filled ? (card.maxed ? PALETTE.amber : PALETTE.xp) : 0xffffff, filled ? 1 : 0.12);
      g.fillRoundedRect(16 + i * 19, 143, 14, 6, 3);
    }
  }

  private refreshUpgradeCards(state: Readonly<GameState>): void {
    const left = state.pendingUpgrades;
    this.upgradeSubtitle.setText(
      state.tutorialOpen
        ? 'TUTORIAL  \u00b7  PICK ONE UPGRADE TO CONTINUE'
        : `LV ${state.level}   \u2022   ${left} UPGRADE${left === 1 ? '' : 'S'} LEFT   \u2022   CHOOSE A STAT`,
    );

    this.upgradeCards.forEach((card, index) => {
      const def = STAT_CONFIG[card.stat];
      const statLevel = state.statLevels[card.stat];
      const value = statValueAt(card.stat, statLevel);
      const next = statValueAt(card.stat, statLevel + 1);
      const maxed = statLevel >= def.levels;
      const unit = statUnit(card.stat);

      card.maxed = maxed;
      card.hovered = card.hovered && !maxed;

      card.nameText.setText(def.name).setColor(maxed ? cssColor(PALETTE.dim) : cssColor(PALETTE.white));
      card.descText.setText(def.description);
      card.levelText.setText(maxed ? 'MAXED' : `LV ${statLevel}/${def.levels}`);
      card.valueText.setText(
        maxed
          ? `${formatStatNumber(value)} ${unit}  MAX`
          : `${formatStatNumber(value)}  \u2192  ${formatStatNumber(next)} ${unit}`,
      );
      card.valueText.setColor(maxed ? cssColor(PALETTE.amber) : cssColor(PALETTE.white));
      card.keyText.setText(String(index + 1)).setVisible(!maxed);
      card.container.setAlpha(maxed ? 0.55 : 1);
      if (card.container.input) card.container.input.enabled = !maxed;

      this.drawUpgradeCard(card);
    });
  }

  private syncUpgradeOverlay(state: Readonly<GameState>): void {
    if (state.pendingUpgrades > 0) {
      this.refreshUpgradeCards(state);

      if (!this.showingUpgrades) {
        this.showingUpgrades = true;
        this.hintLayer.setVisible(false);

        // Show a normal cursor so the player can click a card.
        this.input.setDefaultCursor('default');

        this.tweens.killTweensOf(this.upgradeLayer);
        this.upgradeLayer.setVisible(true).setAlpha(0);
        this.tweens.add({
          targets: this.upgradeLayer,
          alpha: 1,
          duration: 180,
          ease: 'Quad.easeOut',
        });
      }
    } else if (this.showingUpgrades) {
      this.hideUpgrades(true);
    }
  }

  private hideUpgrades(restoreHint: boolean): void {
    if (!this.showingUpgrades) return;
    this.showingUpgrades = false;

    this.tweens.killTweensOf(this.upgradeLayer);
    this.upgradeLayer.setVisible(false).setAlpha(0);

    if (restoreHint) {
      this.hintLayer.setVisible(true);
      // GameScene hides the cursor during play.
      this.input.setDefaultCursor('none');
    }
  }

  private pickUpgrade(stat: PlayerStat): void {
    if (!this.showingUpgrades || gameState.pendingUpgrades <= 0) return;
    gameState.applyUpgrade(stat);
  }

  private handleUpgradeKey(event: KeyboardEvent): void {
    if (event.repeat) return;

    if (this.showingUpgrades) {
      const index = Number.parseInt(event.key, 10) - 1;
      if (!Number.isInteger(index) || index < 0 || index >= STAT_ORDER.length) return;
      this.pickUpgrade(STAT_ORDER[index]);
      return;
    }

    // Key 1 is a shortcut for the UPGRADE button on the unit card.
    if (this.showingUnitPanel && event.key === '1') {
      this.requestUnitUpgrade();
    }
  }

  private showDeath(state: Readonly<GameState>): void {
    if (this.showingDeath) return;
    this.showingDeath = true;

    this.hintLayer.setVisible(false);

    const survived = state.roundOutcome === 'survived';
    this.deathKicker
      .setText(`ROUND ${state.round} ${survived ? 'COMPLETE' : 'OVER'}`)
      .setColor(cssColor(survived ? PALETTE.cyan : PALETTE.red));
    this.deathTitle.setText(survived ? 'LAST SHIP STANDING' : 'SHIP DESTROYED');
    this.deathReason.setText(
      survived ? 'YOU SURVIVED THE ION STORM' : 'YOUR SHIP WAS DESTROYED',
    );
    this.deathScore.setText(formatScore(state.score));
    this.deathStats.setText(
      `KILLS ${String(state.kills).padStart(2, '0')}   \u2022   DEATHS ${state.roundDeaths}   \u2022   K/D ${state.roundKd}`,
    );
    this.deathCareer.setText(
      `CAREER K/D ${state.careerKd}   \u2022   KILLS ${state.careerKills}   \u2022   DEATHS ${state.careerDeaths}   \u2022   LV ${state.level}`,
    );
    this.deathNewBest.setVisible(state.score > this.bestAtRunStart && state.score > 0);

    this.drawRejoinButton(false);
    this.deathPrompt.setVisible(false).setAlpha(0);
    if (this.deathPrompt.input) this.deathPrompt.input.enabled = false;
    this.deathLayer.setVisible(true).setAlpha(0);

    this.tweens.add({
      targets: this.deathLayer,
      alpha: 1,
      duration: 350,
      ease: 'Quad.easeOut',
    });

    // Show REJOIN only after a short pause, so a held fire button or a fast
    // Space tap at the end of the round cannot skip the summary by accident.
    this.time.delayedCall(TIMING.deathPromptDelayMs, () => {
      this.deathPrompt.setVisible(true).setAlpha(0);
      if (this.deathPrompt.input) this.deathPrompt.input.enabled = true;
      this.tweens.add({
        targets: this.deathPrompt,
        alpha: 1,
        duration: 280,
        ease: 'Quad.easeOut',
        onComplete: () => {
          this.tweens.add({
            targets: this.deathPrompt,
            alpha: 0.86,
            duration: 650,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
          });
        },
      });
    });
  }

  private hideDeath(): void {
    this.tweens.killTweensOf(this.deathLayer);
    this.tweens.killTweensOf(this.deathPrompt);

    this.deathLayer.setVisible(false).setAlpha(0);
    this.deathPrompt.setVisible(false).setAlpha(0);
    if (this.deathPrompt.input) this.deathPrompt.input.enabled = false;
    this.drawRejoinButton(false);
    this.hintLayer.setVisible(!this.showingUpgrades);
    this.showingDeath = false;
  }
}
