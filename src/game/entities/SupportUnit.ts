import Phaser from 'phaser';
import {
  cssColor,
  FONTS,
  PALETTE,
  SUPPORT_CONFIG,
  supportDamageAt,
  supportFireIntervalAt,
  supportMaxHealthAt,
  supportUpgradeCostAt,
  TEXTURES,
  type SupportKind,
} from '../config';
import { clampToArena } from '../world';
import type { Enemy } from './Enemy';

export type { SupportKind };

/** Escort command states. MOVE and HOLD use the unit's assigned point. */
export type SupportCommandState = 'auto' | 'move' | 'hold';

const TAU = Math.PI * 2;

export interface SupportCallbacks {
  onFire: (x: number, y: number, angle: number, kind: SupportKind, damage: number) => void;
}

/**
 * A friendly support unit bought with credits.
 *
 * Mini ships and fighters share three command states: AUTO follows their
 * normal bot AI, MOVE drives to the commanded cursor point while E is held,
 * and HOLD keeps the unit at its assigned point after E is released. In AUTO,
 * fighters circle the player or their target.
 *
 * Unit level raises damage, fire rate and hull. Upgrades cost UNIT EXP.
 */
export class SupportUnit extends Phaser.GameObjects.Container {
  readonly kind: SupportKind;
  readonly slotIndex: number;
  readonly collisionRadius: number;
  level = 1;
  health: number;

  private commandOrder: SupportCommandState = 'auto';
  private assignedPosition: { x: number; y: number } | null = null;
  private vx = 0;
  private vy = 0;
  private fireTimerMs = 0;
  private readonly orbitSign: 1 | -1;
  private readonly bodyImage: Phaser.GameObjects.Image;
  private readonly healthBar: Phaser.GameObjects.Graphics;
  private readonly levelLabel: Phaser.GameObjects.Text;
  private readonly selectRing: Phaser.GameObjects.Graphics;
  private readonly callbacks: SupportCallbacks;
  private hitFlashUntilMs = 0;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    kind: SupportKind,
    slotIndex: number,
    callbacks: SupportCallbacks,
  ) {
    super(scene, x, y);

    const spec = SUPPORT_CONFIG[kind];
    this.kind = kind;
    this.slotIndex = slotIndex;
    this.collisionRadius = spec.radius;
    this.health = this.maxHealth;
    this.orbitSign = slotIndex % 2 === 0 ? 1 : -1;
    this.callbacks = callbacks;

    this.bodyImage = scene.add.image(0, 0, kind === 'tank' ? TEXTURES.supportTank : TEXTURES.supportPlane);
    this.add(this.bodyImage);

    this.selectRing = scene.add.graphics().setVisible(false);
    this.selectRing.lineStyle(2.5, PALETTE.amber, 0.95);
    this.selectRing.strokeCircle(0, 0, spec.radius + 10);
    this.add(this.selectRing);
    this.setDepth(kind === 'tank' ? 15 : 24);

    this.healthBar = scene.add.graphics().setDepth(40);
    this.levelLabel = scene.add
      .text(x, y, '', {
        fontFamily: FONTS.mono,
        fontSize: '10px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.muted),
        stroke: '#03101a',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(41);
    this.updateLevelLabel();
    scene.add.existing(this);
  }

  get maxLevel(): number {
    return SUPPORT_CONFIG.maxLevel;
  }

  get maxHealth(): number {
    return supportMaxHealthAt(this.kind, this.level);
  }

  get damage(): number {
    return supportDamageAt(this.kind, this.level);
  }

  get fireIntervalMs(): number {
    return supportFireIntervalAt(this.kind, this.level);
  }

  /** UNIT EXP cost for the next level, or null when the unit is at max level. */
  get upgradeCost(): number | null {
    return supportUpgradeCostAt(this.kind, this.level);
  }

  /** Current command state, for mini ships and fighters alike. */
  get commandState(): SupportCommandState {
    return this.commandOrder;
  }

  /** Assigned point for a unit in MOVE or HOLD, or null in AUTO. */
  get assignedPoint(): Readonly<{ x: number; y: number }> | null {
    return this.assignedPosition;
  }

  /** Order: MOVE to a cursor point while the player holds E. */
  orderMoveTo(x: number, y: number): void {
    const spot = clampToArena(x, y, SUPPORT_CONFIG[this.kind].worldMargin);
    this.assignedPosition = { x: spot.x, y: spot.y };
    this.setCommandState('move');
  }

  /** Order: HOLD the last assigned point, or this spot when none is set. */
  orderHold(): void {
    if (!this.assignedPosition) {
      this.assignedPosition = { x: this.x, y: this.y };
    }
    this.setCommandState('hold');
  }

  /** Order: HOLD the current spot. */
  orderHoldHere(): void {
    this.assignedPosition = { x: this.x, y: this.y };
    this.setCommandState('hold');
  }

  /** Order: return to normal bot AI. */
  orderAuto(): void {
    this.assignedPosition = null;
    this.setCommandState('auto');
  }

  private setCommandState(state: SupportCommandState): void {
    if (this.commandOrder === state) return;
    this.commandOrder = state;
    this.updateLevelLabel();
  }

  /** Apply one upgrade level and repair the unit to full hull. */
  applyUpgrade(): boolean {
    if (this.level >= SUPPORT_CONFIG.maxLevel) return false;
    this.level += 1;
    this.health = this.maxHealth;
    this.redrawHealthBar();
    this.updateLevelLabel();
    return true;
  }

  setSelected(selected: boolean): void {
    this.selectRing.setVisible(selected);
  }

  /** Advance movement, aiming, firing and hit-flash cleanup for this unit. */
  update(
    dtSec: number,
    nowMs: number,
    playerX: number,
    playerY: number,
    enemies: readonly Enemy[],
    formationBaseAngle: number,
  ): void {
    const spec = SUPPORT_CONFIG[this.kind];

    // Pick the closest enemy inside engage range.
    let target: Enemy | null = null;
    let bestDistanceSq = spec.engageRange * spec.engageRange;
    for (const enemy of enemies) {
      const dx = enemy.x - this.x;
      const dy = enemy.y - this.y;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq <= bestDistanceSq) {
        bestDistanceSq = distanceSq;
        target = enemy;
      }
    }

    // AUTO units hold a slowly orbiting spot near the player and chase targets.
    // Commanded units (mini ships and fighters) only travel to their assigned
    // point and never follow the player or chase enemies.
    const followAngle = formationBaseAngle + (this.slotIndex * TAU) / spec.maxCount;
    let desiredX = playerX + Math.cos(followAngle) * spec.followRadius;
    let desiredY = playerY + Math.sin(followAngle) * spec.followRadius;
    let faceAngle: number | null = null;

    if (this.commandOrder !== 'auto') {
      // MOVE and HOLD units travel only to their assigned point.
      const spot = this.assignedPosition
        ? clampToArena(this.assignedPosition.x, this.assignedPosition.y, spec.worldMargin)
        : { x: this.x, y: this.y };
      desiredX = spot.x;
      desiredY = spot.y;
      // Commanded units keep their point, but turn to fire at a target in range.
      if (target) {
        faceAngle = Math.atan2(target.y - this.y, target.x - this.x);
      }
    } else if (target) {
      const toTargetX = target.x - this.x;
      const toTargetY = target.y - this.y;
      const targetDistance = Math.hypot(toTargetX, toTargetY);
      faceAngle = Math.atan2(toTargetY, toTargetX);

      if (this.kind === 'plane') {
        // Circle the target at preferred range. If it is too far, fly toward it first.
        if (targetDistance > spec.range) {
          desiredX = target.x - Math.cos(faceAngle) * spec.preferredRange;
          desiredY = target.y - Math.sin(faceAngle) * spec.preferredRange;
        } else {
          const orbitAngle = faceAngle + (this.orbitSign * Math.PI) / 2;
          desiredX = target.x + Math.cos(orbitAngle) * spec.preferredRange;
          desiredY = target.y + Math.sin(orbitAngle) * spec.preferredRange;
        }
      } else if (targetDistance > spec.preferredRange) {
        // Tanks close in, then hold still and keep firing.
        desiredX = target.x;
        desiredY = target.y;
      } else {
        desiredX = this.x;
        desiredY = this.y;
      }
    }

    // Move toward the desired point with simple acceleration and drag.
    const moveX = desiredX - this.x;
    const moveY = desiredY - this.y;
    const moveDistance = Math.hypot(moveX, moveY);
    const arriveRadius = this.commandOrder !== 'auto' ? 12 : this.kind === 'plane' ? 24 : 16;

    if (moveDistance > arriveRadius) {
      this.vx += (moveX / moveDistance) * spec.acceleration * dtSec;
      this.vy += (moveY / moveDistance) * spec.acceleration * dtSec;
      const speed = Math.hypot(this.vx, this.vy);
      if (speed > spec.maxSpeed) {
        const scale = spec.maxSpeed / speed;
        this.vx *= scale;
        this.vy *= scale;
      }
    } else {
      const damping = Math.exp(-spec.drag * dtSec);
      this.vx *= damping;
      this.vy *= damping;
      if (Math.hypot(this.vx, this.vy) < 2) {
        this.vx = 0;
        this.vy = 0;
      }
    }

    this.x += this.vx * dtSec;
    this.y += this.vy * dtSec;

    const clamped = clampToArena(this.x, this.y, spec.worldMargin);
    if (clamped.x !== this.x || clamped.y !== this.y) {
      this.x = clamped.x;
      this.y = clamped.y;
      this.vx *= 0.25;
      this.vy *= 0.25;
    }

    // Face the target while fighting; otherwise face the direction of travel.
    if (faceAngle === null && Math.hypot(this.vx, this.vy) > 20) {
      faceAngle = Math.atan2(this.vy, this.vx);
    }
    if (faceAngle !== null) {
      this.rotation = Phaser.Math.Angle.RotateTo(this.rotation, faceAngle, spec.turnRate * dtSec);
    }

    // Fire when a target is in range and the barrel or nose is lined up.
    this.fireTimerMs = Math.max(0, this.fireTimerMs - dtSec * 1000);
    if (target) {
      const aimAngle = Math.atan2(target.y - this.y, target.x - this.x);
      const aligned = Math.abs(Phaser.Math.Angle.Wrap(aimAngle - this.rotation)) < 0.22;
      const targetDistance = Phaser.Math.Distance.Between(this.x, this.y, target.x, target.y);
      if (targetDistance <= spec.range && aligned && this.fireTimerMs <= 0) {
        this.fireTimerMs = this.fireIntervalMs;
        const muzzleDistance = spec.radius + (this.kind === 'tank' ? 22 : 14);
        this.callbacks.onFire(
          this.x + Math.cos(this.rotation) * muzzleDistance,
          this.y + Math.sin(this.rotation) * muzzleDistance,
          this.rotation,
          this.kind,
          this.damage,
        );
      }
    }

    if (this.hitFlashUntilMs > 0 && nowMs >= this.hitFlashUntilMs) {
      this.bodyImage.clearTint();
      this.hitFlashUntilMs = 0;
    }

    this.updateHealthBarPosition();
  }

  /** Returns true when this hit destroyed the unit. */
  takeDamage(amount: number, nowMs: number): boolean {
    this.health = Math.max(0, this.health - amount);
    this.bodyImage.setTintFill(0xffffff);
    this.hitFlashUntilMs = nowMs + SUPPORT_CONFIG[this.kind].hitFlashMs;
    this.redrawHealthBar();
    return this.health <= 0;
  }

  override destroy(fromScene?: boolean): void {
    this.healthBar.destroy();
    this.levelLabel.destroy();
    super.destroy(fromScene);
  }

  private updateLevelLabel(): void {
    const stateLabel = this.commandOrder.toUpperCase();
    const stateColor =
      this.commandOrder === 'move'
        ? PALETTE.cyanBright
        : this.commandOrder === 'hold'
          ? PALETTE.amber
          : this.level > 1
            ? PALETTE.amber
            : PALETTE.muted;
    this.levelLabel.setText(`${stateLabel}  LV ${this.level}`).setColor(cssColor(stateColor));
    this.updateHealthBarPosition();
  }

  private redrawHealthBar(): void {
    const g = this.healthBar;
    const width = 44;
    const height = 5;

    g.clear();
    if (this.health >= this.maxHealth) return;

    g.fillStyle(0x02070d, 0.84);
    g.fillRoundedRect(-width / 2 - 1, -1, width + 2, height + 2, 3);

    const ratio = Phaser.Math.Clamp(this.health / this.maxHealth, 0, 1);
    g.fillStyle(ratio > 0.5 ? PALETTE.cyan : ratio > 0.25 ? PALETTE.amber : PALETTE.red, 1);
    g.fillRoundedRect(-width / 2, 0, Math.max(2, width * ratio), height, 2);
  }

  private updateHealthBarPosition(): void {
    const offsetY = this.kind === 'tank' ? 42 : 44;
    this.healthBar.setPosition(this.x, this.y - offsetY);
    this.levelLabel.setPosition(this.x, this.y - offsetY - 12);
  }
}
