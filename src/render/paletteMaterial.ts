import * as THREE from 'three';

let palette: THREE.MeshLambertMaterial | null = null;

/**
 * The one `Palette` material of ART.md, shared by the kit town and the hero assets: vertex colours, plus the tint
 * key. On an InstancedMesh, vertices coloured pure white take the instance's colour (roofs, tree crowns, shirts,
 * hair, trousers); every other colour is kept as modelled, so a few models give a varied town and crowd in one
 * draw call each. Plain meshes (the garage) keep their vertex colours.
 */
export function paletteMaterial(): THREE.MeshLambertMaterial {
  if (palette) return palette;
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <color_vertex>',
      `#if defined( USE_COLOR ) && defined( USE_INSTANCING_COLOR )
  vColor = vec4( mix( color.rgb, instanceColor.rgb, step( 2.97, color.r + color.g + color.b ) ), 1.0 );
#else
  #include <color_vertex>
#endif`,
    );
  };
  palette = m;
  return m;
}
