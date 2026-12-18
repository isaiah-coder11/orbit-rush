import Phaser from 'phaser';
import './style.css';
import { GAME_HEIGHT, GAME_WIDTH, PALETTE } from './game/config';
import { BootScene } from './game/scenes/BootScene';
import { GameScene } from './game/scenes/GameScene';
import { HudScene } from './game/scenes/HudScene';
import { MenuScene } from './game/scenes/MenuScene';

const gameConfig: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game',
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  backgroundColor: PALETTE.bgDeep,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: {
    antialias: true,
    roundPixels: false,
  },
  scene: [BootScene, MenuScene, GameScene, HudScene],
};

const game = new Phaser.Game(gameConfig);

// A small development-only handle for inspecting the game in the browser console.
// It is removed from production builds.
if (import.meta.env.DEV) {
  (window as Window & { __ROTOR_RUSH__?: Phaser.Game }).__ROTOR_RUSH__ = game;
}
