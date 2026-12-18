import Phaser from 'phaser';
import { cssColor, FACTORY_CONFIG, FONTS, formatXpRate, PALETTE, TEXTURES } from '../config';

export interface FactoryPrompt {
  text: string;
  color: number;
}

/**
 * A player-built orbital reactor station.
 *
 * It sits below the ships, has its own hull, and makes EXP orbs over time.
 * Raiders can target it and enemy bullets can destroy it. GameScene owns the
 * production timer and the upgrade rules; this class owns the visuals, the
 * hull bar and the text above it.
 */
export class Factory extends Phaser.GameObjects.Container {
  readonly collisionRadius = FACTORY_CONFIG.radius;
  readonly maxHealth = FACTORY_CONFIG.maxHealth;
  health: number = FACTORY_CONFIG.maxHealth;
  level = 1;
  /** Time saved toward the next EXP orb, in milliseconds. */
  productionMs = 0;

  private readonly baseImage: Phaser.GameObjects.Image;
  private readonly gear: Phaser.GameObjects.Image;
  private readonly healthBar: Phaser.GameObjects.Graphics;
  private readonly labelText: Phaser.GameObjects.Text;
  private readonly promptText: Phaser.GameObjects.Text;
  private promptKey = '';
  private hitFlashUntilMs = 0;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);

    this.baseImage = scene.add.image(0, 0, TEXTURES.factory);
    this.gear = scene.add.image(0, 0, TEXTURES.factoryGear);
    this.add([this.baseImage, this.gear]);
    this.setDepth(6);

    // Bars and labels sit on the scene root, above ships, so they stay
    // readable while ships fly over the reactor.
    this.healthBar = scene.add.graphics().setDepth(39);
    this.labelText = scene.add
      .text(x, y + FACTORY_CONFIG.labelOffsetY, '', {
        fontFamily: FONTS.mono,
        fontSize: '13px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.xp),
        stroke: '#03101a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(40);
    this.promptText = scene.add
      .text(x, y + FACTORY_CONFIG.promptOffsetY, '', {
        fontFamily: FONTS.mono,
        fontSize: '12px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.cyanBright),
        stroke: '#03101a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(40)
      .setVisible(false);

    scene.add.existing(this);
    this.refreshLabel();
    this.drawHealthBar();
  }

  /** XP in one production orb at the given level. */
  static orbValueForLevel(level: number): number {
    return FACTORY_CONFIG.orbValueBase + (level - 1) * FACTORY_CONFIG.orbValuePerLevel;
  }

  /** EXP per second a factory makes at the given level. */
  static xpPerSecForLevel(level: number): number {
    return (Factory.orbValueForLevel(level) * 1000) / FACTORY_CONFIG.productionIntervalMs;
  }

  /** XP in the next orb this factory will release. */
  get orbValue(): number {
    return Factory.orbValueForLevel(this.level);
  }

  get xpPerSec(): number {
    return Factory.xpPerSecForLevel(this.level);
  }

  setLevel(level: number): void {
    this.level = level;
    this.refreshLabel();
  }

  /** Spin the gear and clear the hit flash. Called every frame while alive. */
  update(dtSec: number, nowMs: number): void {
    this.gear.rotation += dtSec * (0.55 + this.level * 0.08);
    this.gear.setScale(1 + Math.sin(nowMs * 0.004) * 0.035);

    if (this.hitFlashUntilMs > 0 && nowMs >= this.hitFlashUntilMs) {
      this.baseImage.clearTint();
      this.gear.clearTint();
      this.hitFlashUntilMs = 0;
    }
  }

  /** Returns true when this hit destroyed the factory. */
  takeDamage(amount: number, nowMs: number): boolean {
    this.health = Math.max(0, this.health - amount);
    this.baseImage.setTintFill(0xffffff);
    this.gear.setTintFill(0xffffff);
    this.hitFlashUntilMs = nowMs + FACTORY_CONFIG.hitFlashMs;
    this.drawHealthBar();
    return this.health <= 0;
  }

  /** Show a short note above the reactor, or hide it with null. */
  setPrompt(prompt: FactoryPrompt | null): void {
    if (!prompt) {
      if (this.promptText.visible) this.promptText.setVisible(false);
      return;
    }

    const key = `${prompt.text}|${prompt.color}`;
    if (key === this.promptKey && this.promptText.visible) return;

    this.promptKey = key;
    this.promptText.setText(prompt.text).setColor(cssColor(prompt.color)).setVisible(true);
  }

  override destroy(fromScene?: boolean): void {
    this.healthBar.destroy();
    this.labelText.destroy();
    this.promptText.destroy();
    super.destroy(fromScene);
  }

  private refreshLabel(): void {
    this.labelText.setText(`REACTOR LV ${this.level}  \u2022  ${formatXpRate(this.xpPerSec)} XP/s`);
  }

  private drawHealthBar(): void {
    const g = this.healthBar;
    const width = FACTORY_CONFIG.healthBarWidth;
    const height = FACTORY_CONFIG.healthBarHeight;
    const x = this.x - width / 2;
    const y = this.y + FACTORY_CONFIG.healthBarOffsetY;

    g.clear();

    // Track and rim.
    g.fillStyle(0x02070d, 0.86);
    g.fillRoundedRect(x - 2, y - 2, width + 4, height + 4, 4);
    g.lineStyle(1, PALETTE.line, 0.9);
    g.strokeRoundedRect(x - 2, y - 2, width + 4, height + 4, 4);

    // Fill: green, amber, then red as the factory takes damage.
    const ratio = Phaser.Math.Clamp(this.health / this.maxHealth, 0, 1);
    if (ratio > 0) {
      const color = ratio > 0.5 ? PALETTE.xp : ratio > 0.25 ? PALETTE.amber : PALETTE.red;
      g.fillStyle(color, 1);
      g.fillRoundedRect(x, y, Math.max(3, width * ratio), height, 3);
    }
  }
}
