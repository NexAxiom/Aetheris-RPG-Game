import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createToonGradientMap, lerp } from '../game/constants';
import { buildAnimeCharacter } from '../game/playerModel';

export type CharacterMenuTab = 'character' | 'talents' | 'weapon';

interface CharacterPreview3DProps {
  activeTab: CharacterMenuTab;
}

const TAB_CAMERA_TARGETS: Record<
  CharacterMenuTab,
  { posY: number; posZ: number; posX: number; lookY: number; lookX: number; defaultYaw: number }
> = {
  character: { posX: 0.0, posY: 1.48, posZ: 3.45, lookX: 0.0, lookY: 1.02, defaultYaw: 0.28 },
  talents: { posX: -0.22, posY: 1.42, posZ: 3.15, lookX: 0.02, lookY: 1.04, defaultYaw: -0.32 },
  weapon: { posX: 0.42, posY: 1.24, posZ: 2.38, lookX: 0.24, lookY: 0.96, defaultYaw: 0.72 },
};

export function CharacterPreview3D({ activeTab }: CharacterPreview3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tabRef = useRef<CharacterMenuTab>(activeTab);
  const userYawOffsetRef = useRef(0);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    tabRef.current = activeTab;
    // Gently re-center user drag offset when switching tabs so weapon/character framing lands cleanly
    userYawOffsetRef.current = 0;
  }, [activeTab]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setContextLost(true);
      return () => {
        if (canvas.parentNode === container) container.removeChild(canvas);
      };
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();

    // Subtle studio reflection so katana steel & gold trim gleam cleanly
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Three-point studio lighting (warm key, cool celestial fill, crisp sky rim)
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.92);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.55);
    keyLight.position.set(2.6, 4.4, 3.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.15);
    rimLight.position.set(-2.8, 3.1, -2.6);
    scene.add(rimLight);

    const goldAccentLight = new THREE.PointLight(0xfacc15, 0.75, 6);
    goldAccentLight.position.set(1.2, 0.7, 1.4);
    scene.add(goldAccentLight);

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 40);
    const initialPreset = TAB_CAMERA_TARGETS[tabRef.current];
    camera.position.set(initialPreset.posX, initialPreset.posY, initialPreset.posZ);
    camera.lookAt(initialPreset.lookX, initialPreset.lookY, 0);

    // Build Kael (exact in-game anime character model + katana)
    const toonGradientMap = createToonGradientMap();
    const heroRig = buildAnimeCharacter(scene, toonGradientMap, new THREE.Vector3(0, 0, 0));
    heroRig.contactShadow.visible = false;
    const stageGroup = new THREE.Group();
    stageGroup.add(heroRig.group);
    scene.add(stageGroup);

    // Subtle celestial stone & rune turntable pedestal beneath Kael's boots
    const pedestalGroup = new THREE.Group();
    const baseDiscGeo = new THREE.CylinderGeometry(0.92, 1.06, 0.1, 36);
    const baseDiscMat = new THREE.MeshStandardMaterial({
      color: 0x141d30,
      metalness: 0.45,
      roughness: 0.55,
    });
    const baseDisc = new THREE.Mesh(baseDiscGeo, baseDiscMat);
    baseDisc.position.y = -0.05;
    pedestalGroup.add(baseDisc);

    const outerRingGeo = new THREE.RingGeometry(0.96, 1.03, 48);
    outerRingGeo.rotateX(-Math.PI / 2);
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.position.y = 0.008;
    pedestalGroup.add(outerRing);

    const innerRingGeo = new THREE.RingGeometry(0.62, 0.65, 36);
    innerRingGeo.rotateX(-Math.PI / 2);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.position.y = 0.01;
    pedestalGroup.add(innerRing);

    scene.add(pedestalGroup);

    // Poised heroic preview stance
    heroRig.pelvisGroup.rotation.set(0, 0, 0);
    heroRig.torsoGroup.rotation.set(0, 0, 0);
    heroRig.leftLeg.rotation.set(0.05, 0, 0.05);
    heroRig.rightLeg.rotation.set(-0.06, 0, -0.05);

    // Interactive drag-to-rotate state
    let dragging = false;
    let lastX = 0;
    let currentYaw = initialPreset.defaultYaw;
    let currentCamX = initialPreset.posX;
    let currentCamY = initialPreset.posY;
    let currentCamZ = initialPreset.posZ;
    let currentLookX = initialPreset.lookX;
    let currentLookY = initialPreset.lookY;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      canvas.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      userYawOffsetRef.current += dx * 0.011;
    };
    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
    };
    syncSize();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncSize()) : null;
    resizeObserver?.observe(container);

    let rafId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    const animate = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;
      const preset = TAB_CAMERA_TARGETS[tabRef.current];

      // Smoothly frame camera based on selected tab
      const blend = 1 - Math.exp(-6.5 * dt);
      currentCamX = lerp(currentCamX, preset.posX, blend);
      currentCamY = lerp(currentCamY, preset.posY, blend);
      currentCamZ = lerp(currentCamZ, preset.posZ, blend);
      currentLookX = lerp(currentLookX, preset.lookX, blend);
      currentLookY = lerp(currentLookY, preset.lookY, blend);
      camera.position.set(currentCamX, currentCamY, currentCamZ);
      camera.lookAt(currentLookX, currentLookY, 0);

      // Gentle breathing & heroic pose modulation per tab
      const breath = Math.sin(t * 2.1);
      heroRig.bodyGroup.position.y = breath * 0.016;
      heroRig.torsoGroup.rotation.x = 0.02 + breath * 0.012;
      heroRig.headGroup.rotation.y = Math.sin(t * 0.9) * 0.06;

      if (tabRef.current === 'weapon') {
        // Hold katana forward & angled cleanly so blade details catch studio light
        heroRig.rightArm.rotation.x = lerp(heroRig.rightArm.rotation.x, -0.52 + breath * 0.03, blend);
        heroRig.rightArm.rotation.z = lerp(heroRig.rightArm.rotation.z, -0.22, blend);
        heroRig.leftArm.rotation.x = lerp(heroRig.leftArm.rotation.x, 0.14, blend);
        heroRig.leftArm.rotation.z = lerp(heroRig.leftArm.rotation.z, 0.14, blend);
        heroRig.swordGroup.rotation.x = lerp(heroRig.swordGroup.rotation.x, Math.PI * 0.24, blend);
        heroRig.swordGroup.rotation.z = lerp(heroRig.swordGroup.rotation.z, -0.18, blend);
      } else if (tabRef.current === 'talents') {
        // Poised combat-ready stance
        heroRig.rightArm.rotation.x = lerp(heroRig.rightArm.rotation.x, -0.26 + breath * 0.03, blend);
        heroRig.rightArm.rotation.z = lerp(heroRig.rightArm.rotation.z, -0.16, blend);
        heroRig.leftArm.rotation.x = lerp(heroRig.leftArm.rotation.x, -0.34 - breath * 0.02, blend);
        heroRig.leftArm.rotation.z = lerp(heroRig.leftArm.rotation.z, 0.22, blend);
        heroRig.swordGroup.rotation.x = lerp(heroRig.swordGroup.rotation.x, Math.PI * 0.34, blend);
        heroRig.swordGroup.rotation.z = lerp(heroRig.swordGroup.rotation.z, -0.06, blend);
      } else {
        // Calm heroic standing posture
        heroRig.rightArm.rotation.x = lerp(heroRig.rightArm.rotation.x, 0.1 + breath * 0.025, blend);
        heroRig.rightArm.rotation.z = lerp(heroRig.rightArm.rotation.z, -0.11, blend);
        heroRig.leftArm.rotation.x = lerp(heroRig.leftArm.rotation.x, -0.06 - breath * 0.025, blend);
        heroRig.leftArm.rotation.z = lerp(heroRig.leftArm.rotation.z, 0.11, blend);
        heroRig.swordGroup.rotation.x = lerp(heroRig.swordGroup.rotation.x, Math.PI * 0.38, blend);
        heroRig.swordGroup.rotation.z = lerp(heroRig.swordGroup.rotation.z, 0, blend);
      }

      // Gentle breeze across Kael's crimson scarf & adventurer coat tails
      for (let i = 0; i < heroRig.scarfSegments.length; i++) {
        heroRig.scarfSegments[i].rotation.x =
          (i === 0 ? 0.14 : 0.05) + Math.sin(t * 2.4 - i * 0.65) * 0.055;
      }
      for (let i = 0; i < heroRig.coatTails.length; i++) {
        heroRig.coatTails[i].rotation.x = 0.06 + Math.sin(t * 2.0 - i * 0.5) * 0.03;
      }

      const targetYaw = preset.defaultYaw + userYawOffsetRef.current + Math.sin(t * 0.45) * 0.06;
      currentYaw = lerp(currentYaw, targetYaw, 1 - Math.exp(-9 * dt));
      stageGroup.rotation.y = currentYaw;

      outerRing.rotation.z = t * 0.28;
      innerRing.rotation.z = -t * 0.42;

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };

    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
      envTex.dispose();
      toonGradientMap.dispose();
      renderer.dispose();
      if (canvas.parentNode === container) container.removeChild(canvas);
    };
  }, []);

  if (contextLost) {
    return (
      <div className="char-preview-fallback">
        <div className="char-preview-fallback-crest" aria-hidden="true">
          ✦
        </div>
        <div className="char-preview-fallback-title">Kael · Aether Wanderer</div>
        <div className="char-preview-fallback-sub">3D preview paused</div>
      </div>
    );
  }

  return <div ref={containerRef} className="char-preview-canvas-host" aria-label="Interactive 3D character model" />;
}
