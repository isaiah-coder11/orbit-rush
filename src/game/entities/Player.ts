import Phaser from 'phaser';
import { COPTER_ART, PLAYER_CONFIG, TEXTURES } from '../config';
import { Copter } from './Copter';

/**
 * The player's spaceship.
 *
 * The mouse sets the aim angle. W/A/S/D fly the ship in any direction.
 * GameScene reads the input and passes it here.
 */
export class Player extends Copter {
  /** Angle from the ship toward the aim point, in radians. */
  aimAngle = 0;

  private readonly thruster: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, TEXTURES.shipPlayer, PLAYER_CONFIG.radius, 22);

    // Engine flame: anchored at the tail, extending backward. Added first so
    // it renders behind the body.
    this.thruster = scene.add
      .image(-46, 0, TEXTURES.thruster)
      .setOrigin(1, 0.5)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0);
    this.addAt(this.thruster, 0);
  }

  updateFlight(
    dtSec: number,
    nowMs: number,
    aimX: number,
    aimY: number,
    moveX: number,
    moveY: number,
    maxSpeed: number,
  ): void {
    this.aimAngle = Math.atan2(aimY - this.y, aimX - this.x);
    this.turnToward(this.aimAngle, PLAYER_CONFIG.turnRate, dtSec);

    // moveX / moveY come from W/A/S/D: -1, 0 or 1 on each axis.
    const moveLength = Math.hypot(moveX, moveY);
    const moving = moveLength > 0;

    if (moving) {
      const moveAngle = Math.atan2(moveY / moveLength, moveX / moveLength);
      this.accelerate(moveAngle, PLAYER_CONFIG.acceleration, maxSpeed, dtSec);
    } else {
      this.applyDrag(PLAYER_CONFIG.drag, dtSec);
    }

    this.integrate(dtSec);
    this.constrainToCircle(COPTER_ART.worldMargin);
    this.updateEngineGlow(nowMs, moving ? 0.32 : 0);

    // Fade the engine flame in and out and make it flicker a little.
    const blend = 1 - Math.exp(-14 * dtSec);
    this.thruster.alpha = Phaser.Math.Linear(this.thruster.alpha, moving ? 0.9 : 0, blend);
    this.thruster.scaleX = 0.9 + this.thruster.alpha * 0.18 + Math.sin(nowMs * 0.04) * 0.04 * this.thruster.alpha;

    this.updateHitFlash(nowMs);
  }

  /** World position where a newly fired bullet leaves the ship. */
  getNosePosition(angle: number): { x: number; y: number } {
    return {
      x: this.x + Math.cos(angle) * COPTER_ART.noseOffset,
      y: this.y + Math.sin(angle) * COPTER_ART.noseOffset,
    };
  }

  flashHit(nowMs: number): void {
    this.flashWhite(nowMs, PLAYER_CONFIG.hitFlashMs);
  }
}
