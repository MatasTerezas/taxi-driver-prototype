import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bake } from './gltfBake';

/** Node names the Blender cab must have (docs/ART.md, DESIGN §13). */
export const CAB_NODES = {
  body: 'Body',
  wheels: ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'],
  brakeLights: 'BrakeLights',
  /** Static palette parts, merged into one draw call. */
  static: ['Trim', 'TaxiSign', 'Headlights'],
} as const;

/** One wheel: geometry centred on its axle, plus where that axle sits in cab space. */
export interface CabWheel {
  geometry: THREE.BufferGeometry;
  x: number;
  y: number;
  z: number;
  front: boolean;
}

/** The cab model as plain geometry in cab space (forward +z, y up, origin at the base centre). */
export interface CabParts {
  /** Panels for the single `Paint` material (DESIGN §13). */
  body: THREE.BufferGeometry;
  /** Trim, TAXI sign and headlights, vertex-coloured from the shared palette. */
  trim: THREE.BufferGeometry;
  brakeLights: THREE.BufferGeometry;
  wheels: CabWheel[];
  wheelRadius: number;
}

/**
 * Loads the Blender cab (.glb, meshopt + quantized by gltf-transform) and bakes every node's transform
 * into plain float geometry, so the view can rebuild it on its own materials and pivots.
 * Rejects if a required node is missing, so the caller keeps the placeholder (DESIGN §10).
 */
export async function loadCabParts(url: string): Promise<CabParts> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  const root = gltf.scene;
  root.updateMatrixWorld(true);

  const take = (name: string): THREE.BufferGeometry => {
    const node = root.getObjectByName(name);
    let mesh: THREE.Mesh | null = null;
    node?.traverse((o) => {
      if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
    });
    if (!mesh) throw new Error(`cab model: node "${name}" missing`);
    const m = mesh as THREE.Mesh;
    return bake(m.geometry, m.matrixWorld);
  };

  const body = take(CAB_NODES.body);
  const trim = mergeGeometries(CAB_NODES.static.map(take));
  if (!trim) throw new Error('cab model: static parts could not be merged');
  const brakeLights = take(CAB_NODES.brakeLights);

  const box = new THREE.Box3();
  const centre = new THREE.Vector3();
  let wheelRadius = 0.36;
  const wheels = CAB_NODES.wheels.map((name, i): CabWheel => {
    const g = take(name);
    g.computeBoundingBox();
    box.copy(g.boundingBox ?? box);
    box.getCenter(centre);
    wheelRadius = (box.max.y - box.min.y) / 2;
    g.translate(-centre.x, -centre.y, -centre.z);
    return { geometry: g, x: centre.x, y: centre.y, z: centre.z, front: i < 2 };
  });
  return { body, trim, brakeLights, wheels, wheelRadius };
}
