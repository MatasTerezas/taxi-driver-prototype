import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { TOWN_PIECES, type TownPiece } from '../config/townArt';
import { bake } from './gltfBake';

/**
 * Loads the town kit (public/assets/town.glb, phase 8) as plain float geometry per piece, with each node's
 * transform (gltf-transform's dequantization) baked in. Rejects if a piece is missing, so the caller keeps
 * the greybox town (DESIGN §10).
 */
export async function loadTownKit(url: string, onProgress?: (frac: number) => void): Promise<Map<TownPiece, THREE.BufferGeometry>> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url, (e) => {
    if (onProgress && e.total > 0) onProgress(e.loaded / e.total);
  });
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const out = new Map<TownPiece, THREE.BufferGeometry>();
  for (const name of TOWN_PIECES) {
    const node = root.getObjectByName(name);
    let mesh: THREE.Mesh | null = null;
    node?.traverse((o) => {
      if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
    });
    if (!mesh) throw new Error(`town kit: piece "${name}" missing`);
    const m = mesh as THREE.Mesh;
    out.set(name, bake(m.geometry, m.matrixWorld));
  }
  return out;
}
