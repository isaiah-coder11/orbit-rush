import Phaser from 'phaser';
import { TEXTURES, WORLD } from '../config';

/**
 * Shared base for every spaceship.
 *
 * It owns the procedural visuals (hull and engine glow) and the simple
 * arcade flight model. Player and Enemy add their own controls and rules.
 */
export abstract class Copter extends Phaser.GameObjects.Container {
  vx = 0;
  vy = 0;
  readonly collisionRadius: number;

  protected readonly bodyImage: Phaser.GameObjects.Image;
  protected readonly engineGlow: Phaser.GameObjects.Image;

  private hitFlashUntilMs = 0;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    bodyTexture: string,
    collisionRadius: number,
    depth = 20,
  ) {
    super(scene, x, y);

    this.collisionRadius = collisionRadius;

    // Art faces right at rotation 0. Engine glow sits at the rear nozzles
    // and is added first so it renders behind the hull.
    this.engineGlow = scene.add
      .image(-43, 0, TEXTURES.thruster)
      .setOrigin(1, 0.5)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.46)
      .setScale(0.92, 0.9);
    this.bodyImage = scene.add.image(0, 0, bodyTexture);

    this.add([this.engineGlow, this.bodyImage]);
    this.setDepth(depth);
    scene.add.existing(this);
  }

  /** Rotate toward an angle at a fixed rate, using the shortest turn. */
  protected turnToward(targetAngle: number, turnRate: number, dtSec: number): void {
    this.rotation = Phaser.Math.Angle.RotateTo(this.rotation, targetAngle, turnRate * dtSec);
  }

  /** Push forward along the given angle and cap the speed. */
  protected accelerate(angle: number, acceleration: number, maxSpeed: number, dtSec: number): void {
    this.vx += Math.cos(angle) * acceleration * dtSec;
    this.vy += Math.sin(angle) * acceleration * dtSec;

    const speedSq = this.vx * this.vx + this.vy * this.vy;
    if (speedSq > maxSpeed * maxSpeed) {
      const scale = maxSpeed / Math.sqrt(speedSq);
      this.vx *= scale;
      this.vy *= scale;
    }
  }

  /** Exponential slowdown when not accelerating. */
  protected applyDrag(drag: number, dtSec: number): void {
    const damping = Math.exp(-drag * dtSec);
    this.vx *= damping;
    this.vy *= damping;

    if (Math.hypot(this.vx, this.vy) < 2) {
      this.vx = 0;
      this.vy = 0;
    }
  }

  protected integrate(dtSec: number): void {
    this.x += this.vx * dtSec;
    this.y += this.vy * dtSec;
  }

  /** Keep the ship inside the round arena and stop motion through the rim. */
  protected constrainToCircle(margin: number): void {
    const maxRadius = WORLD.radius - margin;
    const dx = this.x - WORLD.centerX;
    const dy = this.y - WORLD.centerY;
    const distance = Math.hypot(dx, dy);

    if (distance <= maxRadius || distance === 0) return;

    const nx = dx / distance;
    const ny = dy / distance;
    this.x = WORLD.centerX + nx * maxRadius;
    this.y = WORLD.centerY + ny * maxRadius;

    // Remove only the outward part of the velocity, so the copter can slide
    // along the rim instead of sticking to it.
    const outward = this.vx * nx + this.vy * ny;
    if (outward > 0) {
      this.vx -= nx * outward;
      this.vy -= ny * outward;
    }
  }

  /** Flicker the rear engine glow. Extra boost brightens it for the player. */
  protected updateEngineGlow(nowMs: number, boost = 0): void {
    const flicker = Math.sin(nowMs * 0.035 + this.x * 0.013) * 0.07;
    this.engineGlow.setAlpha(Phaser.Math.Clamp(0.46 + boost + flicker, 0, 1));
    this.engineGlow.setScale(0.92 + boost * 0.7 + flicker * 0.5, 0.9);
  }

  protected flashWhite(nowMs: number, durationMs: number): void {
    this.bodyImage.setTintFill(0xffffff);
    this.hitFlashUntilMs = nowMs + durationMs;
  }

  protected updateHitFlash(nowMs: number): void {
    if (this.hitFlashUntilMs > 0 && nowMs >= this.hitFlashUntilMs) {
      this.bodyImage.clearTint();
      this.hitFlashUntilMs = 0;
    }
  }
}
