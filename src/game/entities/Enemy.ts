import Phaser from 'phaser';
import { COPTER_ART, cssColor, ENEMY_CONFIG, FONTS, PALETTE, TEXTURES } from '../config';
import { clampToArena } from '../world';
import { Copter } from './Copter';

type EnemyMode = 'wander' | 'chase';

interface EnemyTarget {
  x: number;
  y: number;
  alive: boolean;
}

interface EnemyCallbacks {
  onFire: (x: number, y: number, angle: number) => void;
}

/**
 * A simple AI raider ship with two modes:
 *  - wander: fly between random points near the current position
 *  - chase:  head for the player, then orbit and shoot from a distance
 *
 * It loses the player if the distance grows past loseRange, or if the player dies.
 */
export class Enemy extends Copter {
  mode: EnemyMode = 'wander';
  /** EXP dropped when this enemy is destroyed. Shown above its head. */
  readonly bountyXp: number;

  private readonly maxHealth = ENEMY_CONFIG.maxHealth;
  private health: number = ENEMY_CONFIG.maxHealth;
  private readonly callbacks: EnemyCallbacks;
  private readonly healthBar: Phaser.GameObjects.Graphics;
  private readonly bountyLabel: Phaser.GameObjects.Text;
  private readonly orbitSign: 1 | -1;

  private roamX = 0;
  private roamY = 0;
  private fireTimerMs: number;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    callbacks: EnemyCallbacks,
    bountyXp: number = ENEMY_CONFIG.bountyBaseXp,
  ) {
    super(scene, x, y, TEXTURES.shipEnemy, ENEMY_CONFIG.radius, 20);

    this.callbacks = callbacks;
    this.bountyXp = bountyXp;
    this.orbitSign = Math.random() < 0.5 ? 1 : -1;
    this.rotation = Math.random() * Math.PI * 2;
    this.fireTimerMs = Phaser.Math.Between(ENEMY_CONFIG.firstShotDelayMinMs, ENEMY_CONFIG.firstShotDelayMaxMs);

    // The health bar is a separate, unrotated object so it stays readable
    // while the ship turns.
    this.healthBar = scene.add.graphics().setDepth(40);
    this.bountyLabel = scene.add
      .text(x, y - ENEMY_CONFIG.healthBarOffsetY - 15, `${bountyXp} XP`, {
        fontFamily: FONTS.mono,
        fontSize: '13px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.amber),
        stroke: '#03101a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(41);
    this.pickRoamTarget();
    this.redrawHealthBar();
    this.updateHealthBarPosition();
  }

  update(dtSec: number, nowMs: number, target: EnemyTarget): void {
    const dx = target.x - this.x;
    const dy = target.y - this.y;
    const distance = Math.hypot(dx, dy);
    const angleToTarget = Math.atan2(dy, dx);

    this.updateMode(target.alive, distance);

    let targetX: number;
    let targetY: number;
    let speedLimit: number;

    if (this.mode === 'wander') {
      if (Math.hypot(this.roamX - this.x, this.roamY - this.y) < ENEMY_CONFIG.wanderArriveRadius) {
        this.pickRoamTarget();
      }
      targetX = this.roamX;
      targetY = this.roamY;
      speedLimit = ENEMY_CONFIG.maxSpeed * ENEMY_CONFIG.wanderSpeedFactor;
    } else {
      speedLimit = ENEMY_CONFIG.maxSpeed;

      if (distance > ENEMY_CONFIG.preferredRange + ENEMY_CONFIG.orbitBuffer) {
        // Too far away: close in on the player.
        targetX = target.x;
        targetY = target.y;
      } else {
        // Close enough: fly toward a point at 90 degrees around the player.
        // This makes the raider circle the player instead of ramming them.
        const orbitAngle = angleToTarget + (this.orbitSign * Math.PI) / 2;
        targetX = target.x + Math.cos(orbitAngle) * ENEMY_CONFIG.preferredRange;
        targetY = target.y + Math.sin(orbitAngle) * ENEMY_CONFIG.preferredRange;
      }

      this.fireTimerMs = Math.max(0, this.fireTimerMs - dtSec * 1000);
      if (target.alive && distance <= ENEMY_CONFIG.fireRange && this.fireTimerMs <= 0) {
        this.fire(angleToTarget);
        this.fireTimerMs = Phaser.Math.Between(ENEMY_CONFIG.fireCooldownMinMs, ENEMY_CONFIG.fireCooldownMaxMs);
      }
    }

    const desiredAngle = Math.atan2(targetY - this.y, targetX - this.x);
    this.turnToward(desiredAngle, ENEMY_CONFIG.turnRate, dtSec);
    this.accelerate(this.rotation, ENEMY_CONFIG.acceleration, speedLimit, dtSec);

    this.integrate(dtSec);
    this.constrainToCircle(ENEMY_CONFIG.worldMargin);
    this.updateEngineGlow(nowMs);
    this.updateHitFlash(nowMs);
    this.updateHealthBarPosition();
  }

  /** Current hull, shown on the tutorial guide while fighting the training raider. */
  get currentHealth(): number {
    return this.health;
  }

  get maxHealthValue(): number {
    return this.maxHealth;
  }

  /** Returns true when this hit destroyed the enemy. */
  takeDamage(amount: number, nowMs: number): boolean {
    this.health = Math.max(0, this.health - amount);
    this.flashWhite(nowMs, ENEMY_CONFIG.hitFlashMs);
    this.redrawHealthBar();
    return this.health <= 0;
  }

  override destroy(fromScene?: boolean): void {
    this.healthBar.destroy();
    this.bountyLabel.destroy();
    super.destroy(fromScene);
  }

  private updateMode(playerAlive: boolean, distance: number): void {
    if (!playerAlive) {
      if (this.mode === 'chase') {
        this.mode = 'wander';
        this.pickRoamTarget();
      }
      return;
    }

    if (this.mode === 'wander' && distance <= ENEMY_CONFIG.detectRange) {
      this.mode = 'chase';
      this.fireTimerMs = Phaser.Math.Between(ENEMY_CONFIG.firstShotDelayMinMs, ENEMY_CONFIG.firstShotDelayMaxMs);
    } else if (this.mode === 'chase' && distance >= ENEMY_CONFIG.loseRange) {
      this.mode = 'wander';
      this.pickRoamTarget();
    }
  }

  private pickRoamTarget(): void {
    const angle = Math.random() * Math.PI * 2;
    const distance = Phaser.Math.Between(ENEMY_CONFIG.wanderRadialMin, ENEMY_CONFIG.wanderRadialMax);
    const margin = ENEMY_CONFIG.spawnMargin + 40;
    const point = clampToArena(this.x + Math.cos(angle) * distance, this.y + Math.sin(angle) * distance, margin);
    this.roamX = point.x;
    this.roamY = point.y;
  }

  private fire(angleToTarget: number): void {
    const angle = angleToTarget + Phaser.Math.FloatBetween(-ENEMY_CONFIG.aimJitter, ENEMY_CONFIG.aimJitter);
    const muzzleX = this.x + Math.cos(angle) * (COPTER_ART.noseOffset - 4);
    const muzzleY = this.y + Math.sin(angle) * (COPTER_ART.noseOffset - 4);
    this.callbacks.onFire(muzzleX, muzzleY, angle);
  }

  private redrawHealthBar(): void {
    const g = this.healthBar;
    const width = ENEMY_CONFIG.healthBarWidth;
    const height = ENEMY_CONFIG.healthBarHeight;

    g.clear();
    if (this.health >= this.maxHealth) return;

    g.fillStyle(0x02070d, 0.8);
    g.fillRoundedRect(-width / 2 - 1, -1, width + 2, height + 2, 3);

    const ratio = Phaser.Math.Clamp(this.health / this.maxHealth, 0, 1);
    g.fillStyle(ratio > 0.5 ? PALETTE.amber : PALETTE.red, 1);
    g.fillRoundedRect(-width / 2, 0, Math.max(2, width * ratio), height, 2);
  }

  private updateHealthBarPosition(): void {
    this.healthBar.setPosition(this.x, this.y - ENEMY_CONFIG.healthBarOffsetY);
    this.bountyLabel.setPosition(this.x, this.y - ENEMY_CONFIG.healthBarOffsetY - 15);
  }
}
