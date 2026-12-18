import Phaser from 'phaser';
import {
  cssColor,
  FONTS,
  GAME_HEIGHT,
  GAME_WIDTH,
  PALETTE,
  TEXTURES,
  TIMING,
} from '../config';
import { formatScore, gameState } from '../GameState';

const PREVIEW = { x: 930, y: 366 } as const;
const ENEMY_PREVIEW = { x: 1136, y: 154 } as const;
const START_BUTTON = { x: 72, y: 580, width: 280, height: 54 } as const;

/**
 * Minimal .io style title screen. Click LAUNCH SHIP, or press Space / Enter,
 * to start a round. The right side shows the procedural spaceship art.
 */
export class MenuScene extends Phaser.Scene {
  private previewCopter!: Phaser.GameObjects.Container;
  private previewThruster!: Phaser.GameObjects.Image;
  private previewEngineGlow!: Phaser.GameObjects.Image;

  private enemyCopter!: Phaser.GameObjects.Container;
  private enemyThruster!: Phaser.GameObjects.Image;
  private enemyEngineGlow!: Phaser.GameObjects.Image;

  private startButtonGraphics!: Phaser.GameObjects.Graphics;

  private started = false;

  constructor() {
    super('MenuScene');
  }

  create(): void {
    this.started = false;
    this.cameras.main.setBackgroundColor(PALETTE.bgDeep);
    this.input.setDefaultCursor('default');

    this.buildBackdrop();
    this.buildPreviewArt();
    this.buildCopy();
    this.buildStartButton();

    this.input.keyboard?.on('keydown-SPACE', this.startGame, this);
    this.input.keyboard?.on('keydown-ENTER', this.startGame, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);

    this.cameras.main.fadeIn(TIMING.menuFadeInMs, 5, 11, 20);
  }

  update(time: number): void {
    // Thruster flicker on the hero ship and the raider.
    const flicker = Math.sin(time * 0.02) * 0.12;
    this.previewThruster.setAlpha(0.62 + flicker * 0.5).setScale(1 + flicker * 0.35, 1);
    this.previewEngineGlow.setAlpha(0.55 + flicker).setScale(0.95 + flicker * 0.5, 0.95);
    this.enemyThruster.setAlpha(0.3 + flicker * 0.3).setScale(0.85 + flicker * 0.25, 0.85);
    this.enemyEngineGlow.setAlpha(0.42 - flicker * 0.6);

    // Gentle hover bob.
    this.previewCopter.y = PREVIEW.y + Math.sin(time * 0.0016) * 8;
    this.previewCopter.rotation = -0.35 + Math.sin(time * 0.0011) * 0.035;
    this.enemyCopter.y = ENEMY_PREVIEW.y + Math.sin(time * 0.0019 + 1.8) * 5;
    this.enemyCopter.rotation = 2.42 + Math.sin(time * 0.0013 + 0.6) * 0.05;
  }

  // -------------------------------------------------------------------------
  // Background and hero art
  // -------------------------------------------------------------------------

  private buildBackdrop(): void {
    this.add.tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, TEXTURES.grid).setOrigin(0).setDepth(0).setAlpha(0.95);

    // Distant planet, nebula glow and range ring behind the ships.
    const g = this.add.graphics().setDepth(1);
    g.fillStyle(0x6a3ea8, 0.1);
    g.fillCircle(PREVIEW.x + 10, PREVIEW.y + 10, 330);
    g.fillStyle(0x1b4a7a, 0.22);
    g.fillCircle(PREVIEW.x + 250, PREVIEW.y - 250, 150);
    g.fillStyle(0x326ea6, 0.6);
    g.fillCircle(PREVIEW.x + 250, PREVIEW.y - 250, 104);
    g.fillStyle(0x7cc6ef, 0.18);
    g.fillCircle(PREVIEW.x + 218, PREVIEW.y - 282, 44);
    g.lineStyle(2, PALETTE.cyan, 0.18);
    g.strokeCircle(PREVIEW.x, PREVIEW.y, 230);

    this.add
      .image(GAME_WIDTH / 2, GAME_HEIGHT / 2, TEXTURES.vignette)
      .setDisplaySize(GAME_WIDTH, GAME_HEIGHT)
      .setDepth(20)
      .setAlpha(0.75);
  }

  private buildPreviewArt(): void {
    const pad = this.add.graphics().setDepth(2);
    pad.fillStyle(0x040d18, 0.5);
    pad.fillCircle(PREVIEW.x, PREVIEW.y, 190);
    pad.lineStyle(1.5, 0xffffff, 0.07);
    pad.strokeCircle(PREVIEW.x, PREVIEW.y, 190);
    pad.lineStyle(1, 0xffffff, 0.045);
    pad.strokeCircle(PREVIEW.x, PREVIEW.y, 130);

    // Hero spaceship, built as a container so it bobs and turns as one piece.
    this.previewThruster = this.add
      .image(-50, 0, TEXTURES.thruster)
      .setOrigin(1, 0.5)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.6);
    this.previewEngineGlow = this.add
      .image(-43, 0, TEXTURES.thruster)
      .setOrigin(1, 0.5)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.5)
      .setScale(0.92, 0.9);
    const playerBody = this.add.image(0, 0, TEXTURES.shipPlayer);

    this.previewCopter = this.add
      .container(PREVIEW.x, PREVIEW.y, [this.previewThruster, this.previewEngineGlow, playerBody])
      .setDepth(6)
      .setScale(1.85)
      .setRotation(-0.35);

    // Escort ships from the player's fleet: a mini ship and a fighter.
    this.add
      .image(PREVIEW.x - 128, PREVIEW.y + 158, TEXTURES.supportTank)
      .setScale(1.6)
      .setRotation(-0.35)
      .setDepth(6);
    this.add
      .image(PREVIEW.x + 112, PREVIEW.y + 184, TEXTURES.supportPlane)
      .setScale(1.55)
      .setRotation(-0.35)
      .setDepth(6);

    // Two decorative player bullets flying toward the upper right.
    for (let i = 0; i < 2; i += 1) {
      this.add
        .image(PREVIEW.x + 127 + i * 60, PREVIEW.y - 47 - i * 22, TEXTURES.bulletPlayer)
        .setRotation(-0.35)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(5)
        .setAlpha(0.85 - i * 0.3);
    }

    // Small raider spaceship in the upper right.
    this.enemyThruster = this.add
      .image(-50, 0, TEXTURES.thruster)
      .setOrigin(1, 0.5)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.25);
    this.enemyEngineGlow = this.add
      .image(-43, 0, TEXTURES.thruster)
      .setOrigin(1, 0.5)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.42)
      .setScale(0.92, 0.9);
    const enemyBody = this.add.image(0, 0, TEXTURES.shipEnemy);

    this.enemyCopter = this.add
      .container(ENEMY_PREVIEW.x, ENEMY_PREVIEW.y, [
        this.enemyThruster,
        this.enemyEngineGlow,
        enemyBody,
      ])
      .setDepth(6)
      .setScale(0.85)
      .setRotation(2.42);
  }

  // -------------------------------------------------------------------------
  // Text, controls list and button
  // -------------------------------------------------------------------------

  private buildCopy(): void {
    const uiDepth = 30;

    this.add
      .text(72, 52, 'TOP-DOWN SPACE ARENA', {
        fontFamily: FONTS.mono,
        fontSize: '12px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.cyan, 0.9),
      })
      .setLetterSpacing(2.4)
      .setDepth(uiDepth);

    // Two-line title. ORBIT is white, RUSH is cyan.
    this.add
      .text(66, 82, 'ORBIT', {
        fontFamily: FONTS.display,
        fontSize: '100px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.white),
      })
      .setDepth(uiDepth);

    this.add
      .text(66, 174, 'RUSH', {
        fontFamily: FONTS.display,
        fontSize: '100px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.cyan),
      })
      .setDepth(uiDepth);

    this.add
      .text(72, 300, 'Fly. Fight. Rule the stars.', {
        fontFamily: FONTS.ui,
        fontSize: '18px',
        color: cssColor(PALETTE.muted),
      })
      .setDepth(uiDepth);

    this.add
      .text(
        1208,
        48,
        `BEST ${formatScore(gameState.bestScore)}  \u00b7  NEXT ROUND ${gameState.round + 1}  \u00b7  CAREER K/D ${gameState.careerKd}`,
        {
          fontFamily: FONTS.mono,
          fontSize: '11px',
          fontStyle: 'bold',
          color: cssColor(PALETTE.amber),
        },
      )
      .setOrigin(1, 0)
      .setLetterSpacing(1.2)
      .setDepth(uiDepth);

    // Flat controls list. Full details also show in the tutorial at run start.
    const panel = { x: 72, y: 342, width: 600, height: 192 } as const;
    const panelGfx = this.add.graphics().setDepth(25);
    panelGfx.fillStyle(0x0b1017, 0.55);
    panelGfx.fillRoundedRect(panel.x, panel.y, panel.width, panel.height, 12);
    panelGfx.lineStyle(1, 0xffffff, 0.07);
    panelGfx.strokeRoundedRect(panel.x + 0.5, panel.y + 0.5, panel.width - 1, panel.height - 1, 12);

    const keyX = 92;
    const descX = 188;
    const rows: Array<{ key: string; desc: string; size?: string }> = [
      { key: 'WASD', desc: 'Thrust your spaceship' },
      { key: 'MOUSE', desc: 'Aim at the cursor \u00b7 hold click to fire' },
      { key: 'F / E', desc: 'F: build reactor \u00b7 Tap E: upgrade reactor' },
      { key: 'HOLD E', desc: 'Escort ships MOVE to cursor \u00b7 release: HOLD \u00b7 click unit: upgrade', size: '11px' },
      { key: 'Q / R', desc: 'Q: mini ship (100 CR) \u00b7 R: fighter (200 CR)' },
      { key: 'T', desc: 'Switch all escort ships: AUTO / HOLD' },
    ];

    rows.forEach((row, index) => {
      const cy = panel.y + 26 + index * 28;
      this.add
        .text(keyX, cy, row.key, {
          fontFamily: FONTS.mono,
          fontSize: '11px',
          fontStyle: 'bold',
          color: cssColor(PALETTE.cyan),
        })
        .setOrigin(0, 0.5)
        .setLetterSpacing(0.4)
        .setDepth(uiDepth);
      this.add
        .text(descX, cy, row.desc, {
          fontFamily: FONTS.ui,
          fontSize: row.size ?? '12px',
          color: cssColor(PALETTE.white, 0.88),
        })
        .setOrigin(0, 0.5)
        .setDepth(uiDepth);
    });

    this.add
      .text(72, 550, 'Green orbs = EXP and UNIT EXP  \u00b7  Med-kits repair 30 hull', {
        fontFamily: FONTS.ui,
        fontSize: '11px',
        color: cssColor(PALETTE.muted, 0.85),
      })
      .setDepth(uiDepth);

    this.add
      .text(72, 690, 'v0.1  \u00b7  Single-player  \u00b7  Phaser 3 + TypeScript', {
        fontFamily: FONTS.mono,
        fontSize: '10px',
        color: cssColor(PALETTE.dim, 0.85),
      })
      .setLetterSpacing(0.4)
      .setDepth(uiDepth);
  }

  private buildStartButton(): void {
    const { x, y, width, height } = START_BUTTON;

    this.startButtonGraphics = this.add.graphics();
    this.drawStartButton(false);

    const label = this.add
      .text(width / 2, height / 2 + 1, 'LAUNCH SHIP', {
        fontFamily: FONTS.ui,
        fontSize: '17px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.bgDeep),
      })
      .setOrigin(0.5)
      .setLetterSpacing(0.8);

    const button = this.add.container(x, y, [this.startButtonGraphics, label]).setDepth(30);

    button.setInteractive({
      hitArea: new Phaser.Geom.Rectangle(0, 0, width, height),
      hitAreaCallback: Phaser.Geom.Rectangle.Contains,
      useHandCursor: true,
    });
    button.on('pointerover', () => this.drawStartButton(true));
    button.on('pointerout', () => this.drawStartButton(false));
    button.on('pointerup', () => this.startGame());

    this.add
      .text(x + width + 18, y + height / 2, 'or press SPACE / ENTER', {
        fontFamily: FONTS.mono,
        fontSize: '11px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.muted, 0.9),
      })
      .setOrigin(0, 0.5)
      .setDepth(30);
  }

  private drawStartButton(hovered: boolean): void {
    const { width, height } = START_BUTTON;
    const g = this.startButtonGraphics;
    g.clear();
    g.fillStyle(hovered ? 0x8af6f2 : PALETTE.cyan, 1);
    g.fillRoundedRect(0, 0, width, height, 10);
  }

  // -------------------------------------------------------------------------
  // Start and cleanup
  // -------------------------------------------------------------------------

  private startGame(): void {
    if (this.started) return;
    this.started = true;
    this.input.setDefaultCursor('default');

    this.cameras.main.fadeOut(TIMING.menuFadeOutMs, 5, 11, 20);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.scene.start('GameScene');
    });
  }

  private handleShutdown(): void {
    this.input.keyboard?.off('keydown-SPACE', this.startGame, this);
    this.input.keyboard?.off('keydown-ENTER', this.startGame, this);
  }
}
