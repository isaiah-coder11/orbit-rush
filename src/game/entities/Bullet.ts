import Phaser from 'phaser';
import { isInsideArena } from '../world';

export interface BulletOptions {
  texture: string;
  speed: number;
  damage: number;
  radius: number;
  lifeMs: number;
  fromPlayer: boolean;
  /** Optional color tint, used for tank shells. */
  tint?: number;
}

/**
 * A straight-flying bullet. It is a plain class, not a Phaser GameObject
 * subclass, so collision checks stay simple and explicit in GameScene.
 */
export class Bullet {
  readonly fromPlayer: boolean;
  readonly damage: number;
  readonly radius: number;
  readonly sprite: Phaser.GameObjects.Image;
  dead = false;

  /** Position at the start of the last update, used for swept collision checks. */
  previousX: number;
  previousY: number;

  private readonly vx: number;
  private readonly vy: number;
  private lifeMs: number;

  constructor(scene: Phaser.Scene, x: number, y: number, angle: number, options: BulletOptions) {
    this.fromPlayer = options.fromPlayer;
    this.damage = options.damage;
    this.radius = options.radius;
    this.vx = Math.cos(angle) * options.speed;
    this.vy = Math.sin(angle) * options.speed;
    this.lifeMs = options.lifeMs;
    this.previousX = x;
    this.previousY = y;

    this.sprite = scene.add
      .image(x, y, options.texture)
      .setRotation(angle)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(26);
    if (options.tint !== undefined) this.sprite.setTint(options.tint);
  }

  get x(): number {
    return this.sprite.x;
  }

  get y(): number {
    return this.sprite.y;
  }

  update(dtSec: number): void {
    this.previousX = this.sprite.x;
    this.previousY = this.sprite.y;
    this.sprite.x += this.vx * dtSec;
    this.sprite.y += this.vy * dtSec;
    this.lifeMs -= dtSec * 1000;

    if (this.lifeMs <= 0) {
      this.dead = true;
      return;
    }

    // Remove bullets shortly after they leave the round arena.
    const margin = 40;
    if (!isInsideArena(this.sprite.x, this.sprite.y, -margin)) {
      this.dead = true;
    }
  }

  destroy(): void {
    this.sprite.destroy();
  }
}
