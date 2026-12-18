import Phaser from 'phaser';
import { COPTER_ART, COPTER_COLORS, cssColor, PALETTE, TEXTURES, type CopterPalette } from './config';

type DrawFunction = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
type GradientStop = readonly [offset: number, color: string];

const TAU = Math.PI * 2;

/**
 * All game art is painted into canvas textures here at boot time.
 * No image files are loaded.
 */
export function createTextures(scene: Phaser.Scene): void {
  paintTexture(scene, TEXTURES.grid, 160, 160, paintGrid);
  paintTexture(scene, TEXTURES.vignette, 640, 360, paintVignette);
  paintTexture(scene, TEXTURES.spark, 24, 24, paintSpark);
  paintTexture(scene, TEXTURES.ring, 192, 192, paintRing);
  paintTexture(scene, TEXTURES.bulletPlayer, 40, 24, (ctx, w, h) => paintBullet(ctx, w, h, PALETTE.cyan, PALETTE.cyanBright));
  paintTexture(scene, TEXTURES.bulletEnemy, 40, 24, (ctx, w, h) => paintBullet(ctx, w, h, PALETTE.orange, 0xffe3a8));
  paintTexture(scene, TEXTURES.rotor, 188, 188, paintRotor);
  paintTexture(scene, TEXTURES.tailRotor, 40, 40, paintTailRotor);
  paintTexture(scene, TEXTURES.thruster, 96, 48, paintThruster);
  paintTexture(scene, TEXTURES.reticle, 64, 64, paintReticle);
  paintTexture(scene, TEXTURES.pickupHealth, 72, 72, paintPickup);
  paintTexture(scene, TEXTURES.pickupXp, 64, 64, paintXpOrb);
  paintTexture(scene, TEXTURES.factory, 112, 112, paintFactory);
  paintTexture(scene, TEXTURES.factoryGear, 60, 60, paintFactoryGear);
  paintTexture(scene, TEXTURES.supportTank, 80, 58, paintSupportTank);
  paintTexture(scene, TEXTURES.supportPlane, 96, 72, paintSupportPlane);
  paintTexture(scene, TEXTURES.shipPlayer, COPTER_ART.bodyWidth, COPTER_ART.bodyHeight, (ctx, w, h) =>
    paintSpaceship(ctx, w, h, COPTER_COLORS.player),
  );
  paintTexture(scene, TEXTURES.shipEnemy, COPTER_ART.bodyWidth, COPTER_ART.bodyHeight, (ctx, w, h) =>
    paintSpaceship(ctx, w, h, COPTER_COLORS.enemy),
  );
}

function paintTexture(scene: Phaser.Scene, key: string, width: number, height: number, draw: DrawFunction): void {
  if (scene.textures.exists(key)) return;

  const texture = scene.textures.createCanvas(key, width, height);
  if (!texture) throw new Error(`Could not create canvas texture "${key}"`);

  const ctx = texture.getContext();
  ctx.clearRect(0, 0, width, height);
  draw(ctx, width, height);
  texture.refresh();
}

function linear(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: readonly GradientStop[],
): CanvasGradient {
  const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

function radial(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  stops: readonly GradientStop[],
): CanvasGradient {
  const gradient = ctx.createRadialGradient(cx, cy, innerRadius, cx, cy, outerRadius);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

function circlePath(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

// ---------------------------------------------------------------------------
// Background and effects
// ---------------------------------------------------------------------------

function paintGrid(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.fillStyle = '#040712';
  ctx.fillRect(0, 0, width, height);

  // Soft blue and violet nebula haze.
  ctx.fillStyle = radial(ctx, width * 0.25, height * 0.3, 4, 95, [
    [0, 'rgba(42, 76, 146, 0.16)'],
    [1, 'rgba(42, 76, 146, 0)'],
  ]);
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = radial(ctx, width * 0.82, height * 0.78, 2, 80, [
    [0, 'rgba(105, 48, 156, 0.13)'],
    [1, 'rgba(105, 48, 156, 0)'],
  ]);
  ctx.fillRect(0, 0, width, height);

  // Very faint sector grid for a tactical star-map look.
  ctx.strokeStyle = 'rgba(92, 132, 200, 0.055)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const position of [0.5, 80.5]) {
    ctx.moveTo(position, 0);
    ctx.lineTo(position, height);
    ctx.moveTo(0, position);
    ctx.lineTo(width, position);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(92, 132, 200, 0.08)';
  ctx.beginPath();
  ctx.moveTo(0.5, 0);
  ctx.lineTo(0.5, height);
  ctx.moveTo(0, 0.5);
  ctx.lineTo(width, 0.5);
  ctx.stroke();

  // Seeded stars, kept inside the tile edges so the repeat stays clean.
  const rng = new Phaser.Math.RandomDataGenerator(['orbit-stars-v1']);
  const starTints = ['255, 255, 255', '185, 235, 255', '225, 205, 255', '255, 232, 190'];
  for (let i = 0; i < 46; i += 1) {
    const x = rng.realInRange(5, width - 5);
    const y = rng.realInRange(5, height - 5);
    const radius = rng.realInRange(0.35, 1.25);
    const tint = rng.pick(starTints);
    ctx.fillStyle = `rgba(${tint}, ${rng.realInRange(0.25, 0.85)})`;
    circlePath(ctx, x, y, radius);
    ctx.fill();
    if (radius > 1.02) {
      ctx.strokeStyle = `rgba(${tint}, 0.35)`;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(x - 3, y);
      ctx.lineTo(x + 3, y);
      ctx.moveTo(x, y - 3);
      ctx.lineTo(x, y + 3);
      ctx.stroke();
    }
  }
}

function paintVignette(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const gradient = radial(ctx, width / 2, height / 2, 100, 430, [
    [0, 'rgba(3, 8, 15, 0)'],
    [0.55, 'rgba(3, 8, 15, 0.06)'],
    [0.82, 'rgba(3, 8, 15, 0.42)'],
    [1, 'rgba(2, 5, 10, 0.88)'],
  ]);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

function paintSpark(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const gradient = radial(ctx, width / 2, height / 2, 0, width / 2, [
    [0, 'rgba(255, 255, 255, 1)'],
    [0.35, 'rgba(255, 255, 255, 0.85)'],
    [1, 'rgba(255, 255, 255, 0)'],
  ]);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

function paintRing(ctx: CanvasRenderingContext2D, width: number, _height: number): void {
  const center = width / 2;
  const gradient = radial(ctx, center, center, 46, 94, [
    [0, 'rgba(255, 255, 255, 0)'],
    [0.52, 'rgba(255, 255, 255, 0)'],
    [0.68, 'rgba(255, 255, 255, 0.95)'],
    [0.84, 'rgba(255, 255, 255, 0.3)'],
    [1, 'rgba(255, 255, 255, 0)'],
  ]);
  ctx.fillStyle = gradient;
  circlePath(ctx, center, center, 94);
  ctx.fill();
}

function paintBullet(ctx: CanvasRenderingContext2D, width: number, height: number, color: number, core: number): void {
  const cy = height / 2;
  const startX = 2;
  const endX = width - 2;

  ctx.save();
  ctx.shadowColor = cssColor(color, 0.95);
  ctx.shadowBlur = 8;
  ctx.fillStyle = linear(ctx, startX, 0, endX, 0, [
    [0, cssColor(color, 0)],
    [0.35, cssColor(color, 0.7)],
    [0.78, cssColor(color, 0.95)],
    [1, cssColor(core, 1)],
  ]);
  roundedRectPath(ctx, startX, cy - 2.6, width - 5, 5.2, 2.6);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = linear(ctx, 8, 0, width - 4, 0, [
    [0, cssColor(color, 0)],
    [0.6, cssColor(core, 0.8)],
    [1, 'rgba(255, 255, 255, 1)'],
  ]);
  roundedRectPath(ctx, 9, cy - 1.2, width - 15, 2.4, 1.2);
  ctx.fill();
}

function paintRotor(ctx: CanvasRenderingContext2D, width: number, _height: number): void {
  const c = width / 2;

  // Soft disc that hints at the swept area of the blades.
  ctx.fillStyle = radial(ctx, c, c, 8, 86, [
    [0, 'rgba(255, 255, 255, 0.03)'],
    [0.6, 'rgba(220, 248, 255, 0.045)'],
    [0.9, 'rgba(210, 245, 255, 0.11)'],
    [0.985, 'rgba(210, 245, 255, 0.04)'],
    [1, 'rgba(255, 255, 255, 0)'],
  ]);
  circlePath(ctx, c, c, 86);
  ctx.fill();

  // Four slightly blurred blades.
  ctx.save();
  ctx.translate(c, c);
  for (let i = 0; i < 4; i += 1) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2 + 0.3);
    ctx.fillStyle = linear(ctx, 10, 0, 86, 0, [
      [0, 'rgba(225, 248, 255, 0.1)'],
      [0.45, 'rgba(230, 250, 255, 0.36)'],
      [0.85, 'rgba(235, 252, 255, 0.52)'],
      [1, 'rgba(255, 255, 255, 0.22)'],
    ]);
    ctx.beginPath();
    ctx.ellipse(48, 0, 37, 4.6, 0, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(82, 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // Hub.
  ctx.fillStyle = 'rgba(4, 14, 24, 0.55)';
  circlePath(ctx, c, c, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(230, 250, 255, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
  circlePath(ctx, c, c, 2.2);
  ctx.fill();
}

function paintTailRotor(ctx: CanvasRenderingContext2D, width: number, _height: number): void {
  const c = width / 2;

  ctx.save();
  ctx.translate(c, c);
  for (const angle of [0, Math.PI / 2]) {
    ctx.save();
    ctx.rotate(angle);
    ctx.fillStyle = linear(ctx, 3, 0, 19, 0, [
      [0, 'rgba(255, 255, 255, 0.3)'],
      [0.5, 'rgba(230, 250, 255, 0.65)'],
      [1, 'rgba(255, 255, 255, 0.45)'],
    ]);
    ctx.beginPath();
    ctx.ellipse(11, 0, 8.5, 2.2, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  circlePath(ctx, c, c, 3.2);
  ctx.fill();
}

function paintThruster(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const cy = height / 2;

  ctx.save();
  ctx.shadowColor = cssColor(PALETTE.cyan, 0.9);
  ctx.shadowBlur = 12;
  ctx.fillStyle = linear(ctx, 2, 0, width - 6, 0, [
    [0, cssColor(PALETTE.cyan, 0)],
    [0.35, cssColor(PALETTE.cyan, 0.3)],
    [0.72, cssColor(PALETTE.cyan, 0.85)],
    [1, cssColor(PALETTE.cyanBright, 0.95)],
  ]);
  ctx.beginPath();
  ctx.ellipse(width * 0.52, cy, width * 0.44, 11, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = linear(ctx, width * 0.45, 0, width - 6, 0, [
    [0, 'rgba(255, 255, 255, 0)'],
    [0.55, 'rgba(255, 255, 255, 0.45)'],
    [1, 'rgba(255, 255, 255, 0.95)'],
  ]);
  ctx.beginPath();
  ctx.ellipse(width * 0.66, cy, width * 0.27, 4.5, 0, 0, TAU);
  ctx.fill();
}

function paintReticle(ctx: CanvasRenderingContext2D, width: number, _height: number): void {
  const c = width / 2;

  ctx.save();
  ctx.shadowColor = cssColor(PALETTE.cyan, 0.9);
  ctx.shadowBlur = 6;
  ctx.strokeStyle = 'rgba(238, 254, 255, 0.96)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';

  // Four broken-ring brackets at the diagonals.
  for (let i = 0; i < 4; i += 1) {
    const angle = Math.PI / 4 + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.arc(c, c, 21, angle - 0.38, angle + 0.38);
    ctx.stroke();
  }

  // Small ticks at the cardinal points.
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 4; i += 1) {
    const angle = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(angle) * 26, c + Math.sin(angle) * 26);
    ctx.lineTo(c + Math.cos(angle) * 29.5, c + Math.sin(angle) * 29.5);
    ctx.stroke();
  }

  // Inner ring and center dot.
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1.4;
  circlePath(ctx, c, c, 6.5);
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.fillStyle = '#ffffff';
  circlePath(ctx, c, c, 1.9);
  ctx.fill();
  ctx.restore();
}

function paintPickup(ctx: CanvasRenderingContext2D, width: number, _height: number): void {
  const c = width / 2;

  ctx.save();
  ctx.shadowColor = cssColor(PALETTE.green, 0.8);
  ctx.shadowBlur = 14;
  ctx.fillStyle = cssColor(PALETTE.green, 0.16);
  circlePath(ctx, c, c, 34);
  ctx.fill();

  ctx.strokeStyle = cssColor(PALETTE.green, 0.9);
  ctx.lineWidth = 2.2;
  circlePath(ctx, c, c, 27);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = linear(ctx, 0, 12, 0, 60, [
    [0, cssColor(0x1c9a6b, 0.96)],
    [1, cssColor(0x082e25, 0.97)],
  ]);
  circlePath(ctx, c, c, 23);
  ctx.fill();
  ctx.strokeStyle = 'rgba(215, 255, 235, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  ctx.shadowColor = cssColor(PALETTE.green, 1);
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#eafff3';
  roundedRectPath(ctx, c - 3.5, c - 12, 7, 24, 3.5);
  ctx.fill();
  roundedRectPath(ctx, c - 12, c - 3.5, 24, 7, 3.5);
  ctx.fill();
  ctx.restore();
}

function paintXpOrb(ctx: CanvasRenderingContext2D, width: number, _height: number): void {
  const c = width / 2;

  // Soft glow around the crystal.
  ctx.fillStyle = radial(ctx, c, c, 2, 31, [
    [0, cssColor(PALETTE.xp, 0.6)],
    [0.5, cssColor(PALETTE.xp, 0.22)],
    [1, cssColor(PALETTE.xp, 0)],
  ]);
  circlePath(ctx, c, c, 31);
  ctx.fill();

  const diamondPath = (): void => {
    ctx.beginPath();
    ctx.moveTo(c, c - 16);
    ctx.lineTo(c + 12, c);
    ctx.lineTo(c, c + 16);
    ctx.lineTo(c - 12, c);
    ctx.closePath();
  };

  // Diamond body: pale at the top, deep green at the bottom.
  ctx.save();
  ctx.shadowColor = cssColor(PALETTE.xp, 0.95);
  ctx.shadowBlur = 9;
  ctx.fillStyle = linear(ctx, 0, c - 16, 0, c + 16, [
    [0, '#f4ffd8'],
    [0.42, cssColor(PALETTE.xp, 1)],
    [1, '#1f8f45'],
  ]);
  diamondPath();
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = 'rgba(244, 255, 220, 0.85)';
  ctx.lineWidth = 1.6;
  diamondPath();
  ctx.stroke();

  // Facet highlight on the upper-left side.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.beginPath();
  ctx.moveTo(c, c - 14.5);
  ctx.lineTo(c - 9.5, c - 1.5);
  ctx.lineTo(c, c - 3.5);
  ctx.closePath();
  ctx.fill();

  // White-hot core.
  ctx.save();
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 6;
  ctx.fillStyle = '#ffffff';
  circlePath(ctx, c, c, 2.6);
  ctx.fill();
  ctx.restore();
}

// Top-down factory pad: steel plate, side tanks and a green reactor hatch.
function paintFactory(ctx: CanvasRenderingContext2D, width: number, _height: number): void {
  const c = width / 2;

  const octagonPath = (radius: number): void => {
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const angle = Math.PI / 8 + (i * Math.PI) / 4;
      const x = c + Math.cos(angle) * radius;
      const y = c + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  // Soft drop shadow.
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = -2;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = 'rgba(2, 6, 12, 0.5)';
  octagonPath(44);
  ctx.fill();
  ctx.restore();

  // Main armor plate.
  ctx.fillStyle = linear(ctx, 0, c - 44, 0, c + 44, [
    [0, '#3b7088'],
    [0.35, '#1b4158'],
    [1, '#081b2a'],
  ]);
  octagonPath(44);
  ctx.fill();
  ctx.strokeStyle = cssColor(PALETTE.cyan, 0.72);
  ctx.lineWidth = 2;
  octagonPath(44);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1;
  octagonPath(38);
  ctx.stroke();

  // Amber corner lamps.
  for (let i = 0; i < 4; i += 1) {
    const angle = Math.PI / 4 + (i * Math.PI) / 2;
    const x = c + Math.cos(angle) * 34;
    const y = c + Math.sin(angle) * 34;
    ctx.save();
    ctx.shadowColor = cssColor(PALETTE.amber, 0.9);
    ctx.shadowBlur = 6;
    ctx.fillStyle = cssColor(PALETTE.amber);
    circlePath(ctx, x, y, 3.2);
    ctx.fill();
    ctx.restore();
  }

  // Side storage tanks.
  for (const side of [-1, 1]) {
    const tankX = c + side * 35 - 6;
    ctx.fillStyle = linear(ctx, tankX, 0, tankX + 12, 0, [
      [0, '#6aa5ba'],
      [0.5, '#23506a'],
      [1, '#0d2638'],
    ]);
    roundedRectPath(ctx, tankX, c - 19, 12, 38, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(3, 10, 18, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = cssColor(PALETTE.cyan, 0.35);
    roundedRectPath(ctx, tankX + 2, c - 15, 2.5, 30, 1.2);
    ctx.fill();
  }

  // Vent slats at the top and bottom.
  ctx.fillStyle = 'rgba(3, 12, 20, 0.72)';
  for (const offset of [-6, 0, 6]) {
    roundedRectPath(ctx, c + offset - 1.8, c - 39, 3.6, 8, 1.6);
    ctx.fill();
    roundedRectPath(ctx, c + offset - 1.8, c + 31, 3.6, 8, 1.6);
    ctx.fill();
  }

  // Reactor hatch rim.
  ctx.fillStyle = '#04131c';
  circlePath(ctx, c, c, 25);
  ctx.fill();
  ctx.strokeStyle = cssColor(PALETTE.cyan, 0.55);
  ctx.lineWidth = 1.8;
  circlePath(ctx, c, c, 25);
  ctx.stroke();

  // Soft EXP glow inside the hatch.
  ctx.fillStyle = radial(ctx, c, c, 2, 24, [
    [0, cssColor(PALETTE.xp, 0.55)],
    [0.6, cssColor(PALETTE.xp, 0.16)],
    [1, 'rgba(0, 0, 0, 0)'],
  ]);
  circlePath(ctx, c, c, 24);
  ctx.fill();

  // EXP diamond core, visible through the hole in the spinning gear.
  ctx.save();
  ctx.shadowColor = cssColor(PALETTE.xp, 0.95);
  ctx.shadowBlur = 8;
  ctx.fillStyle = linear(ctx, 0, c - 12, 0, c + 12, [
    [0, '#f4ffd8'],
    [0.45, cssColor(PALETTE.xp, 1)],
    [1, '#1f8f45'],
  ]);
  ctx.beginPath();
  ctx.moveTo(c, c - 12);
  ctx.lineTo(c + 9, c);
  ctx.lineTo(c, c + 12);
  ctx.lineTo(c - 9, c);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(244, 255, 220, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(c, c - 12);
  ctx.lineTo(c + 9, c);
  ctx.lineTo(c, c + 12);
  ctx.lineTo(c - 9, c);
  ctx.closePath();
  ctx.stroke();
}

// Spinning cog that sits over the factory reactor hatch.
function paintFactoryGear(ctx: CanvasRenderingContext2D, width: number, _height: number): void {
  const c = width / 2;
  const teeth = 8;

  ctx.save();
  ctx.translate(c, c);
  ctx.shadowColor = cssColor(PALETTE.xp, 0.8);
  ctx.shadowBlur = 6;
  ctx.fillStyle = linear(ctx, -28, -28, 28, 28, [
    [0, '#f0ffd0'],
    [0.4, cssColor(PALETTE.xp, 1)],
    [1, '#2e9d52'],
  ]);

  for (let i = 0; i < teeth; i += 1) {
    ctx.save();
    ctx.rotate((i * TAU) / teeth);
    roundedRectPath(ctx, -4.5, -28, 9, 12, 2.5);
    ctx.fill();
    ctx.restore();
  }

  circlePath(ctx, 0, 0, 21);
  ctx.fill();
  ctx.restore();

  // Cut the center hole so the reactor diamond shows through.
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  circlePath(ctx, c, c, 15);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = 'rgba(244, 255, 220, 0.75)';
  ctx.lineWidth = 1.2;
  circlePath(ctx, c, c, 15.6);
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Spaceship body
// ---------------------------------------------------------------------------

/**
 * Top-down spaceship pointing right. Wings, twin engine pods and a glass
 * canopy keep it readable from above at any rotation.
 */
function paintSpaceship(ctx: CanvasRenderingContext2D, width: number, height: number, colors: CopterPalette): void {
  const cx = width / 2;
  const cy = height / 2;

  // Soft drop shadow under the whole aircraft.
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = -2;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = 'rgba(2, 6, 12, 0.5)';
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 1, 37, 15, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Tail stabilizer.
  ctx.fillStyle = cssColor(colors.dark);
  roundedRectPath(ctx, cx - 45, cy - 11.5, 12, 23, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(2, 8, 15, 0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Tail boom, narrowing toward the tail rotor.
  ctx.fillStyle = linear(ctx, 0, cy - 7, 0, cy + 7, [
    [0, cssColor(colors.primary, 0.95)],
    [0.5, cssColor(colors.dark, 1)],
    [1, cssColor(colors.dark, 1)],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx - 44, cy - 3.6);
  ctx.lineTo(cx - 12, cy - 8);
  ctx.lineTo(cx - 12, cy + 8);
  ctx.lineTo(cx - 44, cy + 3.6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(2, 8, 15, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Accent stripe along the rear hull.
  ctx.strokeStyle = cssColor(colors.accent, 0.55);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx - 39, cy);
  ctx.lineTo(cx - 18, cy);
  ctx.stroke();

  // Swept space wings on both sides of the hull.
  for (const sign of [-1, 1]) {
    ctx.fillStyle = linear(ctx, cx - 34, cy + sign * 34, cx + 8, cy, [
      [0, cssColor(colors.dark, 0.98)],
      [0.55, cssColor(colors.primary, 0.95)],
      [1, cssColor(colors.light, 0.85)],
    ]);
    ctx.beginPath();
    ctx.moveTo(cx + 10, cy + sign * 7);
    ctx.lineTo(cx - 14, cy + sign * 34);
    ctx.lineTo(cx - 34, cy + sign * 32);
    ctx.lineTo(cx - 24, cy + sign * 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(3, 10, 18, 0.78)';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Wingtip marker light.
    ctx.fillStyle = cssColor(colors.accent, 0.95);
    ctx.beginPath();
    ctx.ellipse(cx - 27, cy + sign * 29, 5, 2, sign * 0.3, 0, TAU);
    ctx.fill();

    // Engine pod tucked under each wing root.
    ctx.fillStyle = linear(ctx, 0, cy + sign * 23 - 6, 0, cy + sign * 23 + 6, [
      [0, cssColor(colors.light, 0.8)],
      [0.45, cssColor(colors.primary, 1)],
      [1, cssColor(colors.dark, 1)],
    ]);
    roundedRectPath(ctx, cx - 45, cy + sign * 23 - 6, 34, 12, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(3, 10, 18, 0.75)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.fillStyle = cssColor(colors.glow, 0.9);
    ctx.beginPath();
    ctx.ellipse(cx - 44, cy + sign * 23, 3.2, 5, 0, 0, TAU);
    ctx.fill();
  }

  // Main fuselage.
  ctx.fillStyle = linear(ctx, 0, cy - 19, 0, cy + 19, [
    [0, cssColor(colors.light)],
    [0.32, cssColor(colors.primary)],
    [0.78, cssColor(colors.dark)],
    [1, cssColor(colors.dark)],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx - 17, cy);
  ctx.bezierCurveTo(cx - 17, cy - 15, cx + 4, cy - 22, cx + 25, cy - 16);
  ctx.bezierCurveTo(cx + 39, cy - 12, cx + 50, cy - 5, cx + 50, cy);
  ctx.bezierCurveTo(cx + 50, cy + 5, cx + 39, cy + 12, cx + 25, cy + 16);
  ctx.bezierCurveTo(cx + 4, cy + 22, cx - 17, cy + 15, cx - 17, cy);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(3, 10, 18, 0.72)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Highlight along the upper edge.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - 4, cy - 13);
  ctx.quadraticCurveTo(cx + 12, cy - 17.5, cx + 27, cy - 11.5);
  ctx.stroke();

  // Painted stripe on the lower side.
  ctx.strokeStyle = cssColor(colors.accent, 0.88);
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 9, cy + 10.5);
  ctx.quadraticCurveTo(cx + 10, cy + 13.5, cx + 29, cy + 8.5);
  ctx.stroke();
  ctx.lineCap = 'butt';

  // Dorsal reactor housing.
  ctx.fillStyle = linear(ctx, 0, cy - 11, 0, cy + 11, [
    [0, cssColor(colors.light, 0.55)],
    [0.45, cssColor(colors.dark, 0.95)],
    [1, 'rgba(5, 17, 28, 0.95)'],
  ]);
  roundedRectPath(ctx, cx - 20, cy - 11, 31, 22, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(3, 10, 18, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.beginPath();
  ctx.moveTo(cx - 15, cy - 5);
  ctx.lineTo(cx + 4, cy - 5);
  ctx.stroke();

  // Glowing reactor vents on the spine.
  ctx.fillStyle = 'rgba(2, 8, 15, 0.85)';
  for (const offset of [-12, -4]) {
    roundedRectPath(ctx, cx + offset, cy - 3.2, 5, 6.4, 1.5);
    ctx.fill();
  }
  ctx.save();
  ctx.shadowColor = cssColor(colors.glow, 0.95);
  ctx.shadowBlur = 7;
  ctx.fillStyle = cssColor(colors.glow, 0.95);
  roundedRectPath(ctx, cx - 11, cy - 1.4, 3, 2.8, 1);
  ctx.fill();
  roundedRectPath(ctx, cx - 3, cy - 1.4, 3, 2.8, 1);
  ctx.fill();
  ctx.restore();

  // Side intakes.
  ctx.fillStyle = 'rgba(4, 14, 24, 0.65)';
  ctx.beginPath();
  ctx.ellipse(cx + 4, cy - 11.5, 4.5, 1.8, -0.2, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx + 4, cy + 11.5, 4.5, 1.8, 0.2, 0, TAU);
  ctx.fill();

  // Cockpit canopy with a glass gradient and reflections.
  ctx.fillStyle = linear(ctx, 0, cy - 11, 0, cy + 11, [
    [0, cssColor(0xe6fcff)],
    [0.3, cssColor(colors.glassMid)],
    [0.75, cssColor(colors.glassDark)],
    [1, cssColor(0x030c16)],
  ]);
  ctx.beginPath();
  ctx.ellipse(cx + 24, cy, 16.5, 11.3, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(3, 10, 18, 0.8)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.beginPath();
  ctx.ellipse(cx + 19, cy - 4.6, 7.5, 2.4, -0.28, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.beginPath();
  ctx.ellipse(cx + 29.5, cy - 5.2, 2.2, 1.3, -0.1, 0, TAU);
  ctx.fill();

  // Nose light.
  ctx.save();
  ctx.shadowColor = cssColor(colors.accent, 0.9);
  ctx.shadowBlur = 8;
  ctx.fillStyle = cssColor(colors.accent);
  circlePath(ctx, cx + 45.5, cy, 2.4);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Friendly support ships (mini ship and fighter). Both point right at rotation 0.
// ---------------------------------------------------------------------------

// Top-down mini spaceship escort: twin engine pods, swept fins and a glass canopy.
function paintSupportTank(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const cx = width / 2;
  const cy = height / 2;

  // Soft drop shadow.
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = -2;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = 'rgba(2, 6, 12, 0.45)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1, 31, 18, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Twin engine pods along the top and bottom edges.
  for (const sign of [-1, 1]) {
    const podY = cy + sign * 19 - 6;
    ctx.fillStyle = linear(ctx, 0, podY, 0, podY + 12, [
      [0, '#7dc0d6'],
      [0.4, '#235f7a'],
      [1, '#081f2e'],
    ]);
    roundedRectPath(ctx, 11, podY, 44, 12, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(2, 8, 14, 0.85)';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Amber stripe on each pod.
    ctx.fillStyle = cssColor(PALETTE.amber, 0.9);
    roundedRectPath(ctx, 25, podY + 4, 15, 4, 2);
    ctx.fill();

    // Engine nozzle glow at the rear.
    ctx.save();
    ctx.shadowColor = cssColor(PALETTE.cyanBright, 0.95);
    ctx.shadowBlur = 6;
    ctx.fillStyle = cssColor(PALETTE.cyanBright);
    ctx.beginPath();
    ctx.ellipse(11, podY + 6, 2.6, 4.2, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Swept side fins between the pods and the hull.
    ctx.fillStyle = linear(ctx, cx - 22, cy + sign * 24, cx + 6, cy + sign * 8, [
      [0, '#0d3a52'],
      [0.6, '#287e9b'],
      [1, '#8ad9ec'],
    ]);
    ctx.beginPath();
    ctx.moveTo(cx + 6, cy + sign * 7);
    ctx.lineTo(cx - 8, cy + sign * 25);
    ctx.lineTo(cx - 21, cy + sign * 24);
    ctx.lineTo(cx - 10, cy + sign * 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(2, 8, 14, 0.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Main hull with a pointed nose.
  ctx.fillStyle = linear(ctx, 0, cy - 12, 0, cy + 12, [
    [0, '#b7eef8'],
    [0.3, '#3d90ad'],
    [0.75, '#174c66'],
    [1, '#082131'],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx + 34, cy);
  ctx.lineTo(cx + 15, cy - 11);
  ctx.lineTo(cx - 17, cy - 10);
  ctx.lineTo(cx - 27, cy - 5);
  ctx.lineTo(cx - 27, cy + 5);
  ctx.lineTo(cx - 17, cy + 10);
  ctx.lineTo(cx + 15, cy + 11);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = cssColor(PALETTE.cyan, 0.8);
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Amber nose marker.
  ctx.fillStyle = cssColor(PALETTE.amber, 0.95);
  roundedRectPath(ctx, cx + 25, cy - 2.4, 7, 4.8, 2);
  ctx.fill();

  // Glass cockpit canopy.
  ctx.fillStyle = linear(ctx, 0, cy - 7, 0, cy + 7, [
    [0, '#f4feff'],
    [0.35, '#59bde0'],
    [0.75, '#0c3550'],
    [1, '#031420'],
  ]);
  ctx.beginPath();
  ctx.ellipse(cx + 9, cy, 10, 6, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(3, 10, 18, 0.85)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.ellipse(cx + 6, cy - 2.4, 4.6, 1.5, -0.2, 0, TAU);
  ctx.fill();

  // Rear reactor vents.
  ctx.save();
  ctx.shadowColor = cssColor(PALETTE.cyanBright, 0.95);
  ctx.shadowBlur = 6;
  ctx.fillStyle = cssColor(PALETTE.cyanBright, 0.95);
  for (const sign of [-1, 1]) {
    circlePath(ctx, cx - 19, cy + sign * 4, 2);
    ctx.fill();
  }
  ctx.restore();
}

// Top-down fighter spaceship: swept wings, cyan hull, twin engines and a canopy.
function paintSupportPlane(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const cx = width / 2;
  const cy = height / 2;

  // Soft drop shadow under the airframe.
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  ctx.shadowBlur = 9;
  ctx.shadowOffsetX = -2;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = 'rgba(2, 6, 12, 0.45)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1, 35, 12, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Main swept wings, mirrored above and below the fuselage.
  for (const sign of [-1, 1]) {
    ctx.fillStyle = linear(ctx, 0, cy + sign * 31, 0, cy, [
      [0, '#9be7f2'],
      [0.3, '#237f99'],
      [0.75, '#0f425c'],
      [1, '#082739'],
    ]);
    ctx.beginPath();
    ctx.moveTo(cx + 17, cy + sign * 2);
    ctx.lineTo(cx - 7, cy + sign * 31);
    ctx.lineTo(cx - 23, cy + sign * 28);
    ctx.lineTo(cx - 6, cy + sign * 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(2, 8, 14, 0.8)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Amber wingtip stripe.
    ctx.strokeStyle = cssColor(PALETTE.amber, 0.9);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy + sign * 27.5);
    ctx.lineTo(cx - 20, cy + sign * 25.5);
    ctx.stroke();

    // Small tailplane.
    ctx.fillStyle = linear(ctx, 0, cy, cx - 42, cy + sign * 15, [
      [0, '#1b637d'],
      [1, '#0a2a3e'],
    ]);
    ctx.beginPath();
    ctx.moveTo(cx - 23, cy + sign * 1);
    ctx.lineTo(cx - 35, cy + sign * 15);
    ctx.lineTo(cx - 44, cy + sign * 14);
    ctx.lineTo(cx - 34, cy + sign * 1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(2, 8, 14, 0.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Fuselage.
  ctx.fillStyle = linear(ctx, 0, cy - 11, 0, cy + 11, [
    [0, '#f2feff'],
    [0.25, '#b8fbff'],
    [0.55, '#2aa5bd'],
    [0.85, '#0c4862'],
    [1, '#072536'],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx + 43, cy);
  ctx.lineTo(cx + 16, cy - 9);
  ctx.lineTo(cx - 24, cy - 8);
  ctx.lineTo(cx - 37, cy - 3);
  ctx.lineTo(cx - 37, cy + 3);
  ctx.lineTo(cx - 24, cy + 8);
  ctx.lineTo(cx + 16, cy + 9);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(3, 10, 18, 0.82)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Spine highlight.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - 20, cy - 2.5);
  ctx.lineTo(cx + 15, cy - 3.5);
  ctx.stroke();

  // Amber nose band.
  ctx.fillStyle = cssColor(PALETTE.amber, 0.9);
  roundedRectPath(ctx, cx + 29, cy - 5.5, 5, 11, 2);
  ctx.fill();

  // Cockpit canopy.
  ctx.fillStyle = linear(ctx, 0, cy - 6, 0, cy + 6, [
    [0, '#f4feff'],
    [0.35, '#4bb6d8'],
    [0.75, '#0c3550'],
    [1, '#031420'],
  ]);
  ctx.beginPath();
  ctx.ellipse(cx + 13, cy, 12.5, 6.2, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(3, 10, 18, 0.85)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.beginPath();
  ctx.ellipse(cx + 10, cy - 2.4, 5.5, 1.6, -0.22, 0, TAU);
  ctx.fill();

  // Twin engine glow points near the wing roots.
  for (const sign of [-1, 1]) {
    ctx.save();
    ctx.shadowColor = cssColor(PALETTE.cyan, 0.9);
    ctx.shadowBlur = 6;
    ctx.fillStyle = cssColor(PALETTE.cyanBright);
    circlePath(ctx, cx - 13, cy + sign * 9.5, 2.2);
    ctx.fill();
    ctx.restore();
  }

  // Twin rear thruster flames, so the fighter reads as a spaceship.
  for (const sign of [-1, 1]) {
    ctx.save();
    ctx.shadowColor = cssColor(PALETTE.cyanBright, 0.95);
    ctx.shadowBlur = 10;
    ctx.fillStyle = linear(ctx, cx - 48, 0, cx - 34, 0, [
      [0, 'rgba(120, 246, 255, 0)'],
      [0.45, cssColor(PALETTE.cyan, 0.65)],
      [1, cssColor(0xe6fcff, 0.95)],
    ]);
    ctx.beginPath();
    ctx.ellipse(cx - 40, cy + sign * 6, 8, 2.8, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}
