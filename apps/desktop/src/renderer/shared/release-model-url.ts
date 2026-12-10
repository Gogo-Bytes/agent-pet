import { useGLTF } from '@react-three/drei';
import { Mesh, SkinnedMesh, Texture, type BufferGeometry, type Material, type Object3D } from 'three';

const loadedScenes = new Map<string, Object3D>();

function disposeObjectResources(root: Object3D): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();

  root.traverse(node => {
    if (node instanceof SkinnedMesh) node.skeleton.dispose();
    if (!(node instanceof Mesh)) return;
    if (node.geometry) geometries.add(node.geometry);
    const list = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of list) {
      if (!material) continue;
      materials.add(material);
      for (const value of Object.values(material as unknown as Record<string, unknown>)) {
        if (value instanceof Texture) textures.add(value);
      }
    }
  });

  for (const texture of textures) texture.dispose();
  for (const material of materials) material.dispose();
  for (const geometry of geometries) geometry.dispose();
}

export function registerModelScene(url: string, scene: Object3D): void {
  loadedScenes.set(url, scene);
}

export function releaseModelUrl(url: string): void {
  const scene = loadedScenes.get(url);
  if (scene) {
    loadedScenes.delete(url);
    disposeObjectResources(scene);
  }
  useGLTF.clear(url);
  URL.revokeObjectURL(url);
}
