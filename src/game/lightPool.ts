import * as THREE from 'three';

const POOL_SIZE = 6;

interface PooledLightEntry {
  light: THREE.PointLight;
  inUse: boolean;
  lastUsedOrder: number;
}

let pool: PooledLightEntry[] = [];
let activeScene: THREE.Scene | null = null;
let useCounter = 0;

/**
 * Attaches a fixed pool of PointLights to the scene once at startup so the shader
 * light count (`NUM_POINT_LIGHTS`) never changes during combat or respawn.
 * Eliminates full-scene WebGL shader recompilation stutters on every boss attack.
 */
export function initLightPool(scene: THREE.Scene): void {
  disposeLightPool();
  activeScene = scene;
  pool = [];
  useCounter = 0;

  for (let i = 0; i < POOL_SIZE; i++) {
    const light = new THREE.PointLight(0xffffff, 0, 14, 1.8);
    light.position.set(0, -1000, 0);
    light.castShadow = false;
    scene.add(light);
    pool.push({ light, inUse: false, lastUsedOrder: 0 });
  }
}

/**
 * Acquires a pooled PointLight without adding/removing anything from the Three.js scene.
 * If all lights are momentarily busy, smoothly recycles the oldest light.
 */
export function acquirePooledLight(
  colorHex: number,
  intensity = 0,
  distance = 14,
  decay = 1.8,
): THREE.PointLight | null {
  if (pool.length === 0) return null;

  let chosen: PooledLightEntry | null = null;
  for (let i = 0; i < pool.length; i++) {
    if (!pool[i].inUse) {
      chosen = pool[i];
      break;
    }
  }

  if (!chosen) {
    // Gracefully recycle the oldest light if more than POOL_SIZE bursts overlap
    chosen = pool[0];
    for (let i = 1; i < pool.length; i++) {
      if (pool[i].lastUsedOrder < chosen.lastUsedOrder) {
        chosen = pool[i];
      }
    }
  }

  chosen.inUse = true;
  chosen.lastUsedOrder = ++useCounter;
  chosen.light.color.setHex(colorHex);
  chosen.light.intensity = intensity;
  chosen.light.distance = distance;
  chosen.light.decay = decay;
  return chosen.light;
}

/**
 * Releases a pooled PointLight back to idle (`intensity = 0`) while keeping it in the scene.
 */
export function releasePooledLight(light: THREE.PointLight | null | undefined): void {
  if (!light) return;
  for (let i = 0; i < pool.length; i++) {
    if (pool[i].light === light) {
      pool[i].inUse = false;
      pool[i].light.intensity = 0;
      pool[i].light.position.set(0, -1000, 0);
      return;
    }
  }
}

export function disposeLightPool(): void {
  if (activeScene) {
    for (let i = 0; i < pool.length; i++) {
      activeScene.remove(pool[i].light);
      pool[i].light.dispose();
    }
  }
  pool = [];
  activeScene = null;
  useCounter = 0;
}
