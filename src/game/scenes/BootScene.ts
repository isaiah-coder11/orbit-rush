import Phaser from 'phaser';
import { createTextures } from '../textures';

/**
 * First scene. It paints every procedural texture, then hands over to the menu.
 * There are no external assets, so there is nothing to load from disk.
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  create(): void {
    this.input.mouse?.disableContextMenu();
    createTextures(this);
    this.scene.start('MenuScene');
  }
}
