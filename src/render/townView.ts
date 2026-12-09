import * as THREE from 'three';
import { palette } from '../config/render';
import { TOWN_LOOK } from '../config/town';
import { hash2 as hash } from '../core/hash';
import type { TownGrid } from '../world/townGrid';

interface BoxSpec {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  color: number;
}

interface TreeSpec {
  x: number;
  z: number;
  scale: number;
  color: number;
}

/**
 * Builds the greybox town from the grid (DESIGN §13). Draw calls stay flat: every box is one
 * instance of a single InstancedMesh, trees are two more.
 * `kit` (phase 8): only the base the kit pieces sit on (ground, sidewalk slabs, park, plaza, garage pad and
 * building, water); roads, houses and trees then come from the kit (`KitTownView`). Without it this is the
 * full greybox, which is also the fallback when the kit can't load (DESIGN §10).
 * `garageModel` (phase 9): the Blender garage stands on the garage tiles (GarageView), so no greybox block.
 */
export function buildTownView(grid: TownGrid, kit = false, garageModel = false): THREE.Group {
  const group = new THREE.Group();
  group.name = 'town';
  const ts = grid.tileSize;
  const L = TOWN_LOOK;
  const boxes: BoxSpec[] = [];
  const trees: TreeSpec[] = [];

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(grid.width + 400, grid.depth + 400),
    new THREE.MeshLambertMaterial({ color: palette.grass }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = L.groundY;
  group.add(ground);

  // The kit's road tiles replace the road plane (they'd z-fight 5 mm above it).
  if (!kit) {
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(grid.width, grid.depth),
      new THREE.MeshLambertMaterial({ color: palette.asphalt }),
    );
    road.rotation.x = -Math.PI / 2;
    group.add(road);
  }

  // Open water south of the harbour edge. Water sits a clear step above the road plane (which spans the whole
  // grid, harbour row included): level with it, the two z-fought and shimmered while the camera moved.
  const waterH = L.waterTop - L.groundY;
  // It reaches 1 m under the harbour row, so no side-face seam shows where they meet (same colour on top).
  boxes.push({
    x: 0,
    y: L.groundY,
    z: grid.depth / 2 + 99.5,
    sx: grid.width + 400,
    sy: waterH,
    sz: 201,
    color: palette.water,
  });

  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const rule = grid.rule(col, row);
      if (!rule) continue;
      const cx = grid.centerX(col);
      const cz = grid.centerZ(row);
      const h0 = hash(col, row);
      switch (rule.kind) {
        case 'road':
          if (!kit) addLaneDashes(grid, col, row, cx, cz, boxes);
          break;
        case 'plaza':
          // Drivable, so paved like a car park, never sidewalk beige (phase 9).
          boxes.push({ x: cx, y: 0, z: cz, sx: ts, sy: 0.02, sz: ts, color: palette.plaza });
          addParkingBays(grid, col, row, cx, cz, boxes);
          break;
        case 'garagePad':
          boxes.push({ x: cx, y: 0, z: cz, sx: ts, sy: 0.03, sz: ts, color: palette.garagePad });
          break;
        case 'building':
        case 'garage': {
          boxes.push({ x: cx, y: 0, z: cz, sx: ts, sy: L.curbHeight, sz: ts, color: palette.sidewalk });
          const inset = rule.footInset ?? 0;
          const size = ts - inset * 2;
          const isGarage = rule.kind === 'garage';
          if (kit && !isGarage) break; // a kit house stands on the slab
          if (isGarage && garageModel) break;
          const height = isGarage ? L.garageHeight : L.buildingMinHeight + h0 * (L.buildingMaxHeight - L.buildingMinHeight);
          const colors = palette.buildings;
          const color = isGarage ? palette.garage : (colors[Math.floor(hash(col, row, 1) * colors.length)] ?? palette.sidewalk);
          boxes.push({ x: cx, y: L.curbHeight, z: cz, sx: size, sy: height, sz: size, color });
          // A stepped roof on taller buildings breaks up the silhouette.
          if (!isGarage && height > 9) {
            boxes.push({
              x: cx,
              y: L.curbHeight + height,
              z: cz,
              sx: size * 0.6,
              sy: 1.2,
              sz: size * 0.6,
              color: palette.sidewalk,
            });
          }
          break;
        }
        case 'park':
          boxes.push({ x: cx, y: 0, z: cz, sx: ts, sy: 0.05, sz: ts, color: palette.parkGrass });
          addHedges(grid, col, row, cx, cz, boxes);
          for (let i = 0; i < (kit ? 0 : L.treesPerParkTile); i++) {
            trees.push({
              x: cx + (hash(col, row, 3 + i) - 0.5) * ts * 0.6,
              z: cz + (hash(col, row, 7 + i) - 0.5) * ts * 0.6,
              scale: 0.8 + hash(col, row, 11 + i) * 0.5,
              color: palette.treeCrown,
            });
          }
          break;
        case 'trees':
          boxes.push({ x: cx, y: 0, z: cz, sx: ts, sy: 0.05, sz: ts, color: palette.grass });
          addEdgeKerbs(grid, col, row, cx, cz, L.edgeKerbDepth, 0, L.curbHeight, boxes);
          for (let i = 0; i < (kit ? 0 : L.treesPerEdgeTile); i++) {
            trees.push({
              x: cx + (hash(col, row, 3 + i) - 0.5) * ts * 0.8,
              z: cz + (hash(col, row, 7 + i) - 0.5) * ts * 0.8,
              scale: 0.9 + hash(col, row, 11 + i) * 0.7,
              color: palette.treeCrown,
            });
          }
          break;
        case 'water':
          // The quay: stone coping on the water's side of the line, where the cab stops (phase 9).
          addEdgeKerbs(grid, col, row, cx, cz, L.quayDepth, L.groundY, L.quayTop, boxes);
          // One box per horizontal run (below): side faces of neighbouring boxes left sparkling seams.
          if (grid.rule(col - 1, row)?.kind === 'water') break;
          {
            let end = col;
            while (grid.rule(end + 1, row)?.kind === 'water') end++;
            const len = (end - col + 1) * ts;
            boxes.push({ x: cx - ts / 2 + len / 2, y: L.groundY, z: cz, sx: len, sy: waterH, sz: ts, color: palette.water });
          }
          break;
      }
    }
  }

  group.add(makeBoxes(boxes));
  if (trees.length) group.add(...makeTrees(trees));
  return group;
}

function addLaneDashes(grid: TownGrid, col: number, row: number, cx: number, cz: number, out: BoxSpec[]): void {
  const ew = grid.isDrivable(col - 1, row) && grid.isDrivable(col + 1, row);
  const ns = grid.isDrivable(col, row - 1) && grid.isDrivable(col, row + 1);
  const L = TOWN_LOOK;
  const q = grid.tileSize / 4;
  if (ew && !ns) {
    for (const off of [-q, q]) {
      out.push({ x: cx + off, y: 0, z: cz, sx: L.laneDashLength, sy: 0.02, sz: L.laneDashWidth, color: palette.laneMark });
    }
  } else if (ns && !ew) {
    for (const off of [-q, q]) {
      out.push({ x: cx, y: 0, z: cz + off, sx: L.laneDashWidth, sy: 0.02, sz: L.laneDashLength, color: palette.laneMark });
    }
  }
}

/**
 * A kerb strip `depth` m into this (solid) tile along every side that faces a drivable tile, from `y0` up to
 * `top` (phase 9: the drawn road edge is the collision edge). Quay on the harbour, kerb before the trees.
 */
function addEdgeKerbs(grid: TownGrid, col: number, row: number, cx: number, cz: number, depth: number, y0: number, top: number, out: BoxSpec[]): void {
  const half = grid.tileSize / 2;
  const ts = grid.tileSize;
  for (const [dc, dr] of SIDES4) {
    if (!grid.isDrivable(col + dc, row + dr)) continue;
    const o = half - depth / 2;
    out.push({
      x: cx + dc * o,
      y: y0,
      z: cz + dr * o,
      sx: dc !== 0 ? depth : ts,
      sy: top - y0,
      sz: dr !== 0 ? depth : ts,
      color: palette.quay,
    });
  }
}

/** Painted bays on a plaza: stripes square to each side that faces a kerb (not open to the road). */
function addParkingBays(grid: TownGrid, col: number, row: number, cx: number, cz: number, out: BoxSpec[]): void {
  const L = TOWN_LOOK;
  const half = grid.tileSize / 2;
  const reach = half - L.bayStripeLength / 2;
  const n = Math.floor(grid.tileSize / L.bayStripeSpacing);
  for (const [dc, dr] of SIDES4) {
    if (grid.isDrivable(col + dc, row + dr)) continue;
    for (let i = 0; i <= n; i++) {
      const along = -half + i * L.bayStripeSpacing;
      if (Math.abs(along) > half - 0.05) continue;
      out.push(
        dc !== 0
          ? { x: cx + dc * reach, y: 0, z: cz + along, sx: L.bayStripeLength, sy: 0.03, sz: L.laneDashWidth * 0.6, color: palette.laneMark }
          : { x: cx + along, y: 0, z: cz + dr * reach, sx: L.laneDashWidth * 0.6, sy: 0.03, sz: L.bayStripeLength, color: palette.laneMark },
      );
    }
  }
}

const SIDES4: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Hedges on park edges that face something else, each with a walking gap in the middle. */
function addHedges(grid: TownGrid, col: number, row: number, cx: number, cz: number, out: BoxSpec[]): void {
  const ts = grid.tileSize;
  const L = TOWN_LOOK;
  const isPark = (c: number, r: number): boolean => grid.rule(c, r)?.kind === 'park';
  const half = ts / 2 - L.hedgeThickness / 2;
  const gap = 2.4;
  const segLen = (ts - gap) / 2;
  const segOff = gap / 2 + segLen / 2;
  const sides: [number, number, boolean][] = [
    [0, -1, true],
    [0, 1, true],
    [-1, 0, false],
    [1, 0, false],
  ];
  for (const [dc, dr, horizontal] of sides) {
    if (isPark(col + dc, row + dr)) continue;
    const ex = cx + dc * half;
    const ez = cz + dr * half;
    for (const s of [-1, 1]) {
      out.push(
        horizontal
          ? { x: ex + s * segOff, y: 0, z: ez, sx: segLen, sy: L.hedgeHeight, sz: L.hedgeThickness, color: palette.hedge }
          : { x: ex, y: 0, z: ez + s * segOff, sx: L.hedgeThickness, sy: L.hedgeHeight, sz: segLen, color: palette.hedge },
      );
    }
  }
}

function makeBoxes(specs: BoxSpec[]): THREE.InstancedMesh {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0); // origin at the base, so y is the bottom of each box
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial(), specs.length);
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  specs.forEach((b, i) => {
    m.makeScale(b.sx, b.sy, b.sz);
    m.setPosition(b.x, b.y, b.z);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setHex(b.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function makeTrees(specs: TreeSpec[]): THREE.InstancedMesh[] {
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.3, 1.6, 6);
  trunkGeo.translate(0, 0.8, 0);
  const crownGeo = new THREE.IcosahedronGeometry(1.5, 0);
  crownGeo.translate(0, 2.8, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: palette.treeTrunk }), specs.length);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ flatShading: true }), specs.length);
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  specs.forEach((t, i) => {
    m.makeScale(t.scale, t.scale, t.scale);
    m.setPosition(t.x, 0, t.z);
    trunks.setMatrixAt(i, m);
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, c.setHex(t.color).offsetHSL(0, 0, (hash(i, 3) - 0.5) * 0.08));
  });
  trunks.computeBoundingSphere();
  crowns.computeBoundingSphere();
  return [trunks, crowns];
}
