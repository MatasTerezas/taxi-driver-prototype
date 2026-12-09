import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { bake } from './gltfBake';

/**
 * Loads a GLB of named meshes (town kit, hero assets) as plain float geometry per name, each node's transform
 * (gltf-transform's dequantization included) baked in. Returns only the names found; callers decide whether a
 * missing one is fatal (town kit) or drops one view to its placeholder (hero assets).
 */
export async function loadPieces<T extends string>(
  url: string,
  names: readonly T[],
  onProgress?: (frac: number) => void,
): Promise<Map<T, THREE.BufferGeometry>> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url, (e) => {
    if (onProgress && e.total > 0) onProgress(e.loaded / e.total);
  });
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const out = new Map<T, THREE.BufferGeometry>();
  for (const name of names) {
    const node = root.getObjectByName(name);
    let mesh: THREE.Mesh | null = null;
    node?.traverse((o) => {
      if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
    });
    if (!mesh) continue;
    const m = mesh as THREE.Mesh;
    out.set(name, bake(m.geometry, m.matrixWorld));
  }
  return out;
}

let palette: THREE.MeshLambertMaterial | null = null;

/** The shared `Palette` material of the hero assets (vertex colours, ART.md): one program for all of them. */
export function heroMaterial(): THREE.MeshLambertMaterial {
  palette ??= new THREE.MeshLambertMaterial({ vertexColors: true });
  return palette;
}
