import type * as THREE from 'three';
import { TOWN_PIECES, type TownPiece } from '../config/townArt';
import { loadPieces } from './assetPack';

/**
 * Loads the town kit (public/assets/town.glb, phase 8). Rejects if a piece is missing, so the caller keeps the
 * greybox town (DESIGN §10).
 */
export async function loadTownKit(url: string, onProgress?: (frac: number) => void): Promise<Map<TownPiece, THREE.BufferGeometry>> {
  const out = await loadPieces(url, TOWN_PIECES, onProgress);
  for (const name of TOWN_PIECES) if (!out.has(name)) throw new Error(`town kit: piece "${name}" missing`);
  return out;
}
