import Phaser from 'phaser';
import {
  cssColor,
  ENEMY_CONFIG,
  EXP_CONFIG,
  FACTORY_CONFIG,
  FONTS,
  formatXpRate,
  PALETTE,
  PICKUP_CONFIG,
  PLAYER_CONFIG,
  SCORE_CONFIG,
  STORM_CONFIG,
  SUPPORT_CONFIG,
  TEXTURES,
  TUTORIAL_CONFIG,
  TIMING,
  UNIT_UPGRADE_PANEL,
  WORLD,
} from '../config';
import { Bullet } from '../entities/Bullet';
import { Enemy } from '../entities/Enemy';
import { Factory, type FactoryPrompt } from '../entities/Factory';
import { Player } from '../entities/Player';
import { SupportUnit, type SupportKind } from '../entities/SupportUnit';
import {
  gameState,
  ROUND_REJOIN_EVENT,
  UNIT_UPGRADE_EVENT,
  xpForLevel,
  type FactoryBuildStatus,
  type GameState,
  type StormPhase,
  type SupportStatus,
} from '../GameState';
import { buildWorld, clampToArena, distanceFromArenaCenter, getEnemySpawnZones, isInsideArena } from '../world';

const TAU = Math.PI * 2;
/** Longest E press that counts as a factory tap instead of a tank command. */
const FACTORY_TAP_MAX_MS = 250;

type TutorialStepId =
  | 'move'
  | 'shoot'
  | 'levelUp'
  | 'factory'
  | 'factoryUpgrade'
  | 'buyTank'
  | 'commandTank'
  | 'bot';

interface TutorialStep {
  id: TutorialStepId;
  title: string;
  text: string;
}

interface TutorialTarget {
  x: number;
  y: number;
  radius: number;
  health: number;
  maxHealth: number;
  body: Phaser.GameObjects.Image;
  ring: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
  defeated: boolean;
}

/** The guided start in the sandbox. One rule per step, ending with one bot. */
const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'move',
    title: 'MOVE',
    text: 'Move with W A S D. The mouse only aims. Fly your spaceship a short distance.',
  },
  {
    id: 'shoot',
    title: 'AIM AND FIRE',
    text: 'Aim with the mouse. Hold left click or Space to fire. Destroy the practice drone for credits.',
  },
  {
    id: 'levelUp',
    title: 'COLLECT EXP',
    text: 'Green energy orbs give EXP. Collect 50 XP to reach level 2, then pick one upgrade card with a click or 1-6.',
  },
  {
    id: 'factory',
    title: 'BUILD A REACTOR',
    text: 'Press F to build a reactor under your ship. It makes fresh EXP orbs over time.',
  },
  {
    id: 'factoryUpgrade',
    title: 'UPGRADE REACTOR',
    text: 'Fly close to the reactor and tap E (a short press) to upgrade it. A reactor can only match your level.',
  },
  {
    id: 'buyTank',
    title: 'BUY A MINI SHIP',
    text: 'Credits buy escort ships. Press Q to buy a mini ship for 100 CR. R buys a fighter for 200 CR.',
  },
  {
    id: 'commandTank',
    title: 'COMMAND YOUR ESCORTS',
    text: 'Hold E and aim: your escorts drive to the cursor. Release E: they hold position. Press T to switch AUTO / HOLD.',
  },
  {
    id: 'bot',
    title: 'DEFEAT THE RAIDER',
    text: 'The raider chases you and fires red shots. Keep moving to dodge. Aim at it, hold fire to break its hull, then collect its XP orbs.',
  },
];

interface Pickup {
  image: Phaser.GameObjects.Image;
  x: number;
  y: number;
  active: boolean;
  respawnAtMs: number;
}

interface XpOrb {
  image: Phaser.GameObjects.Image;
  x: number;
  y: number;
  value: number;
  /** Scatter speed for orbs that burst out of a destroyed enemy. */
  vx: number;
  vy: number;
  /** True while this orb counts toward the world orb limit. */
  fromWorld: boolean;
  /** Factory orbs fly straight to the copter from any distance. */
  homing: boolean;
  magnet: boolean;
  phase: number;
  baseScale: number;
}

/**
 * The main gameplay scene: one arena, one player, a handful of enemy copters.
 *
 * Flow:
 *  - create(): builds the world, player, enemies, pickups and input
 *  - update(): reads input, moves everything, resolves hits
 *  - restartRun(): stops the HUD scene and restarts this scene for a new run
 *
 * HudScene is a separate overlay scene. It listens to gameState and never
 * changes gameplay.
 */
export class GameScene extends Phaser.Scene {
  private player!: Player;
  private enemies: Enemy[] = [];
  private playerBullets: Bullet[] = [];
  private enemyBullets: Bullet[] = [];
  private pickups: Pickup[] = [];
  private xpOrbs: XpOrb[] = [];
  private factories: Factory[] = [];
  private supportUnits: SupportUnit[] = [];
  private worldOrbCount = 0;
  private nextOrbSpawnAtMs = 0;

  private stormGfx!: Phaser.GameObjects.Graphics;
  private stormElapsedMs = 0;
  private stormRadius: number = WORLD.radius;
  /** Time spent in the storm without a break, in milliseconds. */
  private stormExposureMs = 0;
  private stormDamageAccMs = 0;

  private spaceKey!: Phaser.Input.Keyboard.Key;
  private enterKey!: Phaser.Input.Keyboard.Key;
  private upKey!: Phaser.Input.Keyboard.Key;
  private leftKey!: Phaser.Input.Keyboard.Key;
  private downKey!: Phaser.Input.Keyboard.Key;
  private rightKey!: Phaser.Input.Keyboard.Key;
  private upgradeKey!: Phaser.Input.Keyboard.Key;
  private buildKey!: Phaser.Input.Keyboard.Key;
  private tankKey!: Phaser.Input.Keyboard.Key;
  private planeKey!: Phaser.Input.Keyboard.Key;
  private toggleKey!: Phaser.Input.Keyboard.Key;
  private reticle!: Phaser.GameObjects.Image;
  private buildCue!: Phaser.GameObjects.Text;
  private readonly aimPoint = new Phaser.Math.Vector2();

  private nextFireAtMs = 0;
  private deathAtMs = 0;
  private restarting = false;
  private planeReadyAnnounced = false;
  private killCombo = 0;
  private lastKillAtMs = Number.NEGATIVE_INFINITY;
  private commandActive = false;
  private commandHeldMs = 0;
  private commandClicked = false;
  private selectedUnit: SupportUnit | null = null;
  private unsubscribeState?: () => void;

  // Guided start sandbox.
  private tutorialActive = true;
  private tutorialStepIndex = 0;
  private tutorialStartX: number = WORLD.centerX;
  private tutorialStartY: number = WORLD.centerY;
  private tutorialOrbsSpawned = false;
  private tutorialTarget: TutorialTarget | null = null;
  private tutorialTargetDown = false;
  private tutorialBot: Enemy | null = null;
  private tutorialBotDefeated = false;
  private tutorialBoundary: Phaser.GameObjects.Graphics | null = null;
  private tutorialBoundaryLabel: Phaser.GameObjects.Text | null = null;

  constructor() {
    super('GameScene');
  }

  create(): void {
    this.enemies = [];
    this.playerBullets = [];
    this.enemyBullets = [];
    this.pickups = [];
    this.xpOrbs = [];
    this.factories = [];
    this.supportUnits = [];
    this.worldOrbCount = 0;
    this.nextOrbSpawnAtMs = 0;
    this.stormElapsedMs = 0;
    this.stormRadius = WORLD.radius;
    this.stormExposureMs = 0;
    this.stormDamageAccMs = 0;
    this.nextFireAtMs = 0;
    this.deathAtMs = 0;
    this.restarting = false;
    this.planeReadyAnnounced = false;
    this.killCombo = 0;
    this.lastKillAtMs = Number.NEGATIVE_INFINITY;
    this.commandActive = false;
    this.commandHeldMs = 0;
    this.commandClicked = false;
    this.selectedUnit = null;
    this.tutorialActive = true;
    this.tutorialStepIndex = 0;
    this.tutorialStartX = WORLD.centerX;
    this.tutorialStartY = WORLD.centerY;
    this.tutorialOrbsSpawned = false;
    this.tutorialTarget = null;
    this.tutorialTargetDown = false;
    this.tutorialBot = null;
    this.tutorialBotDefeated = false;
    this.tutorialBoundary = null;
    this.tutorialBoundaryLabel = null;

    gameState.startRun();

    this.cameras.main.setBackgroundColor(PALETTE.bgDeep);
    this.cameras.main.setBounds(0, 0, WORLD.width, WORLD.height);

    buildWorld(this);

    // The storm is drawn over the arena, outside the safe ring.
    this.stormGfx = this.add.graphics().setDepth(35);

    // The player starts on the central orbital dock.
    this.player = new Player(this, WORLD.width / 2, WORLD.height / 2);
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);

    this.createPickups();

    // The round starts in a small training zone around the dock. Normal
    // raiders, world orbs and the ion storm stay off until the steps are done.
    this.tutorialBoundary = this.add.graphics().setDepth(6);
    this.drawTutorialBoundary();
    this.tutorialBoundaryLabel = this.add
      .text(
        WORLD.centerX,
        WORLD.centerY + TUTORIAL_CONFIG.sandboxRadius + 26,
        'TRAINING ZONE',
        {
          fontFamily: FONTS.mono,
          fontSize: '11px',
          fontStyle: 'bold',
          color: cssColor(PALETTE.cyan),
          stroke: '#03101a',
          strokeThickness: 4,
        },
      )
      .setOrigin(0.5)
      .setAlpha(0.65)
      .setDepth(6);

    this.reticle = this.add
      .image(this.scale.width / 2, this.scale.height / 2, TEXTURES.reticle)
      .setScrollFactor(0)
      .setDepth(1000)
      .setBlendMode(Phaser.BlendModes.ADD);

    // Small note under the copter that says when a factory can be built.
    this.buildCue = this.add
      .text(this.player.x, this.player.y + 62, '', {
        fontFamily: FONTS.mono,
        fontSize: '11px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.xp),
        stroke: '#03101a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(41);

    const keyboard = this.input.keyboard!;
    this.spaceKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.enterKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER);
    this.upKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W);
    this.leftKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.downKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S);
    this.rightKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);
    this.upgradeKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.buildKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.F);
    this.tankKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Q);
    this.planeKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R);
    this.toggleKey = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.T);
    this.input.setDefaultCursor('none');
    this.input.on('pointerdown', this.handlePointerDown, this);
    this.game.events.on(UNIT_UPGRADE_EVENT, this.handleUnitUpgradeRequest, this);
    this.game.events.on(ROUND_REJOIN_EVENT, this.handleRejoinRequest, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);

    // Small grace period so a click that launched the game cannot fire by accident.
    this.nextFireAtMs = this.time.now + PLAYER_CONFIG.startGraceMs;

    // Pause and resume the arena while the HUD upgrade picker is open.
    this.unsubscribeState = gameState.subscribe((state) => this.handleStateChange(state));

    this.scene.launch('HudScene');
    this.scene.bringToTop('HudScene');
    this.cameras.main.fadeIn(TIMING.runFadeInMs, 5, 11, 20);
  }

  update(_time: number, delta: number): void {
    // Clamp dt so a paused tab does not teleport objects across the map.
    const dtSec = Math.min(delta, 50) / 1000;
    const nowMs = this.time.now;

    // The HUD upgrade picker holds the arena still.
    if (gameState.pendingUpgrades > 0) return;

    if (!gameState.alive) {
      // Enemy ships keep wandering after the ship falls. The win screen is frozen.
      if (gameState.phase === 'gameover') this.updateEnemies(nowMs, dtSec);

      const rejoinByKey =
        Phaser.Input.Keyboard.JustDown(this.spaceKey) ||
        Phaser.Input.Keyboard.JustDown(this.enterKey);
      if (
        !this.restarting &&
        nowMs - this.deathAtMs >= TIMING.deathPromptDelayMs &&
        rejoinByKey
      ) {
        this.restartRun();
      }
      return;
    }

    const pointer = this.input.activePointer;
    this.updateAimPoint(pointer);

    // WASD is the only way to move. The mouse only aims and fires.
    const moveX = (this.rightKey.isDown ? 1 : 0) - (this.leftKey.isDown ? 1 : 0);
    const moveY = (this.downKey.isDown ? 1 : 0) - (this.upKey.isDown ? 1 : 0);

    this.player.updateFlight(
      dtSec,
      nowMs,
      this.aimPoint.x,
      this.aimPoint.y,
      moveX,
      moveY,
      gameState.statValue('speed'),
    );
    if (this.tutorialActive) this.constrainToSandbox(this.player, PLAYER_CONFIG.radius + 6);

    // Holding E is command mode: no shooting, escort ships MOVE to the cursor, a click
    // on a unit opens its upgrade card, and release puts every escort ship in HOLD.
    // A short tap still upgrades a factory and leaves unit orders alone.
    const commandMode = this.updateCommandMode(dtSec);

    // A click fires one shot right away (see handlePointerDown). Holding the
    // left mouse button, or Space, keeps firing in the aim direction.
    if (!commandMode && (pointer.leftButtonDown() || this.spaceKey.isDown)) {
      this.tryFire(nowMs);
    }

    // F builds a factory under the copter.
    if (Phaser.Input.Keyboard.JustDown(this.buildKey)) this.tryBuildFactory();
    // Q buys a tank and R buys a plane when credits and unit slots allow it.
    if (Phaser.Input.Keyboard.JustDown(this.tankKey)) this.tryBuySupport('tank');
    if (Phaser.Input.Keyboard.JustDown(this.planeKey)) this.tryBuySupport('plane');
    // T switches every escort ship between AUTO and HOLD.
    if (!commandMode && Phaser.Input.Keyboard.JustDown(this.toggleKey)) this.toggleEscortOrders();

    this.updateReticle(dtSec);
    this.updatePlayerBullets(nowMs, dtSec);
    this.updateEnemies(nowMs, dtSec);
    this.updateEnemyBullets(nowMs, dtSec);
    this.updatePickups(nowMs);
    gameState.tick(nowMs, dtSec);
    this.updateFactories(nowMs, dtSec);
    this.updateSupportUnits(nowMs, dtSec);
    this.updateXpOrbs(nowMs, dtSec);
    if (!this.tutorialActive) this.updateStorm(nowMs, dtSec);
    if (this.tutorialActive) this.updateTutorial();
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    if (pointer.button !== 0 || gameState.pendingUpgrades > 0) return;

    // Clicks on the open unit card belong to the HUD upgrade button, with or
    // without E held. They never fire a shot.
    if (this.selectedUnit && this.isPointerOverUnitPanel(pointer)) return;

    if (gameState.alive) {
      this.updateAimPoint(pointer);

      if (this.commandActive || this.upgradeKey.isDown) {
        // While E is held, clicks pick a unit to upgrade and never fire.
        this.handleCommandClick(pointer);
        return;
      }

      // A click outside the card closes it and fires one shot. Holding the
      // button repeats shots through update().
      if (this.selectedUnit) this.setSelectedUnit(null);
      this.tryFire(this.time.now);
    } else if (!this.restarting && this.time.now - this.deathAtMs >= TIMING.deathPromptDelayMs) {
      this.restartRun();
    }
  }

  private isPointerOverUnitPanel(pointer: Phaser.Input.Pointer): boolean {
    const panel = UNIT_UPGRADE_PANEL;
    return (
      pointer.x >= panel.x &&
      pointer.x <= panel.x + panel.width &&
      pointer.y >= panel.y &&
      pointer.y <= panel.y + panel.height
    );
  }

  /** Track the E key. Returns true while command mode is active. */
  private updateCommandMode(dtSec: number): boolean {
    if (this.upgradeKey.isDown) {
      if (!this.commandActive) {
        this.commandActive = true;
        this.commandHeldMs = 0;
        this.commandClicked = false;
        gameState.setCommandMode(true);
      }
      this.commandHeldMs += dtSec * 1000;
      // A quick tap only upgrades a factory. Once E is held, escort ships
      // (mini ships and fighters) switch to MOVE and drive to the cursor point.
      // An open unit card pauses commands so the unit stays put while the card is used.
      if (this.commandHeldMs > FACTORY_TAP_MAX_MS && !this.selectedUnit) this.moveEscortsToCursor();
      return true;
    }

    if (this.commandActive) {
      this.commandActive = false;
      gameState.setCommandMode(false);
      const tapped = this.commandHeldMs <= FACTORY_TAP_MAX_MS && !this.commandClicked && !this.selectedUnit;
      if (tapped) {
        this.tryUpgradeFactory();
      } else {
        // Releasing E after a command makes every escort ship HOLD its assigned point.
        // An open unit card stays open so its UPGRADE button works after E is released.
        this.holdEscorts();
      }
    }
    return false;
  }

  /** While E is held, give every escort ship a MOVE order toward the cursor. */
  private moveEscortsToCursor(): void {
    for (const unit of this.supportUnits) {
      unit.orderMoveTo(this.aimPoint.x, this.aimPoint.y);
    }
  }

  /** Releasing E after a command switches every escort ship to HOLD. */
  private holdEscorts(): void {
    for (const unit of this.supportUnits) {
      unit.orderHold();
    }
  }

  /** T switches every escort ship between AUTO (bot AI) and HOLD at its current spot. */
  private toggleEscortOrders(): void {
    const escorts = this.supportUnits;
    if (escorts.length === 0) {
      this.spawnFloatingText(this.player.x, this.player.y - 38, 'NO ESCORT SHIPS TO COMMAND', PALETTE.amber, '15px');
      return;
    }

    const anyOrdered = escorts.some((unit) => unit.commandState !== 'auto');
    for (const unit of escorts) {
      if (anyOrdered) unit.orderAuto();
      else unit.orderHoldHere();
    }
    this.spawnFloatingText(
      this.player.x,
      this.player.y - 38,
      anyOrdered ? 'ESCORT SHIPS: AUTO' : 'ESCORT SHIPS: HOLD',
      anyOrdered ? PALETTE.cyanBright : PALETTE.amber,
      '15px',
    );
  }

  /** A left click while E is held: pick a unit for upgrade, or clear the pick. */
  private handleCommandClick(_pointer: Phaser.Input.Pointer): void {
    this.commandClicked = true;

    let chosen: SupportUnit | null = null;
    let bestDistanceSq = Number.POSITIVE_INFINITY;
    for (const unit of this.supportUnits) {
      const dx = unit.x - this.aimPoint.x;
      const dy = unit.y - this.aimPoint.y;
      const distanceSq = dx * dx + dy * dy;
      const hitRadius = unit.collisionRadius + 30;
      if (distanceSq <= hitRadius * hitRadius && distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        chosen = unit;
      }
    }

    // Clicking the same unit again, or clicking empty ground, closes the card.
    this.setSelectedUnit(chosen === this.selectedUnit ? null : chosen);
  }

  private setSelectedUnit(unit: SupportUnit | null): void {
    if (this.selectedUnit !== unit) {
      this.selectedUnit?.setSelected(false);
      this.selectedUnit = unit;
      this.selectedUnit?.setSelected(true);
    }
    gameState.syncSelectedUnit(unit ? unit.kind : null, unit ? unit.level : 1);
  }

  /** HUD upgrade button: spend UNIT EXP to raise the selected unit's level. */
  private handleUnitUpgradeRequest(): void {
    const unit = this.selectedUnit;
    if (!unit || !gameState.alive) return;

    const noun = unit.kind === 'tank' ? 'MINI SHIP' : 'FIGHTER';
    const cost = unit.upgradeCost;
    if (cost === null) {
      this.spawnFloatingText(unit.x, unit.y - 46, `${noun} MAX LEVEL`, PALETTE.amber, '15px');
      return;
    }

    if (gameState.unitXp < cost) {
      const missing = Math.ceil(cost - gameState.unitXp);
      this.spawnFloatingText(unit.x, unit.y - 46, `NEED ${missing} MORE UNIT EXP`, PALETTE.red, '15px');
      return;
    }

    if (!gameState.spendUnitXp(cost)) return;
    if (!unit.applyUpgrade()) return;

    this.spawnRing(unit.x, unit.y, PALETTE.amber, 1.9);
    this.spawnRing(unit.x, unit.y, PALETTE.cyan, 1.2);
    this.spawnFloatingText(unit.x, unit.y - 48, `${noun} UPGRADED  LV ${unit.level}`, PALETTE.amber, '17px');
    gameState.syncSelectedUnit(unit.kind, unit.level);
  }

  private updateAimPoint(pointer: Phaser.Input.Pointer): void {
    const worldPoint = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    this.aimPoint.set(worldPoint.x, worldPoint.y);
  }

  private updateReticle(dtSec: number): void {
    const pointer = this.input.activePointer;
    this.reticle.setPosition(pointer.x, pointer.y);
    this.reticle.rotation += dtSec * 0.9;
    if (this.commandActive) {
      this.reticle.setTint(PALETTE.amber);
    } else {
      this.reticle.clearTint();
    }
  }

  private tryFire(nowMs: number): void {
    if (
      !gameState.alive ||
      gameState.pendingUpgrades > 0 ||
      this.commandActive ||
      this.upgradeKey.isDown ||
      nowMs < this.nextFireAtMs
    ) {
      return;
    }

    this.nextFireAtMs = nowMs + gameState.statValue('reload');

    // Bullets always leave along the current aim line, toward the pointer.
    const angle = Math.atan2(this.aimPoint.y - this.player.y, this.aimPoint.x - this.player.x);
    const muzzle = this.player.getNosePosition(angle);

    this.spawnBullet(this.playerBullets, muzzle.x, muzzle.y, angle, true);

    const flash = this.add
      .image(muzzle.x, muzzle.y, TEXTURES.spark)
      .setTint(PALETTE.cyanBright)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(32)
      .setScale(1.3);
    this.tweens.add({
      targets: flash,
      scale: 2.2,
      alpha: 0,
      duration: 90,
      ease: 'Quad.easeOut',
      onComplete: () => flash.destroy(),
    });
  }

  // -------------------------------------------------------------------------
  // Bullets and combat
  // -------------------------------------------------------------------------

  private spawnBullet(
    list: Bullet[],
    x: number,
    y: number,
    angle: number,
    fromPlayer: boolean,
  ): void {
    if (fromPlayer) {
      list.push(
        new Bullet(this, x, y, angle, {
          texture: TEXTURES.bulletPlayer,
          speed: gameState.statValue('bulletSpeed'),
          damage: gameState.statValue('damage'),
          radius: PLAYER_CONFIG.bulletRadius,
          lifeMs: PLAYER_CONFIG.bulletLifeMs,
          fromPlayer: true,
        }),
      );
    } else {
      list.push(
        new Bullet(this, x, y, angle, {
          texture: TEXTURES.bulletEnemy,
          speed: ENEMY_CONFIG.bulletSpeed,
          damage: ENEMY_CONFIG.bulletDamage,
          radius: ENEMY_CONFIG.bulletRadius,
          lifeMs: ENEMY_CONFIG.bulletLifeMs,
          fromPlayer: false,
        }),
      );
    }
  }

  private updatePlayerBullets(nowMs: number, dtSec: number): void {
    for (let i = this.playerBullets.length - 1; i >= 0; i -= 1) {
      const bullet = this.playerBullets[i];
      bullet.update(dtSec);

      if (bullet.dead) {
        bullet.destroy();
        this.playerBullets.splice(i, 1);
        continue;
      }

      let hitEnemy = false;
      for (const enemy of this.enemies) {
        const hitRadius = enemy.collisionRadius + bullet.radius;

        if (this.bulletTouchesCircle(bullet, enemy.x, enemy.y, hitRadius)) {
          const hitX = bullet.x;
          const hitY = bullet.y;
          const damage = bullet.damage;

          bullet.destroy();
          this.playerBullets.splice(i, 1);
          this.hitEnemy(enemy, damage, hitX, hitY, nowMs);
          hitEnemy = true;
          break;
        }
      }
      if (hitEnemy) continue;

      // Practice target in the tutorial sandbox takes hits from player bullets.
      const target = this.tutorialTarget;
      if (target && !target.defeated) {
        const targetHitRadius = target.radius + bullet.radius;
        if (this.bulletTouchesCircle(bullet, target.x, target.y, targetHitRadius)) {
          const hitX = bullet.x;
          const hitY = bullet.y;
          const damage = bullet.damage;

          bullet.destroy();
          this.playerBullets.splice(i, 1);
          this.hitTutorialTarget(damage, hitX, hitY);
          continue;
        }
      }
    }
  }

  private hitEnemy(enemy: Enemy, damage: number, hitX: number, hitY: number, nowMs: number): void {
    this.spawnSpark(hitX, hitY, PALETTE.cyanBright);

    if (enemy.takeDamage(damage, nowMs)) {
      this.killEnemy(enemy);
    }
  }

  private killEnemy(enemy: Enemy): void {
    const index = this.enemies.indexOf(enemy);
    if (index === -1) return;

    this.enemies.splice(index, 1);

    const x = enemy.x;
    const y = enemy.y;
    const rotation = enemy.rotation;
    const bounty = enemy.bountyXp;
    const isTutorialBot = enemy === this.tutorialBot;
    if (isTutorialBot) {
      this.tutorialBot = null;
      this.tutorialBotDefeated = true;
    }
    enemy.destroy();

    // Combo tracking uses the game clock so pause time does not count.
    const now = this.stormElapsedMs;
    if (now - this.lastKillAtMs <= 1600) this.killCombo += 1;
    else this.killCombo = 1;
    this.lastKillAtMs = now;

    this.spawnKillEffect(x, y, rotation);
    gameState.addKill(SCORE_CONFIG.enemyKill);
    this.spawnKillScore(x, y, SCORE_CONFIG.enemyKill);
    if (this.killCombo >= 2) {
      const text =
        this.killCombo >= 4
          ? `x${this.killCombo} COMBO!`
          : this.killCombo === 3
            ? 'TRIPLE KILL!'
            : 'DOUBLE KILL!';
      this.spawnFloatingText(x, y - 54, text, PALETTE.amber, this.killCombo >= 4 ? '18px' : '15px');
    }
    this.dropBountyOrbs(x, y, bounty);

    // Keep the arena populated. The tutorial bot does not respawn and normal
    // enemies stay off until the tutorial is complete.
    if (!isTutorialBot) {
      this.time.delayedCall(ENEMY_CONFIG.respawnMs, () => {
        if (gameState.phase === 'playing' && !this.tutorialActive) this.spawnEnemy();
      });
    }
  }

  private updateEnemyBullets(nowMs: number, dtSec: number): void {
    for (let i = this.enemyBullets.length - 1; i >= 0; i -= 1) {
      const bullet = this.enemyBullets[i];
      bullet.update(dtSec);

      if (bullet.dead) {
        bullet.destroy();
        this.enemyBullets.splice(i, 1);
        continue;
      }

      if (!gameState.alive) continue;

      const hitRadius = PLAYER_CONFIG.radius + bullet.radius;

      if (this.bulletTouchesCircle(bullet, this.player.x, this.player.y, hitRadius)) {
        const damage = bullet.damage;
        bullet.destroy();
        this.enemyBullets.splice(i, 1);
        this.damagePlayer(damage, nowMs);

        // handlePlayerDeath() already cleared every remaining enemy bullet.
        if (!gameState.alive) return;
        continue;
      }

      // Enemy fire also hurts factories that it hits.
      for (const factory of this.factories) {
        const factoryHitRadius = factory.collisionRadius + bullet.radius;
        if (!this.bulletTouchesCircle(bullet, factory.x, factory.y, factoryHitRadius)) continue;

        const damage = bullet.damage;
        const hitX = bullet.x;
        const hitY = bullet.y;
        bullet.destroy();
        this.enemyBullets.splice(i, 1);
        this.damageFactory(factory, damage, hitX, hitY, nowMs);
        break;
      }

      // Enemy fire can also hit friendly tanks and planes.
      for (const unit of this.supportUnits) {
        const unitHitRadius = unit.collisionRadius + bullet.radius;
        if (!this.bulletTouchesCircle(bullet, unit.x, unit.y, unitHitRadius)) continue;

        const damage = bullet.damage;
        const hitX = bullet.x;
        const hitY = bullet.y;
        bullet.destroy();
        this.enemyBullets.splice(i, 1);
        this.damageSupportUnit(unit, damage, hitX, hitY, nowMs);
        break;
      }
    }
  }

  private damagePlayer(amount: number, nowMs: number, source: 'bullet' | 'storm' = 'bullet'): void {
    if (!gameState.alive) return;

    const fromStorm = source === 'storm';
    const shieldBefore = gameState.shield;
    gameState.damage(amount, nowMs);
    const absorbed = shieldBefore - gameState.shield;

    this.player.flashHit(nowMs);
    this.cameras.main.shake(fromStorm ? 60 : 100, fromStorm ? 0.0025 : 0.0045);
    this.spawnSpark(
      this.player.x,
      this.player.y,
      absorbed > 0 ? PALETTE.shieldBright : fromStorm ? PALETTE.stormBright : PALETTE.cyanBright,
    );
    if (absorbed > 0) {
      this.spawnRing(this.player.x, this.player.y, PALETTE.shield, 0.7);
    }

    if (!gameState.alive) {
      this.handlePlayerDeath();
    }
  }

  private handlePlayerDeath(): void {
    this.deathAtMs = this.time.now;

    const x = this.player.x;
    const y = this.player.y;

    this.player.setVisible(false);
    this.player.setActive(false);
    this.reticle.setVisible(false);
    this.buildCue.setVisible(false);
    for (const factory of this.factories) factory.setPrompt(null);

    this.clearBullets(this.playerBullets);
    this.clearBullets(this.enemyBullets);

    this.spawnExplosion(x, y, PALETTE.cyan, true, PALETTE.orange);
    this.cameras.main.shake(420, 0.012);
    this.cameras.main.stopFollow();

    this.commandActive = false;
    this.commandClicked = false;
    this.setSelectedUnit(null);

    this.input.setDefaultCursor('pointer');
    gameState.endRun();
  }

  /** End the round as a win: the ship outlasted the ion storm. */
  private handleRoundSurvived(): void {
    if (gameState.phase !== 'playing') return;

    this.deathAtMs = this.time.now;
    this.reticle.setVisible(false);
    this.buildCue.setVisible(false);
    for (const factory of this.factories) factory.setPrompt(null);
    this.clearBullets(this.playerBullets);
    this.clearBullets(this.enemyBullets);

    this.commandActive = false;
    this.commandClicked = false;
    this.setSelectedUnit(null);

    this.input.setDefaultCursor('pointer');
    this.spawnRing(this.player.x, this.player.y, PALETTE.cyan, 2.2);
    gameState.finishRoundSurvived();
  }

  private clearBullets(list: Bullet[]): void {
    for (const bullet of list) bullet.destroy();
    list.length = 0;
  }

  /**
   * Swept circle check: test the whole line a bullet crossed this frame, not
   * only its end point. Fast bullets cannot tunnel through a target on a slow frame.
   */
  private bulletTouchesCircle(bullet: Bullet, centerX: number, centerY: number, radius: number): boolean {
    const segmentX = bullet.x - bullet.previousX;
    const segmentY = bullet.y - bullet.previousY;
    const segmentLengthSq = segmentX * segmentX + segmentY * segmentY;

    let t = 0;
    if (segmentLengthSq > 0) {
      t = ((centerX - bullet.previousX) * segmentX + (centerY - bullet.previousY) * segmentY) / segmentLengthSq;
      t = Phaser.Math.Clamp(t, 0, 1);
    }

    const closestX = bullet.previousX + segmentX * t;
    const closestY = bullet.previousY + segmentY * t;
    const dx = centerX - closestX;
    const dy = centerY - closestY;

    return dx * dx + dy * dy <= radius * radius;
  }

  // -------------------------------------------------------------------------
  // Enemies
  // -------------------------------------------------------------------------

  private updateEnemies(nowMs: number, dtSec: number): void {
    for (const enemy of this.enemies) {
      enemy.update(dtSec, nowMs, this.pickEnemyTarget(enemy));
      if (this.tutorialActive && enemy === this.tutorialBot) {
        this.constrainToSandbox(enemy, ENEMY_CONFIG.radius + 14);
      }
    }
  }

  /** Enemies go for the closest target: the player or a living factory. */
  private pickEnemyTarget(enemy: Enemy): { x: number; y: number; alive: boolean } {
    if (!gameState.alive) {
      return { x: this.player.x, y: this.player.y, alive: false };
    }

    // The tutorial bot always trains its guns on the player, not on buildings.
    if (this.tutorialActive && enemy === this.tutorialBot) {
      return { x: this.player.x, y: this.player.y, alive: true };
    }

    let targetX = this.player.x;
    let targetY = this.player.y;
    let bestDistanceSq = Phaser.Math.Distance.Squared(enemy.x, enemy.y, targetX, targetY);

    for (const factory of this.factories) {
      const distanceSq = Phaser.Math.Distance.Squared(enemy.x, enemy.y, factory.x, factory.y);
      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        targetX = factory.x;
        targetY = factory.y;
      }
    }

    return { x: targetX, y: targetY, alive: true };
  }

  private spawnEnemy(): void {
    const point = this.findEnemySpawnPoint();
    if (!point) return;

    const bountyXp = ENEMY_CONFIG.bountyBaseXp + ENEMY_CONFIG.bountyPerLevelXp * Math.max(0, gameState.level - 1);
    const enemy = new Enemy(
      this,
      point.x,
      point.y,
      {
        onFire: (x, y, angle) => this.spawnBullet(this.enemyBullets, x, y, angle, false),
      },
      bountyXp,
    );

    this.enemies.push(enemy);
    this.spawnRing(point.x, point.y, PALETTE.orange, 0.65);
  }

  private findEnemySpawnPoint(): { x: number; y: number } | null {
    const margin = ENEMY_CONFIG.spawnMargin;

    // Zones sit close to the center on the full map. As the storm shrinks, the
    // zone ring and zone size shrink with it, so fights stay inside the safe ring.
    const baseRing = WORLD.radius * ENEMY_CONFIG.spawnZoneRing;
    const zoneRing = Math.min(baseRing, Math.max(1, this.stormRadius * 0.62));
    const zoneRadius = Math.min(ENEMY_CONFIG.spawnZoneRadius, this.stormRadius * 0.35);
    const playerClearance = Math.min(ENEMY_CONFIG.spawnZonePlayerClearance, Math.max(60, zoneRing * 0.45));
    const minPlayerDistance = Math.min(
      ENEMY_CONFIG.spawnMinDistanceFromPlayer,
      Math.max(120, this.stormRadius * 0.5),
    );
    const minEnemyDistance = Math.min(
      ENEMY_CONFIG.spawnMinDistanceFromEnemy,
      Math.max(80, this.stormRadius * 0.4),
    );

    const isClear = (x: number, y: number): boolean => {
      if (!isInsideArena(x, y, margin)) return false;
      if (Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y) < minPlayerDistance) {
        return false;
      }
      for (const other of this.enemies) {
        if (Phaser.Math.Distance.Between(x, y, other.x, other.y) < minEnemyDistance) return false;
      }
      return true;
    };

    // Skip zones that still hold an enemy, or that the player is standing in.
    const exclusionRadius = Math.min(ENEMY_CONFIG.spawnZoneExclusionRadius, Math.max(70, zoneRing * 0.9));
    const zones = getEnemySpawnZones(zoneRing).filter((zone) => {
      if (Phaser.Math.Distance.Between(zone.x, zone.y, this.player.x, this.player.y) < playerClearance) {
        return false;
      }
      return !this.enemies.some(
        (other) =>
          Phaser.Math.Distance.Between(zone.x, zone.y, other.x, other.y) < exclusionRadius,
      );
    });
    Phaser.Utils.Array.Shuffle(zones);

    for (const zone of zones) {
      for (let attempt = 0; attempt < 24; attempt += 1) {
        const angle = Math.random() * TAU;
        const distance = Math.sqrt(Math.random()) * zoneRadius;
        const x = Math.round(zone.x + Math.cos(angle) * distance);
        const y = Math.round(zone.y + Math.sin(angle) * distance);
        if (isClear(x, y)) return { x, y };
      }
    }

    // Fallback: a ring around the player that follows the safe ring size.
    const fallbackMax = Math.max(
      minPlayerDistance + 120,
      Math.min(ENEMY_CONFIG.spawnMaxDistanceFromPlayer, this.stormRadius * 1.1),
    );
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const angle = Math.random() * TAU;
      const distance = Phaser.Math.Between(Math.round(minPlayerDistance), Math.round(fallbackMax));
      const x = Math.round(this.player.x + Math.cos(angle) * distance);
      const y = Math.round(this.player.y + Math.sin(angle) * distance);
      if (isClear(x, y)) return { x, y };
    }

    return null;
  }

  // -------------------------------------------------------------------------
  // Med-kit pickups
  // -------------------------------------------------------------------------

  private createPickups(): void {
    PICKUP_CONFIG.positions.forEach((position, index) => {
      const image = this.add.image(position.x, position.y, TEXTURES.pickupHealth).setDepth(8);

      // Gentle bobbing animation. Collision uses the fixed position below.
      this.tweens.add({
        targets: image,
        y: position.y - 5,
        duration: 1100 + (index % 3) * 150,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
        delay: index * 120,
      });

      this.pickups.push({
        image,
        x: position.x,
        y: position.y,
        active: true,
        respawnAtMs: 0,
      });
    });
  }

  private updatePickups(nowMs: number): void {
    if (!gameState.alive) return;

    for (const pickup of this.pickups) {
      if (!pickup.active) {
        if (nowMs >= pickup.respawnAtMs) {
          pickup.active = true;
          pickup.image.setVisible(true).setScale(0.25);
          this.tweens.add({
            targets: pickup.image,
            scale: 1,
            duration: 260,
            ease: 'Back.easeOut',
          });
        }
        continue;
      }

      // Do not waste a med-kit when the hull is already full.
      if (gameState.health >= gameState.maxHealth) continue;

      const dx = this.player.x - pickup.x;
      const dy = this.player.y - pickup.y;
      const collectRadius = PLAYER_CONFIG.radius + PICKUP_CONFIG.radius;

      if (dx * dx + dy * dy <= collectRadius * collectRadius) {
        pickup.active = false;
        pickup.respawnAtMs = nowMs + PICKUP_CONFIG.respawnMs;
        pickup.image.setVisible(false);

        gameState.heal(PICKUP_CONFIG.healAmount);
        this.spawnRing(pickup.x, pickup.y, PALETTE.green, 0.8);
        this.spawnFloatingText(pickup.x, pickup.y - 24, `+${PICKUP_CONFIG.healAmount} HULL`, PALETTE.green);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Factories
  // -------------------------------------------------------------------------

  private updateFactories(nowMs: number, dtSec: number): void {
    const nearest = this.findNearestFactory(FACTORY_CONFIG.upgradeRadius);

    let prompt: FactoryPrompt | null = null;
    if (nearest) {
      if (nearest.level >= FACTORY_CONFIG.maxLevel) {
        prompt = { text: 'REACTOR MAX LEVEL', color: PALETTE.amber };
      } else if (nearest.level >= gameState.level) {
        prompt = { text: `NEED PLAYER LEVEL ${nearest.level + 1}`, color: PALETTE.muted };
      } else {
        prompt = {
          text: `E  UPGRADE  \u2192  ${formatXpRate(Factory.xpPerSecForLevel(nearest.level + 1))} XP/s`,
          color: PALETTE.cyanBright,
        };
      }
    }

    for (const factory of this.factories) {
      factory.update(dtSec, nowMs);
      factory.setPrompt(factory === nearest ? prompt : null);

      // Turn saved time into EXP orbs, one batch per production interval.
      factory.productionMs += dtSec * 1000;
      while (factory.productionMs >= FACTORY_CONFIG.productionIntervalMs) {
        factory.productionMs -= FACTORY_CONFIG.productionIntervalMs;
        this.spawnFactoryXpOrb(factory);
      }
    }

    // Keep the on-copter cue and the HUD in step with the copter position.
    const buildCheck = this.getBuildCheck();
    this.updateBuildCue(buildCheck.status);
    this.publishFactoryState(buildCheck.status);
  }

  /** One shared check for "can a factory be built under the copter now?". */
  private getBuildCheck(): { status: FactoryBuildStatus; x: number; y: number } {
    const spot = clampToArena(this.player.x, this.player.y, FACTORY_CONFIG.worldMargin);
    const x = spot.x;
    const y = spot.y;

    if (this.factories.length >= FACTORY_CONFIG.maxCount) {
      return { status: 'maxed', x, y };
    }

    for (const factory of this.factories) {
      if (Phaser.Math.Distance.Between(x, y, factory.x, factory.y) < FACTORY_CONFIG.minDistanceBetweenFactories) {
        return { status: 'too-close', x, y };
      }
    }

    return { status: 'ready', x, y };
  }

  private updateBuildCue(status: FactoryBuildStatus): void {
    let text = 'F  BUILD READY';
    let color: number = PALETTE.xp;

    if (status === 'too-close') {
      text = 'F  TOO CLOSE';
      color = PALETTE.amber;
    } else if (status === 'maxed') {
      text = `F  MAX ${FACTORY_CONFIG.maxCount} REACTORS`;
      color = PALETTE.muted;
    }

    this.buildCue.setPosition(this.player.x, this.player.y + 62).setText(text).setColor(cssColor(color));
  }

  private findNearestFactory(maxDistance: number): Factory | null {
    let nearest: Factory | null = null;
    let bestDistanceSq = maxDistance * maxDistance;

    for (const factory of this.factories) {
      const dx = this.player.x - factory.x;
      const dy = this.player.y - factory.y;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq <= bestDistanceSq) {
        bestDistanceSq = distanceSq;
        nearest = factory;
      }
    }

    return nearest;
  }

  /** Press F: build a reactor under the ship when the shared check allows it. */
  private tryBuildFactory(): void {
    const check = this.getBuildCheck();

    if (check.status === 'maxed') {
      this.spawnFloatingText(
        this.player.x,
        this.player.y - 34,
        `MAX ${FACTORY_CONFIG.maxCount} REACTORS`,
        PALETTE.cyanBright,
        '15px',
      );
      return;
    }

    if (check.status === 'too-close') {
      this.spawnFloatingText(this.player.x, this.player.y - 34, 'TOO CLOSE TO A REACTOR', PALETTE.cyanBright, '15px');
      return;
    }

    const factory = new Factory(this, check.x, check.y);
    this.factories.push(factory);
    this.spawnRing(check.x, check.y, PALETTE.xp, 1.5);
    this.spawnRing(check.x, check.y, PALETTE.cyan, 1.1);
    this.spawnFloatingText(check.x, check.y - 60, 'REACTOR BUILT', PALETTE.xp, '16px');
    this.publishFactoryState();
  }

  /** Press E: upgrade the nearest reactor in reach. */
  private tryUpgradeFactory(): void {
    const factory = this.findNearestFactory(FACTORY_CONFIG.upgradeRadius);

    if (!factory) {
      const message = this.factories.length === 0 ? 'PRESS F TO BUILD A REACTOR' : 'FLY CLOSER TO A REACTOR';
      this.spawnFloatingText(this.player.x, this.player.y - 34, message, PALETTE.cyanBright, '15px');
      return;
    }

    if (factory.level >= FACTORY_CONFIG.maxLevel) {
      this.spawnFloatingText(factory.x, factory.y - 60, 'REACTOR IS MAX LEVEL', PALETTE.amber, '15px');
      return;
    }

    if (factory.level >= gameState.level) {
      this.spawnFloatingText(
        factory.x,
        factory.y - 60,
        `NEED PLAYER LEVEL ${factory.level + 1}`,
        PALETTE.amber,
        '15px',
      );
      return;
    }

    factory.setLevel(factory.level + 1);
    this.spawnRing(factory.x, factory.y, PALETTE.xp, 1.8);
    this.spawnFloatingText(
      factory.x,
      factory.y - 124,
      `REACTOR LV ${factory.level}  \u2022  ${formatXpRate(factory.xpPerSec)} XP/s`,
      PALETTE.xp,
      '16px',
    );
    this.publishFactoryState();
  }

  /** Release one EXP orb that flies to the copter from any distance. */
  private spawnFactoryXpOrb(factory: Factory): void {
    this.addXpOrb(factory.x, factory.y - 10, factory.orbValue, { homing: true, scale: 0.85 });
    this.spawnRing(factory.x, factory.y, PALETTE.xp, 0.85);
  }

  private damageFactory(factory: Factory, damage: number, hitX: number, hitY: number, nowMs: number): void {
    this.spawnSpark(hitX, hitY, PALETTE.orange);
    if (factory.takeDamage(damage, nowMs)) {
      this.destroyFactory(factory);
    }
  }

  private destroyFactory(factory: Factory): void {
    const index = this.factories.indexOf(factory);
    if (index === -1) return;

    this.factories.splice(index, 1);

    const x = factory.x;
    const y = factory.y;
    factory.destroy();

    this.spawnExplosion(x, y, PALETTE.orange, true, PALETTE.xp);
    this.spawnFloatingText(x, y - 30, 'REACTOR LOST', PALETTE.red, '18px');
    this.cameras.main.shake(140, 0.004);
    this.publishFactoryState();
  }

  /** Copy the factory count, total output and build check into gameState for the HUD. */
  private publishFactoryState(buildStatus?: FactoryBuildStatus): void {
    let totalXpPerSec = 0;
    for (const factory of this.factories) totalXpPerSec += factory.xpPerSec;
    gameState.syncFactories(this.factories.length, totalXpPerSec, buildStatus ?? this.getBuildCheck().status);
  }

  // -------------------------------------------------------------------------
  // Support units (tanks and planes)
  // -------------------------------------------------------------------------

  private updateSupportUnits(
    nowMs: number,
    dtSec: number,
  ): void {
    if (!gameState.alive) return;

    const seconds = nowMs / 1000;
    const tankFormation = seconds * 0.18;
    const planeFormation = Math.PI - seconds * 0.55;

    for (const unit of this.supportUnits) {
      unit.update(
        dtSec,
        nowMs,
        this.player.x,
        this.player.y,
        this.enemies,
        unit.kind === 'tank' ? tankFormation : planeFormation,
      );
      if (this.tutorialActive) this.constrainToSandbox(unit, unit.collisionRadius + 6);
    }

    if (this.selectedUnit) {
      gameState.syncSelectedUnit(this.selectedUnit.kind, this.selectedUnit.level);
    }
    this.publishSupportState();
  }

  private countSupport(kind: SupportKind): number {
    let count = 0;
    for (const unit of this.supportUnits) {
      if (unit.kind === kind) count += 1;
    }
    return count;
  }

  private getSupportStatus(kind: SupportKind, count = this.countSupport(kind)): SupportStatus {
    const spec = SUPPORT_CONFIG[kind];
    if (count >= spec.maxCount) return 'maxed';
    if (gameState.credits < spec.cost) return 'need-credits';
    return 'ready';
  }

  /** First unused formation slot for this unit kind. */
  private nextSupportSlot(kind: SupportKind): number {
    const used = new Set<number>();
    for (const unit of this.supportUnits) {
      if (unit.kind === kind) used.add(unit.slotIndex);
    }
    for (let slot = 0; slot < SUPPORT_CONFIG[kind].maxCount; slot += 1) {
      if (!used.has(slot)) return slot;
    }
    return 0;
  }

  /** Press Q or R: spend credits on a mini ship or a fighter when allowed. */
  private tryBuySupport(kind: SupportKind): void {
    const spec = SUPPORT_CONFIG[kind];
    const count = this.countSupport(kind);
    const status = this.getSupportStatus(kind, count);
    const noun = kind === 'tank' ? 'MINI SHIP' : 'FIGHTER';

    if (status === 'maxed') {
      this.spawnFloatingText(
        this.player.x,
        this.player.y - 38,
        `MAX ${spec.maxCount} ${noun}S`,
        PALETTE.amber,
        '15px',
      );
      return;
    }

    if (status === 'need-credits') {
      const missing = Math.max(0, spec.cost - Math.floor(gameState.credits));
      this.spawnFloatingText(
        this.player.x,
        this.player.y - 38,
        `NEED ${missing} MORE CREDITS`,
        PALETTE.cyanBright,
        '15px',
      );
      return;
    }

    if (!gameState.spendCredits(spec.cost)) return;

    const slot = this.nextSupportSlot(kind);
    const spawnAngle = -Math.PI / 2 + (slot * TAU) / spec.maxCount;
    const spot = clampToArena(
      this.player.x + Math.cos(spawnAngle) * 70,
      this.player.y + Math.sin(spawnAngle) * 70,
      spec.worldMargin + 12,
    );

    const unit = new SupportUnit(this, spot.x, spot.y, kind, slot, {
      onFire: (x, y, angle, firedKind, damage) =>
        this.spawnSupportBullet(x, y, angle, firedKind, damage),
    });
    unit.rotation = spawnAngle;
    this.supportUnits.push(unit);

    this.spawnRing(spot.x, spot.y, PALETTE.amber, 1.5);
    this.spawnRing(spot.x, spot.y, PALETTE.cyan, 1.1);
    this.spawnFloatingText(spot.x, spot.y - 34, `${noun} DEPLOYED  -${spec.cost} CR`, PALETTE.amber, '16px');
    this.publishSupportState();
  }

  private spawnSupportBullet(x: number, y: number, angle: number, kind: SupportKind, damage: number): void {
    const spec = SUPPORT_CONFIG[kind];
    this.playerBullets.push(
      new Bullet(this, x, y, angle, {
        texture: TEXTURES.bulletPlayer,
        speed: spec.bulletSpeed,
        damage,
        radius: spec.bulletRadius,
        lifeMs: spec.bulletLifeMs,
        fromPlayer: true,
        tint: kind === 'tank' ? PALETTE.amber : PALETTE.cyanBright,
      }),
    );
  }

  private damageSupportUnit(
    unit: SupportUnit,
    damage: number,
    hitX: number,
    hitY: number,
    nowMs: number,
  ): void {
    this.spawnSpark(hitX, hitY, PALETTE.amber);
    if (unit.takeDamage(damage, nowMs)) {
      this.destroySupportUnit(unit);
    }
  }

  private destroySupportUnit(unit: SupportUnit): void {
    const index = this.supportUnits.indexOf(unit);
    if (index === -1) return;

    if (this.selectedUnit === unit) this.setSelectedUnit(null);
    this.supportUnits.splice(index, 1);

    const x = unit.x;
    const y = unit.y;
    const label = unit.kind === 'tank' ? 'MINI SHIP LOST' : 'FIGHTER LOST';
    unit.destroy();

    this.spawnExplosion(x, y, PALETTE.orange, true, PALETTE.cyan);
    this.spawnFloatingText(x, y - 30, label, PALETTE.red, '17px');
    this.cameras.main.shake(120, 0.0035);
    this.publishSupportState();
  }

  /** Copy unit counts and buy status into gameState, and alert when a plane is affordable. */
  private publishSupportState(): void {
    const tankCount = this.countSupport('tank');
    const planeCount = this.countSupport('plane');
    const tankStatus = this.getSupportStatus('tank', tankCount);
    const planeStatus = this.getSupportStatus('plane', planeCount);

    const planeReadyNow = planeStatus === 'ready' && gameState.alive;
    if (planeReadyNow && !this.planeReadyAnnounced) {
      this.spawnRing(this.player.x, this.player.y, PALETTE.amber, 1.8);
      this.spawnFloatingText(this.player.x, this.player.y - 58, 'FIGHTER READY - PRESS R', PALETTE.amber, '17px');
    }
    this.planeReadyAnnounced = planeReadyNow;

    gameState.syncSupport(tankCount, planeCount, tankStatus, planeStatus);
  }

  // -------------------------------------------------------------------------
  // EXP orbs
  // -------------------------------------------------------------------------

  /** Spawn one EXP orb at a fresh random point near the player. */
  private spawnWorldXpOrb(): boolean {
    const point = this.findXpOrbSpawnPoint();
    if (!point) return false;

    const large = Math.random() < EXP_CONFIG.largeOrbChance;
    this.addXpOrb(point.x, point.y, large ? EXP_CONFIG.largeOrbValue : EXP_CONFIG.orbValue, {
      scale: large ? EXP_CONFIG.largeOrbScale : 1,
      fromWorld: true,
    });
    return true;
  }

  private findXpOrbSpawnPoint(): { x: number; y: number } | null {
    const margin = EXP_CONFIG.spawnMargin;

    for (let attempt = 0; attempt < 80; attempt += 1) {
      let x: number;
      let y: number;

      if (attempt < 60) {
        // Most orbs appear in a ring around the player, so they are easy to find.
        const angle = Math.random() * Math.PI * 2;
        const distance = Phaser.Math.FloatBetween(
          EXP_CONFIG.spawnMinDistanceFromPlayer,
          EXP_CONFIG.spawnMaxDistanceFromPlayer,
        );
        x = Math.round(this.player.x + Math.cos(angle) * distance);
        y = Math.round(this.player.y + Math.sin(angle) * distance);

        if (!isInsideArena(x, y, margin)) {
          continue;
        }
      } else {
        // Fallback: any open point on the round map, still safely away from the player.
        const angle = Math.random() * TAU;
        const distance = Math.sqrt(Math.random()) * (WORLD.radius - margin);
        x = Math.round(WORLD.centerX + Math.cos(angle) * distance);
        y = Math.round(WORLD.centerY + Math.sin(angle) * distance);

        if (
          Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y) <
          EXP_CONFIG.spawnMinDistanceFromPlayer
        ) {
          continue;
        }
      }

      let tooClose = false;
      for (const orb of this.xpOrbs) {
        if (Phaser.Math.Distance.Between(x, y, orb.x, orb.y) < EXP_CONFIG.minDistanceBetweenOrbs) {
          tooClose = true;
          break;
        }
      }

      if (!tooClose) return { x, y };
    }

    return null;
  }

  private addXpOrb(
    x: number,
    y: number,
    value: number,
    options: { scale?: number; fromWorld?: boolean; homing?: boolean; vx?: number; vy?: number } = {},
  ): void {
    const spot = clampToArena(x, y, EXP_CONFIG.orbMargin);
    const orbX = spot.x;
    const orbY = spot.y;
    const baseScale = options.scale ?? 1;
    const fromWorld = options.fromWorld === true;
    const homing = options.homing === true;

    const image = this.add
      .image(orbX, orbY, TEXTURES.pickupXp)
      .setDepth(9)
      .setScale(baseScale);

    this.xpOrbs.push({
      image,
      x: orbX,
      y: orbY,
      value,
      vx: options.vx ?? 0,
      vy: options.vy ?? 0,
      fromWorld,
      homing,
      magnet: homing,
      phase: Math.random() * Math.PI * 2,
      baseScale,
    });

    if (fromWorld) this.worldOrbCount += 1;
  }

  /** Drop orbs that add up to the enemy's shown bounty, scattered around it. */
  private dropBountyOrbs(x: number, y: number, bounty: number): void {
    const total = Math.max(5, Math.round(bounty / 5) * 5);
    const units = total / 5;
    const count = Phaser.Math.Clamp(Math.ceil(total / 15), 3, 8);
    const baseUnits = Math.floor(units / count);
    const extraUnits = units % count;
    const startAngle = Math.random() * Math.PI * 2;

    for (let i = 0; i < count; i += 1) {
      const value = (baseUnits + (i < extraUnits ? 1 : 0)) * 5;
      const angle = startAngle + (i / count) * TAU + Phaser.Math.FloatBetween(-0.3, 0.3);
      const speed = Phaser.Math.FloatBetween(EXP_CONFIG.dropScatterMinSpeed, EXP_CONFIG.dropScatterMaxSpeed);
      this.addXpOrb(x, y, value, {
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        scale: value >= 25 ? EXP_CONFIG.largeOrbScale : value >= 20 ? 1.15 : 1,
      });
    }
  }

  private updateXpOrbs(nowMs: number, dtSec: number): void {
    if (!gameState.alive) return;

    // Keep the arena stocked with fresh orbs as old ones are collected.
    if (!this.tutorialActive && this.worldOrbCount < EXP_CONFIG.maxWorldOrbs && nowMs >= this.nextOrbSpawnAtMs) {
      this.spawnWorldXpOrb();
      this.nextOrbSpawnAtMs = nowMs + EXP_CONFIG.spawnIntervalMs;
    }

    const collectRadius = PLAYER_CONFIG.radius + EXP_CONFIG.orbRadius;
    const margin = EXP_CONFIG.orbMargin;

    for (let i = this.xpOrbs.length - 1; i >= 0; i -= 1) {
      const orb = this.xpOrbs[i];

      const dx = this.player.x - orb.x;
      const dy = this.player.y - orb.y;
      const distance = Math.hypot(dx, dy);

      // Factory orbs fly to the copter from any distance. Other orbs move
      // toward it only after they enter the magnet radius.
      if (!orb.homing && !orb.magnet && distance <= EXP_CONFIG.magnetRadius) {
        orb.magnet = true;
      }

      if (orb.homing && distance > 0) {
        const step = Math.min(FACTORY_CONFIG.orbSpeed * dtSec, distance);
        orb.x += (dx / distance) * step;
        orb.y += (dy / distance) * step;
      } else if (!orb.homing && orb.magnet && distance > 0) {
        const step = Math.min(EXP_CONFIG.magnetSpeed * dtSec, distance);
        orb.x += (dx / distance) * step;
        orb.y += (dy / distance) * step;
      } else if (!orb.homing && (orb.vx !== 0 || orb.vy !== 0)) {
        // Dropped orbs scatter outward, then slow to a stop.
        orb.x += orb.vx * dtSec;
        orb.y += orb.vy * dtSec;
        const damping = Math.exp(-EXP_CONFIG.dropDrag * dtSec);
        orb.vx *= damping;
        orb.vy *= damping;
        if (Math.hypot(orb.vx, orb.vy) < 4) {
          orb.vx = 0;
          orb.vy = 0;
        }

        const stopped = clampToArena(orb.x, orb.y, margin);
        if (stopped.x !== orb.x || stopped.y !== orb.y) {
          orb.x = stopped.x;
          orb.y = stopped.y;
          orb.vx = 0;
          orb.vy = 0;
        }
      }

      // Collect the orb once it reaches the copter.
      const collectDx = this.player.x - orb.x;
      const collectDy = this.player.y - orb.y;
      if (collectDx * collectDx + collectDy * collectDy <= collectRadius * collectRadius) {
        this.collectXpOrb(i);
        continue;
      }

      // Gentle bob and spin. Collision keeps using orb.x / orb.y above.
      orb.phase += dtSec * 3.2;
      orb.image.setPosition(orb.x, orb.y + Math.sin(orb.phase) * 3);
      orb.image.rotation += dtSec * 1.3;
      orb.image.setScale(orb.baseScale * (1 + Math.sin(orb.phase * 1.7) * 0.06));
    }
  }

  private collectXpOrb(index: number): void {
    const orb = this.xpOrbs[index];
    this.xpOrbs.splice(index, 1);
    if (orb.fromWorld) this.worldOrbCount = Math.max(0, this.worldOrbCount - 1);
    orb.image.destroy();

    const levelsGained = gameState.addXp(orb.value);
    this.spawnSpark(orb.x, orb.y, PALETTE.xp);
    this.spawnFloatingText(orb.x, orb.y - 20, `+${orb.value} XP`, PALETTE.xp, '15px');

    if (levelsGained > 0) {
      this.handleLevelUp();
    }
  }

  private handleLevelUp(): void {
    const x = this.player.x;
    const y = this.player.y;

    this.spawnRing(x, y, PALETTE.xp, 2.2);
    this.spawnRing(x, y, PALETTE.amber, 3.0);
    this.spawnFloatingText(x, y - 48, `LEVEL ${gameState.level}!`, PALETTE.amber, '28px');
  }

  // -------------------------------------------------------------------------
  // Storm
  // -------------------------------------------------------------------------

  /** Advance the storm, hurt the player when outside the safe ring, and redraw it. */
  private updateStorm(nowMs: number, dtSec: number): void {
    if (!gameState.alive) return;

    this.stormElapsedMs += dtSec * 1000;
    const shrinkT = Phaser.Math.Clamp(
      (this.stormElapsedMs - STORM_CONFIG.graceMs) / STORM_CONFIG.closeDurationMs,
      0,
      1,
    );
    this.stormRadius = Phaser.Math.Linear(WORLD.radius, STORM_CONFIG.minRadius, shrinkT);

    // The round ends when the ion storm reaches its final ring.
    if (shrinkT >= 1) {
      this.renderStorm(nowMs);
      gameState.syncStorm('final', 0, false, 0);
      this.handleRoundSurvived();
      return;
    }

    let phase: StormPhase;
    let secondsLeft: number;
    if (this.stormElapsedMs < STORM_CONFIG.graceMs) {
      phase = 'waiting';
      secondsLeft = Math.ceil((STORM_CONFIG.graceMs - this.stormElapsedMs) / 1000);
    } else if (shrinkT < 1) {
      phase = 'closing';
      const totalMs = STORM_CONFIG.graceMs + STORM_CONFIG.closeDurationMs;
      secondsLeft = Math.ceil((totalMs - this.stormElapsedMs) / 1000);
    } else {
      phase = 'final';
      secondsLeft = 0;
    }

    const inStorm = distanceFromArenaCenter(this.player.x, this.player.y) > this.stormRadius;
    let dps = 0;

    if (inStorm) {
      this.stormExposureMs += dtSec * 1000;
      this.stormDamageAccMs += dtSec * 1000;

      // Each tick deals the current damage rate for the tick length. The rate
      // is baseDps * growthPerSec^(seconds in storm), so it grows exponentially.
      while (this.stormDamageAccMs >= STORM_CONFIG.damageTickMs && gameState.alive) {
        this.stormDamageAccMs -= STORM_CONFIG.damageTickMs;
        const tickSec = STORM_CONFIG.damageTickMs / 1000;
        const exposureSec = this.stormExposureMs / 1000;
        const tickDps = STORM_CONFIG.baseDps * Math.pow(STORM_CONFIG.growthPerSec, exposureSec);
        this.damagePlayer(tickDps * tickSec, nowMs, 'storm');
      }

      if (gameState.alive) {
        dps = STORM_CONFIG.baseDps * Math.pow(STORM_CONFIG.growthPerSec, this.stormExposureMs / 1000);
      }
    } else {
      // Leaving the storm resets the ramp for the next time the player enters.
      this.stormExposureMs = 0;
      this.stormDamageAccMs = 0;
    }

    this.renderStorm(nowMs);
    gameState.syncStorm(phase, secondsLeft, inStorm && gameState.alive, Math.round(dps * 10) / 10);
  }

  /** Draw the purple storm mass, cloud puffs and glowing edge outside the safe ring. */
  private renderStorm(nowMs: number): void {
    const g = this.stormGfx;
    const cx = WORLD.centerX;
    const cy = WORLD.centerY;
    const radius = this.stormRadius;
    const seconds = nowMs / 1000;
    const segments = 72;
    const outer = radius + 3600;

    g.clear();

    // Dark storm mass fills everything outside the safe circle.
    g.fillStyle(PALETTE.stormDeep, 0.62);
    for (let i = 0; i < segments; i += 1) {
      const a0 = (i / segments) * TAU;
      const a1 = ((i + 1) / segments) * TAU;
      g.fillPoints(
        [
          { x: cx + Math.cos(a0) * radius, y: cy + Math.sin(a0) * radius },
          { x: cx + Math.cos(a1) * radius, y: cy + Math.sin(a1) * radius },
          { x: cx + Math.cos(a1) * outer, y: cy + Math.sin(a1) * outer },
          { x: cx + Math.cos(a0) * outer, y: cy + Math.sin(a0) * outer },
        ],
        true,
      );
    }

    // Drifting cloud puffs give the storm some movement.
    for (let i = 0; i < 60; i += 1) {
      const angle = (i / 60) * TAU + seconds * (i % 2 === 0 ? 0.035 : -0.028);
      const depth = 22 + ((i * 53) % 300);
      const px = cx + Math.cos(angle) * (radius + depth);
      const py = cy + Math.sin(angle) * (radius + depth);
      const puffRadius = 18 + ((i * 29) % 34);
      g.fillStyle(i % 3 === 0 ? PALETTE.storm : 0x4b1d78, 0.14 + 0.06 * Math.sin(seconds * 1.6 + i));
      g.fillCircle(px, py, puffRadius);
    }

    // Glowing edge with a soft pulse and rotating dashes.
    const pulse = 0.5 + 0.5 * Math.sin(seconds * 3.2);
    g.lineStyle(30, PALETTE.stormBright, 0.08 + pulse * 0.05);
    g.strokeCircle(cx, cy, radius);
    g.lineStyle(3, PALETTE.stormBright, 0.9);
    g.strokeCircle(cx, cy, radius);
    g.lineStyle(1.5, 0xffe6ff, 0.7);
    g.strokeCircle(cx, cy, radius - 3);
    for (let i = 0; i < 36; i += 1) {
      const angle = seconds * 0.09 + (i / 36) * TAU;
      g.lineStyle(3, PALETTE.stormBright, 0.5);
      g.beginPath();
      g.arc(cx, cy, radius - 9, angle, angle + 0.075);
      g.strokePath();
    }
  }

  // -------------------------------------------------------------------------
  // Visual effects
  // -------------------------------------------------------------------------

  private spawnSpark(x: number, y: number, color: number): void {
    const spark = this.add
      .image(x, y, TEXTURES.spark)
      .setTint(color)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(42)
      .setScale(0.7);

    this.tweens.add({
      targets: spark,
      scale: 1.9,
      alpha: 0,
      duration: 120,
      ease: 'Quad.easeOut',
      onComplete: () => spark.destroy(),
    });
  }

  private spawnRing(x: number, y: number, color: number, targetScale: number): void {
    const ring = this.add
      .image(x, y, TEXTURES.ring)
      .setTint(color)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(48)
      .setScale(0.2)
      .setAlpha(0.95);

    this.tweens.add({
      targets: ring,
      scale: targetScale,
      alpha: 0,
      duration: 380,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  /** Short burst on a kill: flash, shockwave, spinning husk, sparks and debris. */
  private spawnKillEffect(x: number, y: number, rotation: number): void {
    const husk = this.add.image(x, y, TEXTURES.shipEnemy).setRotation(rotation).setTint(0xffe2b0).setDepth(49);
    this.tweens.add({
      targets: husk,
      rotation: rotation + 3.2,
      scale: 1.5,
      alpha: 0,
      duration: 340,
      ease: 'Cubic.easeOut',
      onComplete: () => husk.destroy(),
    });

    const flash = this.add
      .image(x, y, TEXTURES.spark)
      .setTint(0xfff4d6)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(51)
      .setScale(2.6);
    this.tweens.add({
      targets: flash,
      scale: 0.2,
      alpha: 0,
      duration: 150,
      ease: 'Quad.easeOut',
      onComplete: () => flash.destroy(),
    });

    this.spawnRing(x, y, PALETTE.amber, 2.1);
    this.time.delayedCall(55, () => {
      if (this.scene.isActive()) this.spawnRing(x, y, 0xffffff, 2.8);
    });

    const particles = this.add.particles(x, y, TEXTURES.spark, {
      tint: [0xffffff, PALETTE.amber, PALETTE.orange, PALETTE.red],
      speed: { min: 170, max: 640 },
      lifespan: { min: 280, max: 680 },
      scale: { start: 1.5, end: 0 },
      alpha: { start: 1, end: 0 },
      blendMode: 'ADD',
      emitting: false,
    });
    particles.setDepth(50);
    particles.explode(26);
    this.time.delayedCall(850, () => particles.destroy());

    for (let i = 0; i < 7; i += 1) {
      const angle = (i / 7) * TAU + Phaser.Math.FloatBetween(-0.3, 0.3);
      const distance = Phaser.Math.Between(46, 112);
      const shard = this.add
        .rectangle(
          x,
          y,
          Phaser.Math.Between(5, 11),
          Phaser.Math.Between(2, 4),
          i % 2 === 0 ? 0xffd28a : 0xff8a3d,
        )
        .setRotation(angle)
        .setDepth(49)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({
        targets: shard,
        x: x + Math.cos(angle) * distance,
        y: y + Math.sin(angle) * distance,
        rotation: angle + Phaser.Math.FloatBetween(2, 4),
        alpha: 0,
        scaleX: 0.4,
        scaleY: 0.4,
        duration: Phaser.Math.Between(340, 520),
        ease: 'Cubic.easeOut',
        onComplete: () => shard.destroy(),
      });
    }

    this.cameras.main.shake(110, 0.0038);
  }

  /** Big popping score number on a kill. */
  private spawnKillScore(x: number, y: number, points: number): void {
    const label = this.add
      .text(x, y - 16, `+${points}`, {
        fontFamily: FONTS.mono,
        fontSize: '22px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.cyanBright),
        stroke: '#03101a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(60)
      .setScale(0.6);

    this.tweens.add({ targets: label, scale: 1.1, duration: 130, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: label,
      y: y - 64,
      alpha: 0,
      duration: 850,
      delay: 160,
      ease: 'Cubic.easeOut',
      onComplete: () => label.destroy(),
    });
  }

  private spawnExplosion(
    x: number,
    y: number,
    primaryColor: number,
    big: boolean,
    secondaryColor: number,
  ): void {
    this.spawnRing(x, y, primaryColor, big ? 2.8 : 1.15);

    if (big) {
      this.time.delayedCall(80, () => this.spawnRing(x, y, secondaryColor, 3.8));
    }

    const particles = this.add.particles(x, y, TEXTURES.spark, {
      tint: [0xffffff, primaryColor, secondaryColor],
      speed: { min: big ? 110 : 70, max: big ? 520 : 360 },
      lifespan: { min: 260, max: big ? 800 : 560 },
      scale: { start: 1.2, end: 0 },
      alpha: { start: 1, end: 0 },
      blendMode: 'ADD',
      emitting: false,
    });
    particles.setDepth(50);
    particles.explode(big ? 34 : 16);

    this.time.delayedCall(900, () => particles.destroy());
  }

  private spawnFloatingText(x: number, y: number, message: string, color: number, fontSize = '18px'): void {
    const label = this.add
      .text(x, y, message, {
        fontFamily: FONTS.mono,
        fontSize,
        fontStyle: 'bold',
        color: cssColor(color),
        stroke: '#03101a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(60);

    this.tweens.add({
      targets: label,
      y: y - 46,
      alpha: 0,
      duration: 850,
      ease: 'Cubic.easeOut',
      onComplete: () => label.destroy(),
    });
  }

  // -------------------------------------------------------------------------
  // Tutorial sandbox
  // -------------------------------------------------------------------------

  /** Draw the cyan sandbox ring and dashed guide circle around the helipad. */
  private drawTutorialBoundary(): void {
    const g = this.tutorialBoundary;
    if (!g) return;

    const cx = WORLD.centerX;
    const cy = WORLD.centerY;
    const radius = TUTORIAL_CONFIG.sandboxRadius;

    g.clear();
    g.fillStyle(PALETTE.cyan, 0.025);
    g.fillCircle(cx, cy, radius);
    g.lineStyle(14, PALETTE.cyan, 0.07);
    g.strokeCircle(cx, cy, radius);
    g.lineStyle(2, PALETTE.cyan, 0.7);
    g.strokeCircle(cx, cy, radius);

    const dashes = 28;
    g.lineStyle(2, PALETTE.cyan, 0.3);
    for (let i = 0; i < dashes; i += 1) {
      const start = (i / dashes) * TAU;
      g.beginPath();
      g.arc(cx, cy, radius - 16, start, start + (TAU / dashes) * 0.45, false);
      g.strokePath();
    }
  }

  /** Keep a moving object inside the sandbox ring while the tutorial runs. */
  private constrainToSandbox(body: Phaser.GameObjects.Container, inset: number): void {
    const cx = WORLD.centerX;
    const cy = WORLD.centerY;
    const maxRadius = Math.max(1, TUTORIAL_CONFIG.sandboxRadius - inset);
    const dx = body.x - cx;
    const dy = body.y - cy;
    const distance = Math.hypot(dx, dy);
    if (distance <= maxRadius || distance === 0) return;

    const nx = dx / distance;
    const ny = dy / distance;
    body.x = cx + nx * maxRadius;
    body.y = cy + ny * maxRadius;

    // Remove only the speed pointing out of the ring so sliding along it feels smooth.
    const velocity = body as unknown as { vx?: number; vy?: number };
    if (typeof velocity.vx === 'number' && typeof velocity.vy === 'number') {
      const outward = velocity.vx * nx + velocity.vy * ny;
      if (outward > 0) {
        velocity.vx -= nx * outward;
        velocity.vy -= ny * outward;
      }
    }
  }

  /** A still practice target. It takes a few hits, then pays credits. */
  private spawnTutorialTarget(): void {
    const x = WORLD.centerX + TUTORIAL_CONFIG.targetOffset.x;
    const y = WORLD.centerY + TUTORIAL_CONFIG.targetOffset.y;
    const radius = TUTORIAL_CONFIG.targetRadius;

    const ring = this.add.graphics().setDepth(15);
    ring.lineStyle(2, PALETTE.amber, 0.75);
    ring.strokeCircle(x, y, radius + 12);
    ring.lineStyle(1, PALETTE.amber, 0.35);
    ring.strokeCircle(x, y, radius + 24);
    ring.lineBetween(x - radius - 34, y, x - radius - 20, y);
    ring.lineBetween(x + radius + 20, y, x + radius + 34, y);
    ring.lineBetween(x, y - radius - 34, x, y - radius - 20);
    ring.lineBetween(x, y + radius + 20, x, y + radius + 34);

    const body = this.add
      .image(x, y, TEXTURES.shipEnemy)
      .setDepth(16)
      .setScale(0.62)
      .setRotation(-0.35)
      .setTint(0xffc9a8)
      .setAlpha(0.85);

    // Slow idle bob so the target reads as an object, not a live enemy.
    this.tweens.add({
      targets: body,
      y: y - 6,
      duration: 1100,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    const label = this.add
      .text(x, y - radius - 46, 'PRACTICE DRONE', {
        fontFamily: FONTS.mono,
        fontSize: '11px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.amber),
        stroke: '#03101a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(41);

    this.tutorialTarget = {
      x,
      y,
      radius,
      health: TUTORIAL_CONFIG.targetHealth,
      maxHealth: TUTORIAL_CONFIG.targetHealth,
      body,
      ring,
      label,
      defeated: false,
    };
    this.tutorialTargetDown = false;
  }

  private clearTutorialTarget(): void {
    const target = this.tutorialTarget;
    if (!target) return;
    target.body.destroy();
    target.ring.destroy();
    target.label.destroy();
    this.tutorialTarget = null;
  }

  private hitTutorialTarget(damage: number, hitX: number, hitY: number): void {
    const target = this.tutorialTarget;
    if (!target || target.defeated) return;

    target.health = Math.max(0, target.health - damage);
    this.spawnSpark(hitX, hitY, PALETTE.cyanBright);

    if (target.health > 0) {
      target.body.setTintFill(0xffffff);
      this.time.delayedCall(60, () => {
        if (target.body.scene) target.body.clearTint().setTint(0xffc9a8);
      });
      this.spawnFloatingText(target.x, target.y - 32, `${damage}`, PALETTE.cyanBright, '14px');
      return;
    }

    const x = target.x;
    const y = target.y;
    target.defeated = true;
    this.tutorialTargetDown = true;
    this.clearTutorialTarget();

    this.spawnKillEffect(x, y, -0.35);
    gameState.addCredits(TUTORIAL_CONFIG.targetCredits);
    this.spawnFloatingText(
      x,
      y - 26,
      `+${TUTORIAL_CONFIG.targetCredits} CR`,
      PALETTE.amber,
      '20px',
    );
  }

  /** Five orbs that add up to exactly the XP needed for level 2. */
  private spawnTutorialOrbs(): void {
    if (this.tutorialOrbsSpawned) return;
    this.tutorialOrbsSpawned = true;

    const count = TUTORIAL_CONFIG.orbCount;
    const orbValue = Math.max(1, Math.ceil(xpForLevel(1) / count));
    const baseAngle = -Math.PI / 2 + 0.3;

    for (let i = 0; i < count; i += 1) {
      const angle = baseAngle + (i / count) * TAU;
      const radius =
        i % 2 === 0
          ? TUTORIAL_CONFIG.orbRadiusMax - 20
          : TUTORIAL_CONFIG.orbRadiusMin + 20;
      this.addXpOrb(
        WORLD.centerX + Math.cos(angle) * radius,
        WORLD.centerY + Math.sin(angle) * radius,
        orbValue,
      );
    }
  }

  /** Spawn the single practice bot on the far side of the sandbox. */
  private spawnTutorialBot(): void {
    const playerDx = this.player.x - WORLD.centerX;
    const playerDy = this.player.y - WORLD.centerY;
    const awayAngle =
      Math.hypot(playerDx, playerDy) > 20 ? Math.atan2(playerDy, playerDx) + Math.PI : -Math.PI / 2;

    let x = WORLD.centerX + Math.cos(awayAngle) * TUTORIAL_CONFIG.botRingRadius;
    let y = WORLD.centerY + Math.sin(awayAngle) * TUTORIAL_CONFIG.botRingRadius;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const angle = awayAngle + Phaser.Math.FloatBetween(-0.5, 0.5);
      const radius = TUTORIAL_CONFIG.botRingRadius;
      const nextX = WORLD.centerX + Math.cos(angle) * radius;
      const nextY = WORLD.centerY + Math.sin(angle) * radius;
      if (Phaser.Math.Distance.Between(nextX, nextY, this.player.x, this.player.y) >= 160) {
        x = nextX;
        y = nextY;
        break;
      }
    }

    const bountyXp =
      ENEMY_CONFIG.bountyBaseXp + ENEMY_CONFIG.bountyPerLevelXp * Math.max(0, gameState.level - 1);
    const bot = new Enemy(
      this,
      Math.round(x),
      Math.round(y),
      {
        onFire: (bx, by, angle) => this.spawnBullet(this.enemyBullets, bx, by, angle, false),
      },
      bountyXp,
    );
    this.enemies.push(bot);
    this.tutorialBot = bot;
    this.tutorialBotDefeated = false;
    this.spawnRing(bot.x, bot.y, PALETTE.orange, 0.9);
    this.spawnFloatingText(bot.x, bot.y - 64, 'TRAINING RAIDER', PALETTE.orange, '15px');
  }

  private enterTutorialStep(index: number): void {
    this.tutorialStepIndex = index;
    const step = TUTORIAL_STEPS[index];
    if (!step) return;

    if (index > 0) {
      this.spawnRing(this.player.x, this.player.y, PALETTE.cyan, 1.1);
    }

    if (step.id === 'shoot') this.spawnTutorialTarget();
    else if (step.id === 'levelUp') this.spawnTutorialOrbs();
    else if (step.id === 'bot') this.spawnTutorialBot();
  }

  /** Check the current step goal and move to the next step when it is met. */
  private updateTutorial(): void {
    if (!this.tutorialActive) return;
    const step = TUTORIAL_STEPS[this.tutorialStepIndex];
    if (!step) return;

    let complete = false;
    switch (step.id) {
      case 'move':
        complete =
          Phaser.Math.Distance.Between(
            this.player.x,
            this.player.y,
            this.tutorialStartX,
            this.tutorialStartY,
          ) >= TUTORIAL_CONFIG.moveDistance;
        break;
      case 'shoot':
        complete = this.tutorialTargetDown;
        break;
      case 'levelUp':
        complete = gameState.level >= 2 && gameState.pendingUpgrades === 0;
        break;
      case 'factory':
        complete = this.factories.length > 0;
        break;
      case 'factoryUpgrade':
        complete = this.factories.some((factory) => factory.level >= 2);
        break;
      case 'buyTank':
        complete = this.countSupport('tank') > 0;
        break;
      case 'commandTank':
        complete = this.supportUnits.some(
          (unit) => unit.kind === 'tank' && unit.commandState === 'hold',
        );
        break;
      case 'bot':
        complete = this.tutorialBotDefeated;
        break;
    }

    if (!complete) return;

    if (this.tutorialStepIndex >= TUTORIAL_STEPS.length - 1) {
      this.finishTutorial();
      return;
    }

    this.enterTutorialStep(this.tutorialStepIndex + 1);
  }

  /** End the sandbox and open the normal arena around the player's progress. */
  private finishTutorial(): void {
    if (!this.tutorialActive) return;
    this.tutorialActive = false;
    this.tutorialStepIndex = TUTORIAL_STEPS.length;
    this.clearTutorialTarget();
    this.tutorialBoundary?.destroy();
    this.tutorialBoundary = null;
    this.tutorialBoundaryLabel?.destroy();
    this.tutorialBoundaryLabel = null;

    // Open the arena: normal enemies, world orbs and the storm start now.
    for (let i = 0; i < ENEMY_CONFIG.count; i += 1) {
      this.spawnEnemy();
    }
    while (this.worldOrbCount < EXP_CONFIG.maxWorldOrbs) {
      if (!this.spawnWorldXpOrb()) break;
    }
    this.nextOrbSpawnAtMs = this.time.now + EXP_CONFIG.spawnIntervalMs;

    gameState.dismissTutorial();

    this.spawnRing(this.player.x, this.player.y, PALETTE.amber, 2.2);
    this.spawnRing(this.player.x, this.player.y, PALETTE.cyan, 1.4);
    this.spawnFloatingText(
      this.player.x,
      this.player.y - 46,
      'TUTORIAL COMPLETE',
      PALETTE.amber,
      '20px',
    );
    this.spawnFloatingText(
      this.player.x,
      this.player.y - 74,
      'SECTOR OPEN',
      PALETTE.cyanBright,
      '15px',
    );
  }

  /** Guide card data for the HUD. Null once the sandbox tutorial is done. */
  getTutorialGuide(): {
    step: number;
    total: number;
    title: string;
    text: string;
    progress: string;
  } | null {
    if (!this.tutorialActive) return null;
    const step = TUTORIAL_STEPS[this.tutorialStepIndex];
    if (!step) return null;

    let progress = '';
    switch (step.id) {
      case 'move': {
        const moved = Math.min(
          TUTORIAL_CONFIG.moveDistance,
          Math.round(
            Phaser.Math.Distance.Between(
              this.player.x,
              this.player.y,
              this.tutorialStartX,
              this.tutorialStartY,
            ),
          ),
        );
        progress = `MOVED ${moved} / ${TUTORIAL_CONFIG.moveDistance}`;
        break;
      }
      case 'shoot': {
        const hull = this.tutorialTarget ? Math.ceil(this.tutorialTarget.health) : 0;
        progress = `TARGET HULL ${hull} / ${TUTORIAL_CONFIG.targetHealth}`;
        break;
      }
      case 'levelUp': {
        const need = xpForLevel(1);
        progress =
          gameState.level >= 2
            ? 'LEVEL 2  \u00b7  PICK UPGRADE'
            : `EXP ${Math.min(need, Math.floor(gameState.xp))} / ${need}`;
        break;
      }
      case 'factory':
        progress = `REACTORS ${this.factories.length > 0 ? 1 : 0} / 1`;
        break;
      case 'factoryUpgrade': {
        const level =
          this.factories.length > 0
            ? Math.max(...this.factories.map((factory) => factory.level))
            : 1;
        progress = `REACTOR LEVEL ${Math.min(2, level)} / 2`;
        break;
      }
      case 'buyTank':
        progress = `MINI SHIPS ${Math.min(1, this.countSupport('tank'))} / 1  \u00b7  ${gameState.credits} CR`;
        break;
      case 'commandTank': {
        const tank = this.supportUnits.find((unit) => unit.kind === 'tank');
        const order = tank ? tank.commandState.toUpperCase() : 'NONE';
        progress = `MINI SHIP ORDER ${order}`;
        break;
      }
      case 'bot': {
        const bot = this.tutorialBot;
        const hull = bot ? Math.ceil(bot.currentHealth) : 0;
        const maxHull = bot ? bot.maxHealthValue : ENEMY_CONFIG.maxHealth;
        const bounty = bot
          ? bot.bountyXp
          : ENEMY_CONFIG.bountyBaseXp +
            ENEMY_CONFIG.bountyPerLevelXp * Math.max(0, gameState.level - 1);
        progress = `RAIDER HULL ${hull} / ${maxHull}  \u00b7  BOUNTY ${bounty} XP`;
        break;
      }
    }

    return {
      step: this.tutorialStepIndex + 1,
      total: TUTORIAL_STEPS.length,
      title: step.title,
      text: step.text,
      progress,
    };
  }

  // -------------------------------------------------------------------------
  // Restart and cleanup
  // -------------------------------------------------------------------------

  /**
   * Freeze the arena while the HUD upgrade picker is open, then resume it.
   * Runs on every gameState change, including shield recharge ticks.
   */
  private handleStateChange(state: Readonly<GameState>): void {
    if (state.phase !== 'playing') return;

    if (state.pendingUpgrades > 0) {
      // Do not treat a pause during a held E as a factory tap on resume.
      this.commandHeldMs = 1000;
      this.reticle.setVisible(false);
      if (this.scene.isActive()) this.scene.pause();
    } else if (this.scene.isPaused()) {
      // Key releases during the pause are missed, so clear every held key.
      this.upKey.reset();
      this.leftKey.reset();
      this.downKey.reset();
      this.rightKey.reset();
      this.spaceKey.reset();
      this.enterKey.reset();
      this.upgradeKey.reset();
      this.buildKey.reset();
      this.tankKey.reset();
      this.planeKey.reset();
      this.toggleKey.reset();
      this.reticle.setVisible(true);
      this.scene.resume();
    }
  }

  /** HUD REJOIN button: start the next round after the short prompt delay. */
  private handleRejoinRequest(): void {
    if (this.restarting || gameState.alive) return;
    if (this.time.now - this.deathAtMs < TIMING.deathPromptDelayMs) return;
    this.restartRun();
  }

  private restartRun(): void {
    if (this.restarting) return;
    this.restarting = true;

    this.input.setDefaultCursor('default');
    this.scene.stop('HudScene');
    this.scene.restart();
  }

  private handleShutdown(): void {
    this.unsubscribeState?.();
    this.unsubscribeState = undefined;
    this.game.events.off(UNIT_UPGRADE_EVENT, this.handleUnitUpgradeRequest, this);
    this.game.events.off(ROUND_REJOIN_EVENT, this.handleRejoinRequest, this);
    this.input.off('pointerdown', this.handlePointerDown, this);
    this.tutorialBoundary = null;
    this.tutorialBoundaryLabel = null;
    this.tutorialTarget = null;
    this.tutorialBot = null;
    this.input.setDefaultCursor('default');
  }
}
