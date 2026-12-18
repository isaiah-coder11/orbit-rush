import Phaser from 'phaser';
import { cssColor, ENEMY_CONFIG, FONTS, PALETTE, TEXTURES, WORLD } from './config';

const TAU = Math.PI * 2;
/** World radius that the building layout below was first drawn for. */
const LAYOUT_BASE_RADIUS = 3000;

interface BuildingSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  tag: string;
  accent: number;
}

interface BlobSpec {
  x: number;
  y: number;
  rx: number;
  ry: number;
  phase: number;
  color: number;
}

export interface EnemySpawnZone {
  index: number;
  x: number;
  y: number;
}

/** Layout positions use a 6000 x 6000 reference map centered on 3000, 3000. */
const STATIONS: readonly BuildingSpec[] = [
  { x: 1560, y: 1525, w: 230, h: 145, tag: 'STN-01', accent: PALETTE.cyan },
  { x: 4450, y: 1475, w: 250, h: 155, tag: 'STN-02', accent: PALETTE.amber },
  { x: 4735, y: 3935, w: 200, h: 220, tag: 'STN-03', accent: PALETTE.cyan },
  { x: 1400, y: 4050, w: 230, h: 155, tag: 'STN-04', accent: PALETTE.cyan },
  { x: 2150, y: 2600, w: 165, h: 110, tag: 'STN-05', accent: PALETTE.amber },
  { x: 3900, y: 2975, w: 180, h: 125, tag: 'STN-06', accent: PALETTE.cyan },
  { x: 3000, y: 880, w: 230, h: 140, tag: 'STN-07', accent: PALETTE.amber },
  { x: 3000, y: 5130, w: 220, h: 130, tag: 'STN-08', accent: PALETTE.cyan },
  { x: 1125, y: 2565, w: 180, h: 145, tag: 'STN-09', accent: PALETTE.amber },
  { x: 4900, y: 3250, w: 185, h: 150, tag: 'STN-10', accent: PALETTE.cyan },
];

const TERRAIN_COLORS = [0x1a1b4a, 0x221647, 0x102a44, 0x241338, 0x0f2f45];

/** Scale a layout coordinate from the reference map to the current arena. */
function layoutX(x: number): number {
  return WORLD.centerX + (x - LAYOUT_BASE_RADIUS) * (WORLD.radius / LAYOUT_BASE_RADIUS);
}

function layoutY(y: number): number {
  return WORLD.centerY + (y - LAYOUT_BASE_RADIUS) * (WORLD.radius / LAYOUT_BASE_RADIUS);
}

// ---------------------------------------------------------------------------
// Circle helpers. Every gameplay object uses these to stay on the round map.
// ---------------------------------------------------------------------------

/** Distance from the center of the round map. */
export function distanceFromArenaCenter(x: number, y: number): number {
  return Math.hypot(x - WORLD.centerX, y - WORLD.centerY);
}

/** True when the point lies inside the map, at least `margin` from the rim. */
export function isInsideArena(x: number, y: number, margin = 0): boolean {
  const maxRadius = WORLD.radius - margin;
  const dx = x - WORLD.centerX;
  const dy = y - WORLD.centerY;
  return dx * dx + dy * dy <= maxRadius * maxRadius;
}

/** Pull a point back inside the map so it sits `margin` pixels in from the rim. */
export function clampToArena(x: number, y: number, margin = 0): { x: number; y: number } {
  const maxRadius = Math.max(0, WORLD.radius - margin);
  const dx = x - WORLD.centerX;
  const dy = y - WORLD.centerY;
  const distance = Math.hypot(dx, dy);

  if (distance <= maxRadius) return { x, y };
  if (distance === 0) return { x: WORLD.centerX, y: WORLD.centerY };

  return {
    x: WORLD.centerX + (dx / distance) * maxRadius,
    y: WORLD.centerY + (dy / distance) * maxRadius,
  };
}

/** Centers of the separate enemy spawn zones, evenly spaced around the center. */
export function getEnemySpawnZones(
  ringDistance: number = WORLD.radius * ENEMY_CONFIG.spawnZoneRing,
): EnemySpawnZone[] {
  const count = ENEMY_CONFIG.spawnZones;
  const zones: EnemySpawnZone[] = [];

  for (let i = 0; i < count; i += 1) {
    const angle = -Math.PI / 2 + (i / count) * TAU;
    zones.push({
      index: i,
      x: Math.round(WORLD.centerX + Math.cos(angle) * ringDistance),
      y: Math.round(WORLD.centerY + Math.sin(angle) * ringDistance),
    });
  }
  return zones;
}

/** Draw the whole static map at the bottom of the scene. */
export function buildWorld(scene: Phaser.Scene): void {
  scene.add.tileSprite(0, 0, WORLD.width, WORLD.height, TEXTURES.grid).setOrigin(0).setDepth(-100);
  drawPlanets(scene);
  drawTerrain(scene);
  drawOrbitalDock(scene);
  drawSpawnZones(scene);
  drawStations(scene);
  drawOutsideVoid(scene);
  drawBorder(scene);
}

/**
 * Build a smooth, slightly lopsided blob outline from a few sine waves.
 * A fixed point count keeps the shape cheap for Phaser Graphics.
 */
function blobPoints(blob: BlobSpec, scale: number, count = 48): Phaser.Geom.Point[] {
  const points: Phaser.Geom.Point[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * TAU;
    const wobble =
      1 +
      0.085 * Math.sin(3 * angle + blob.phase) +
      0.05 * Math.sin(5 * angle + blob.phase * 1.7) +
      0.03 * Math.sin(2 * angle - blob.phase);
    points.push(
      new Phaser.Geom.Point(
        blob.x + Math.cos(angle) * blob.rx * wobble * scale,
        blob.y + Math.sin(angle) * blob.ry * wobble * scale,
      ),
    );
  }
  return points;
}

/** A ring of soft land shapes between the center and the rim. Seeded, so it never changes. */
function createTerrainBlobs(): BlobSpec[] {
  const rng = new Phaser.Math.RandomDataGenerator(['orbit-rush-nebula-v1']);
  const blobs: BlobSpec[] = [];
  const count = 26;

  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * TAU + rng.realInRange(-0.1, 0.1);
    const distance = rng.realInRange(0.36, 0.84) * WORLD.radius;
    blobs.push({
      x: WORLD.centerX + Math.cos(angle) * distance,
      y: WORLD.centerY + Math.sin(angle) * distance,
      rx: rng.realInRange(0.085, 0.14) * WORLD.radius,
      ry: rng.realInRange(0.05, 0.09) * WORLD.radius,
      phase: rng.realInRange(0, 4),
      color: TERRAIN_COLORS[rng.between(0, TERRAIN_COLORS.length - 1)],
    });
  }

  return blobs;
}

/** Distant planets and moons painted on the star map. */
function drawPlanets(scene: Phaser.Scene): void {
  const g = scene.add.graphics().setDepth(-98);
  const planets = [
    { x: layoutX(1180), y: layoutY(1080), r: 178, body: 0x275f96, light: 0x6fb6e6, ring: 0x7fb8e8 },
    { x: layoutX(5120), y: layoutY(2360), r: 132, body: 0x7a3f8e, light: 0xd08bdc, ring: 0 },
    { x: layoutX(1040), y: layoutY(4620), r: 158, body: 0x1e6a72, light: 0x6fd2cf, ring: 0x73c9d1 },
    { x: layoutX(4040), y: layoutY(5420), r: 196, body: 0x3d4b8c, light: 0x91a2e8, ring: 0 },
  ];

  for (const planet of planets) {
    // Soft atmosphere halo.
    g.fillStyle(planet.light, 0.08);
    g.fillCircle(planet.x, planet.y, planet.r * 1.14);
    g.fillStyle(planet.body, 0.5);
    g.fillCircle(planet.x, planet.y, planet.r);
    // Lit side and cloud bands.
    g.fillStyle(planet.light, 0.16);
    g.fillCircle(planet.x - planet.r * 0.28, planet.y - planet.r * 0.26, planet.r * 0.62);
    g.lineStyle(3, planet.light, 0.14);
    g.lineBetween(planet.x - planet.r * 0.85, planet.y + planet.r * 0.15, planet.x + planet.r * 0.85, planet.y + planet.r * 0.15);
    g.lineStyle(2, planet.light, 0.1);
    g.lineBetween(planet.x - planet.r * 0.72, planet.y - planet.r * 0.35, planet.x + planet.r * 0.72, planet.y - planet.r * 0.35);

    if (planet.ring) {
      g.lineStyle(4, planet.ring, 0.22);
      g.strokeEllipse(planet.x, planet.y, planet.r * 2.55, planet.r * 0.72);
      g.lineStyle(2, planet.ring, 0.14);
      g.strokeEllipse(planet.x, planet.y, planet.r * 2.95, planet.r * 0.86);
    }
  }
}

function drawTerrain(scene: Phaser.Scene): void {
  const g = scene.add.graphics().setDepth(-95);
  const cx = WORLD.centerX;
  const cy = WORLD.centerY;

  // Faint range rings make the sector easy to read from the cockpit.
  for (const fraction of [0.28, 0.58, 0.86]) {
    g.lineStyle(1.5, PALETTE.grid, 0.1);
    g.strokeCircle(cx, cy, WORLD.radius * fraction);
  }

  // Soft nebula clouds drifting between the stations.
  for (const blob of createTerrainBlobs()) {
    g.fillStyle(blob.color, 0.42);
    g.fillPoints(blobPoints(blob, 1), true);

    g.lineStyle(1.5, 0x9db6ff, 0.07);
    g.strokePoints(blobPoints(blob, 0.82), true);
    g.lineStyle(1, 0x9db6ff, 0.04);
    g.strokePoints(blobPoints(blob, 0.62), true);
  }

  // A dark void rift in the south-east part of the sector.
  const rift: BlobSpec = {
    x: WORLD.centerX + 0.54 * WORLD.radius,
    y: WORLD.centerY + 0.52 * WORLD.radius,
    rx: 0.135 * WORLD.radius,
    ry: 0.085 * WORLD.radius,
    phase: 1.4,
    color: 0x01030a,
  };
  g.fillStyle(rift.color, 0.72);
  g.fillPoints(blobPoints(rift, 1), true);
  g.lineStyle(2, PALETTE.cyan, 0.16);
  g.strokePoints(blobPoints(rift, 1.035), true);
  g.lineStyle(1, PALETTE.cyan, 0.08);
  g.strokePoints(blobPoints(rift, 0.82), true);
  g.lineStyle(1, PALETTE.cyan, 0.05);
  g.strokePoints(blobPoints(rift, 0.64), true);

  // Small navigation marks scattered across the sector. The seed keeps the
  // layout the same on every round.
  const rng = new Phaser.Math.RandomDataGenerator(['orbit-rush-scatter-v1']);
  g.lineStyle(1.2, PALETTE.cyan, 0.12);
  for (let i = 0; i < 220; i += 1) {
    const angle = rng.realInRange(0, TAU);
    const distance = Math.sqrt(rng.realInRange(0, 1)) * (WORLD.radius - 150);
    g.strokeCircle(cx + Math.cos(angle) * distance, cy + Math.sin(angle) * distance, rng.between(2, 5));
  }
}

/** Central orbital starbase dock where every round starts. */
function drawOrbitalDock(scene: Phaser.Scene): void {
  const g = scene.add.graphics().setDepth(-85);
  const x = WORLD.centerX;
  const y = WORLD.centerY;
  const radius = 104;

  // Docking platform and landing rings.
  g.fillStyle(0x06131f, 0.95);
  g.fillCircle(x, y, radius);
  g.lineStyle(2, PALETTE.cyan, 0.32);
  g.strokeCircle(x, y, radius);
  g.lineStyle(2, PALETTE.cyan, 0.5);
  g.strokeCircle(x, y, radius - 16);
  g.lineStyle(1, PALETTE.cyan, 0.25);
  g.strokeCircle(x, y, radius - 40);

  // Four docking arms with amber beacons.
  for (let i = 0; i < 4; i += 1) {
    const angle = (i / 4) * TAU + Math.PI / 4;
    const inner = 44;
    const outer = radius + 24;
    g.lineStyle(8, 0x143246, 0.95);
    g.lineBetween(
      x + Math.cos(angle) * inner,
      y + Math.sin(angle) * inner,
      x + Math.cos(angle) * outer,
      y + Math.sin(angle) * outer,
    );
    g.lineStyle(1.5, PALETTE.cyan, 0.35);
    g.lineBetween(
      x + Math.cos(angle) * inner,
      y + Math.sin(angle) * inner,
      x + Math.cos(angle) * outer,
      y + Math.sin(angle) * outer,
    );
    g.fillStyle(PALETTE.amber, 0.85);
    g.fillCircle(x + Math.cos(angle) * outer, y + Math.sin(angle) * outer, 4);
  }

  // Central docking target: ring, crosshair and core light.
  g.lineStyle(2, PALETTE.cyan, 0.5);
  g.strokeCircle(x, y, 22);
  g.fillStyle(PALETTE.cyan, 0.45);
  g.fillCircle(x, y, 5);
  for (let i = 0; i < 4; i += 1) {
    const angle = (i / 4) * TAU;
    g.lineStyle(2, PALETTE.cyan, 0.4);
    g.lineBetween(
      x + Math.cos(angle) * 28,
      y + Math.sin(angle) * 28,
      x + Math.cos(angle) * 38,
      y + Math.sin(angle) * 38,
    );
  }

  scene.add
    .text(x, y + radius + 20, 'ORBITAL DOCK', {
      fontFamily: FONTS.mono,
      fontSize: '11px',
      fontStyle: 'bold',
      color: cssColor(PALETTE.cyan, 0.65),
    })
    .setOrigin(0.5)
    .setLetterSpacing(1.5)
    .setDepth(-79)
    .setAlpha(0.6);
}

/** Faint rings that mark the separate raider warp-in areas. */
function drawSpawnZones(scene: Phaser.Scene): void {
  const g = scene.add.graphics().setDepth(-84);
  const radius = ENEMY_CONFIG.spawnZoneRadius;
  const segments = 10;

  for (const zone of getEnemySpawnZones()) {
    g.lineStyle(2, PALETTE.orange, 0.18);
    for (let i = 0; i < segments; i += 1) {
      const start = (i / segments) * TAU;
      g.beginPath();
      g.arc(zone.x, zone.y, radius, start, start + (TAU / segments) * 0.55);
      g.strokePath();
    }
    g.lineStyle(1, PALETTE.orange, 0.09);
    g.strokeCircle(zone.x, zone.y, radius * 0.45);

    scene.add
      .text(zone.x, zone.y + radius + 16, `WARP ${String(zone.index + 1).padStart(2, '0')}`, {
        fontFamily: FONTS.mono,
        fontSize: '11px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.orange),
      })
      .setOrigin(0.5)
      .setLetterSpacing(1.5)
      .setDepth(-79)
      .setAlpha(0.34);
  }
}

function drawStations(scene: Phaser.Scene): void {
  const g = scene.add.graphics().setDepth(-80);
  const sizeScale = Math.min(WORLD.radius / LAYOUT_BASE_RADIUS, 1.6);

  for (const spec of STATIONS) {
    const b = {
      x: layoutX(spec.x),
      y: layoutY(spec.y),
      w: spec.w * sizeScale,
      h: spec.h * sizeScale,
      tag: spec.tag,
      accent: spec.accent,
    };
    const left = b.x - b.w / 2;
    const top = b.y - b.h / 2;

    // Drop shadow and outer walls.
    g.fillStyle(0x02070d, 0.42);
    g.fillRoundedRect(left + 10, top + 12, b.w, b.h, 10);
    g.fillStyle(0x0f2436, 1);
    g.fillRoundedRect(left, top, b.w, b.h, 9);
    g.lineStyle(2, 0x284f69, 1);
    g.strokeRoundedRect(left, top, b.w, b.h, 9);

    // Inset roof.
    g.fillStyle(0x0a1a2a, 1);
    g.fillRoundedRect(left + 11, top + 11, b.w - 22, b.h - 22, 5);
    g.lineStyle(1, 0x1c3b52, 0.9);
    g.strokeRoundedRect(left + 11, top + 11, b.w - 22, b.h - 22, 5);

    g.lineStyle(1, 0x162f44, 0.85);
    g.lineBetween(left + 22, top + b.h - 26, left + b.w - 22, top + b.h - 26);

    // Raised vent unit, left of center.
    const unitW = Math.min(54, b.w * 0.3);
    const unitH = Math.min(32, b.h * 0.3);
    const unitX = b.x - b.w * 0.16 - unitW / 2;
    const unitY = b.y - b.h * 0.12 - unitH / 2;
    g.fillStyle(0x173349, 1);
    g.fillRoundedRect(unitX, unitY, unitW, unitH, 4);
    g.lineStyle(1, 0x2f5c79, 0.95);
    g.strokeRoundedRect(unitX, unitY, unitW, unitH, 4);
    g.lineStyle(1.2, 0x3b6d8b, 0.8);
    for (let i = 1; i <= 2; i += 1) {
      const lineY = unitY + (unitH * i) / 3;
      g.lineBetween(unitX + 6, lineY, unitX + unitW - 6, lineY);
    }

    // Small marked pad on the right of the roof.
    const padX = b.x + b.w * 0.24;
    const padY = b.y + b.h * 0.08;
    g.lineStyle(1.5, b.accent, 0.3);
    g.strokeCircle(padX, padY, 12);
    g.lineStyle(1, b.accent, 0.2);
    g.strokeCircle(padX, padY, 4.5);
    g.fillStyle(b.accent, 0.35);
    g.fillRect(padX - 5, padY - 1, 10, 2);
    g.fillRect(padX - 1, padY - 5, 2, 10);

    // Light strips on the roof edges.
    g.fillStyle(b.accent, 0.85);
    g.fillRoundedRect(left + 18, top + 3.5, Math.min(60, b.w * 0.3), 3, 1.5);
    g.fillRoundedRect(left + b.w - 18 - Math.min(28, b.w * 0.15), top + 3.5, Math.min(28, b.w * 0.15), 3, 1.5);
    g.fillStyle(b.accent, 0.35);
    g.fillRoundedRect(left + 18, top + b.h - 6.5, b.w - 36, 3, 1.5);

    // Corner beacons.
    g.fillStyle(b.accent, 0.9);
    g.fillCircle(left + 16, top + 24, 2.2);
    g.fillCircle(left + b.w - 16, top + b.h - 24, 2.2);

    // Small station tag just under the hull.
    scene.add
      .text(b.x, top + b.h + 14, b.tag, {
        fontFamily: FONTS.mono,
        fontSize: '12px',
        fontStyle: 'bold',
        color: cssColor(PALETTE.dim),
      })
      .setOrigin(0.5)
      .setDepth(-79)
      .setAlpha(0.75);
  }
}

/** Cover the square corners outside the round map with deep space color. */
function drawOutsideVoid(scene: Phaser.Scene): void {
  const g = scene.add.graphics().setDepth(-76);
  const cx = WORLD.centerX;
  const cy = WORLD.centerY;
  const inner = WORLD.radius;
  const outer = Math.ceil(inner * Math.SQRT2) + 200;
  const segments = 96;

  g.fillStyle(PALETTE.bgDeep, 1);
  for (let i = 0; i < segments; i += 1) {
    const a0 = (i / segments) * TAU;
    const a1 = ((i + 1) / segments) * TAU;
    g.fillPoints(
      [
        { x: cx + Math.cos(a0) * inner, y: cy + Math.sin(a0) * inner },
        { x: cx + Math.cos(a1) * inner, y: cy + Math.sin(a1) * inner },
        { x: cx + Math.cos(a1) * outer, y: cy + Math.sin(a1) * outer },
        { x: cx + Math.cos(a0) * outer, y: cy + Math.sin(a0) * outer },
      ],
      true,
    );
  }
}

function drawBorder(scene: Phaser.Scene): void {
  const g = scene.add.graphics().setDepth(-70);
  const cx = WORLD.centerX;
  const cy = WORLD.centerY;
  const radius = WORLD.radius;

  // Thick inner rim so the map edge reads as a solid wall.
  g.lineStyle(26, PALETTE.bgPanel, 1);
  g.strokeCircle(cx, cy, radius - 13);
  g.lineStyle(4, PALETTE.cyan, 0.35);
  g.strokeCircle(cx, cy, radius - 3);
  g.lineStyle(1.5, PALETTE.cyan, 0.18);
  g.strokeCircle(cx, cy, radius - 34);
  g.lineStyle(1, PALETTE.cyan, 0.08);
  g.strokeCircle(cx, cy, radius - 48);

  // Ruler ticks around the whole rim, brighter every 30 degrees.
  const tickCount = 120;
  for (let i = 0; i < tickCount; i += 1) {
    const angle = (i / tickCount) * TAU;
    const major = i % 10 === 0;
    const inner = radius - (major ? 44 : 30);
    const outer = radius - 16;
    g.lineStyle(major ? 2.5 : 1.5, PALETTE.cyan, major ? 0.34 : 0.14);
    g.lineBetween(
      cx + Math.cos(angle) * inner,
      cy + Math.sin(angle) * inner,
      cx + Math.cos(angle) * outer,
      cy + Math.sin(angle) * outer,
    );
  }
}
