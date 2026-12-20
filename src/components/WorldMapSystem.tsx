import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CONFIG, clamp } from '../game/constants';
import { AetherisEngineHandle } from '../game/engine';
import { formatCountdown } from '../game/progression';
import {
  MAP_BOSS_DOMAINS,
  MAP_REGION_LABELS,
  MapBossDomain,
  MapLiveState,
  TELEPORT_WAYPOINTS,
  TeleportWaypoint,
  getRegionNameAt,
  getWaypointById,
} from '../game/waypoints';
import {
  WORLD_MAP_TEX_SIZE,
  getGenshinStyleWorldMapCanvas,
  worldToMapUV,
} from '../game/worldMapRenderer';

interface CircularMinimapProps {
  engineRef: React.MutableRefObject<AetherisEngineHandle | null>;
  onOpenFullMap: () => void;
}

/**
 * Genshin Impact-inspired Circular Minimap anchored at Top-Left.
 * Reads live player/camera telemetry via requestAnimationFrame with zero React re-renders.
 */
export function CircularMinimap({ engineRef, onOpenFullMap }: CircularMinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const mapTex = getGenshinStyleWorldMapCanvas();
    let rafId = 0;

    // Logical drawing size (rendered at 2x for crisp Retina detail)
    const logicalSize = 112;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(logicalSize * dpr);
    canvas.height = Math.round(logicalSize * dpr);

    // Visible radius around player in world meters
    const viewRadiusMeters = 66;
    const srcSpanPx = ((viewRadiusMeters * 2) / CONFIG.WORLD_SIZE) * WORLD_MAP_TEX_SIZE;
    const pxPerMeter = logicalSize / (viewRadiusMeters * 2);

    const drawCrystalIcon = (x: number, y: number, isMonolith: boolean, isSanctuary: boolean) => {
      ctx.save();
      ctx.translate(x, y);
      // Soft dark drop halo for clear contrast over bright parchment meadows
      ctx.fillStyle = 'rgba(10, 18, 30, 0.72)';
      ctx.beginPath();
      ctx.arc(0, 0, isMonolith ? 6.2 : 4.8, 0, Math.PI * 2);
      ctx.fill();

      // Faceted Genshin-style teleport diamond crystal
      ctx.beginPath();
      if (isMonolith) {
        ctx.moveTo(0, -5.6);
        ctx.lineTo(3.8, 0);
        ctx.lineTo(0, 5.6);
        ctx.lineTo(-3.8, 0);
      } else {
        ctx.moveTo(0, -4.4);
        ctx.lineTo(2.9, 0);
        ctx.lineTo(0, 4.4);
        ctx.lineTo(-2.9, 0);
      }
      ctx.closePath();
      ctx.fillStyle = isMonolith ? '#fde047' : isSanctuary ? '#6ee7b7' : '#7dd3fc';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    };

    const drawBossEmblem = (x: number, y: number, accent: 'crimson' | 'aqua' | 'violet', dead: boolean) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = dead ? 0.45 : 0.95;
      ctx.fillStyle = 'rgba(12, 16, 28, 0.8)';
      ctx.beginPath();
      ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle =
        accent === 'crimson' ? '#fb7185' : accent === 'aqua' ? '#38bdf8' : '#c084fc';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Inner diamond crest
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.moveTo(0, -2.6);
      ctx.lineTo(2.6, 0);
      ctx.lineTo(0, 2.6);
      ctx.lineTo(-2.6, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const render = () => {
      rafId = requestAnimationFrame(render);
      const engine = engineRef.current;
      const state: MapLiveState | null = engine ? engine.getMapState() : null;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, logicalSize, logicalSize);

      const cx = logicalSize * 0.5;
      const cy = logicalSize * 0.5;
      const radius = logicalSize * 0.5 - 1;

      // Circular clip mask
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.clip();

      // Warm parchment-slate backing beyond outer world boundary
      ctx.fillStyle = '#536154';
      ctx.fillRect(0, 0, logicalSize, logicalSize);

      const px = state ? state.playerX : 0;
      const pz = state ? state.playerZ : 6.5;
      const playerYaw = state ? state.playerYaw : Math.PI;
      const cameraYaw = state ? state.cameraYaw : 0;

      // Draw cropped region of the pre-rendered Genshin world map centered on player
      const { u, v } = worldToMapUV(px, pz);
      const srcCenterX = u * WORLD_MAP_TEX_SIZE;
      const srcCenterY = v * WORLD_MAP_TEX_SIZE;
      const halfSrc = srcSpanPx * 0.5;

      ctx.drawImage(
        mapTex,
        srcCenterX - halfSrc,
        srcCenterY - halfSrc,
        srcSpanPx,
        srcSpanPx,
        0,
        0,
        logicalSize,
        logicalSize,
      );

      // Draw visible boss domain crests
      for (let i = 0; i < MAP_BOSS_DOMAINS.length; i++) {
        const b = MAP_BOSS_DOMAINS[i];
        const mx = cx + (b.x - px) * pxPerMeter;
        const my = cy + (b.z - pz) * pxPerMeter;
        if (Math.hypot(mx - cx, my - cy) <= radius - 6) {
          const dead = state ? state.bossStates[b.id].dead : false;
          drawBossEmblem(mx, my, b.accent, dead);
        }
      }

      // Draw visible waypoint crystals
      for (let i = 0; i < TELEPORT_WAYPOINTS.length; i++) {
        const wp = TELEPORT_WAYPOINTS[i];
        const mx = cx + (wp.x - px) * pxPerMeter;
        const my = cy + (wp.z - pz) * pxPerMeter;
        if (Math.hypot(mx - cx, my - cy) <= radius - 5) {
          drawCrystalIcon(mx, my, wp.kind === 'monolith', wp.kind === 'sanctuary');
        }
      }

      // Draw Genshin-style golden diamond quest marker (clamped to rim when far away)
      if (state?.trackedQuest) {
        const rawX = (state.trackedQuest.x - px) * pxPerMeter;
        const rawY = (state.trackedQuest.z - pz) * pxPerMeter;
        const rawDist = Math.hypot(rawX, rawY);
        const maxR = radius - 9;
        const clamped = rawDist > maxR;
        const qx = clamped ? cx + (rawX / rawDist) * maxR : cx + rawX;
        const qy = clamped ? cy + (rawY / rawDist) * maxR : cy + rawY;

        ctx.save();
        ctx.translate(qx, qy);
        ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
        ctx.shadowBlur = 4;
        ctx.fillStyle = 'rgba(18, 20, 30, 0.9)';
        ctx.beginPath();
        ctx.arc(0, 0, clamped ? 6.6 : 7.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0, clamped ? -5.8 : -6.6);
        ctx.lineTo(clamped ? 4.4 : 5.0, 0);
        ctx.lineTo(0, clamped ? 5.8 : 6.6);
        ctx.lineTo(clamped ? -4.4 : -5.0, 0);
        ctx.closePath();
        ctx.fillStyle = '#fde047';
        ctx.fill();
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fffbeb';
        ctx.fill();
        ctx.restore();
      }

      // Draw translucent Genshin-style Camera View Cone
      const camAngle = Math.atan2(-Math.cos(cameraYaw), -Math.sin(cameraYaw));
      const coneSpread = 0.46;
      const coneLen = 30;
      const coneGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, coneLen);
      coneGrad.addColorStop(0, 'rgba(255, 252, 232, 0.48)');
      coneGrad.addColorStop(0.65, 'rgba(255, 250, 224, 0.16)');
      coneGrad.addColorStop(1, 'rgba(255, 250, 224, 0)');
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, coneLen, camAngle - coneSpread, camAngle + coneSpread);
      ctx.closePath();
      ctx.fill();

      // Draw crisp golden-white directional Player Arrow at center
      const playerAngle = Math.atan2(Math.cos(playerYaw), Math.sin(playerYaw));
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(playerAngle);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = 4;
      ctx.beginPath();
      ctx.moveTo(7.4, 0);
      ctx.lineTo(-5.2, -5.0);
      ctx.lineTo(-2.6, 0);
      ctx.lineTo(-5.2, 5.0);
      ctx.closePath();
      ctx.fillStyle = '#fffbeb';
      ctx.fill();
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.restore();

      // Soft inner shadow vignette for embedded glass compass depth
      const innerVig = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius);
      innerVig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      innerVig.addColorStop(1, 'rgba(10, 14, 24, 0.45)');
      ctx.fillStyle = innerVig;
      ctx.fillRect(0, 0, logicalSize, logicalSize);

      ctx.restore();
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [engineRef]);

  const stopInputBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <div id="minimap-shell">
      <button
        id="minimap-btn"
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenFullMap();
        }}
        onPointerDown={stopInputBubble}
        onTouchStart={stopInputBubble}
        aria-label="Open World Map"
        title="Open World Map (M)"
      >
        <span className="minimap-ring-outer" aria-hidden="true" />
        <canvas ref={canvasRef} className="minimap-canvas" />
        <span className="minimap-north-badge" aria-hidden="true">
          N
        </span>
        <span className="minimap-expand-badge" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 5.8V2.5h3.3M13.5 5.8V2.5h-3.3M2.5 10.2v3.3h3.3M13.5 10.2v3.3h-3.3" />
          </svg>
        </span>
      </button>
    </div>
  );
}

interface FullScreenWorldMapProps {
  open: boolean;
  engineRef: React.MutableRefObject<AetherisEngineHandle | null>;
  onClose: () => void;
  onTeleport: (waypointId: string) => void;
}

/**
 * Full-Screen Interactive Genshin Impact-Style World Map.
 * Supports smooth drag-to-pan, mouse-wheel & button zoom, crisp vector waypoint crystals,
 * live player arrow + camera cone, boss domain status, and a sliding right-side Teleport Sidebar.
 */
export function FullScreenWorldMap({
  open,
  engineRef,
  onClose,
  onTeleport,
}: FullScreenWorldMapProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [mapState, setMapState] = useState<MapLiveState | null>(null);
  const [selectedWpId, setSelectedWpId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1.12);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    origPanX: 0,
    origPanY: 0,
    moved: false,
  });

  // Base square map size in logical pixels before zoom
  const baseBoardSize = 760;

  const clampPan = useCallback(
    (nx: number, ny: number, nextZoom: number) => {
      const vp = viewportRef.current;
      const vw = vp ? vp.clientWidth : window.innerWidth;
      const vh = vp ? vp.clientHeight : window.innerHeight;
      const scaled = baseBoardSize * nextZoom;
      const maxX = Math.max(120, (scaled - vw) * 0.5 + 160);
      const maxY = Math.max(120, (scaled - vh) * 0.5 + 120);
      return {
        x: clamp(nx, -maxX, maxX),
        y: clamp(ny, -maxY, maxY),
      };
    },
    [],
  );

  // Focus map smoothly around a world (x, z) coordinate
  const centerOnWorldPos = useCallback(
    (wx: number, wz: number, targetZoom?: number, offsetLeftForSidebar = false) => {
      const zVal = targetZoom ?? zoom;
      const { u, v } = worldToMapUV(wx, wz);
      const dx = (0.5 - u) * baseBoardSize * zVal;
      const dy = (0.5 - v) * baseBoardSize * zVal;
      const sidebarShift = offsetLeftForSidebar && window.innerWidth > 720 ? -130 : 0;
      setPan(clampPan(dx + sidebarShift, dy, zVal));
    },
    [clampPan, zoom],
  );

  // Snapshot live engine state & paint the cached topographic canvas whenever map opens
  useEffect(() => {
    if (!open) {
      setSelectedWpId(null);
      return;
    }

    const state = engineRef.current?.getMapState() ?? null;
    setMapState(state);
    setNowMs(Date.now());

    // Fit map comfortably to viewport on open, centered lightly around Kael
    const fitZoom = clamp(
      Math.min(window.innerWidth, window.innerHeight) / baseBoardSize * 1.15,
      0.86,
      1.28,
    );
    setZoom(fitZoom);
    if (state) {
      const { u, v } = worldToMapUV(state.playerX, state.playerZ);
      const dx = (0.5 - u) * baseBoardSize * fitZoom;
      const dy = (0.5 - v) * baseBoardSize * fitZoom;
      setPan(clampPan(dx, dy, fitZoom));
    } else {
      setPan({ x: 0, y: 0 });
    }

    // Paint cached Genshin topographic map onto the display canvas
    requestAnimationFrame(() => {
      const target = bgCanvasRef.current;
      if (!target) return;
      target.width = WORLD_MAP_TEX_SIZE;
      target.height = WORLD_MAP_TEX_SIZE;
      const ctx = target.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(getGenshinStyleWorldMapCanvas(), 0, 0);
    });

    // Tick boss respawn countdown timers cleanly while map is open
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
      const fresh = engineRef.current?.getMapState();
      if (fresh) setMapState(fresh);
    }, 1000);

    return () => window.clearInterval(interval);
  }, [open, engineRef, clampPan]);

  const selectedWaypoint: TeleportWaypoint | null = useMemo(
    () => (selectedWpId ? getWaypointById(selectedWpId) ?? null : null),
    [selectedWpId],
  );

  // Keyboard shortcuts while map is open: Escape closes, Enter teleports if a crystal is selected
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (selectedWpId) {
          setSelectedWpId(null);
        } else {
          onClose();
        }
      } else if (e.code === 'Enter' && selectedWpId) {
        e.preventDefault();
        onTeleport(selectedWpId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, selectedWpId, onClose, onTeleport]);

  if (!open) return null;

  const handleSelectWaypoint = (wp: TeleportWaypoint, e?: React.MouseEvent) => {
    e?.stopPropagation();
    engineRef.current?.playMapSound('select');
    setSelectedWpId(wp.id);
    centerOnWorldPos(wp.x, wp.z, Math.max(zoom, 1.08), true);
  };

  const handleSelectBossDomain = (boss: MapBossDomain, e: React.MouseEvent) => {
    e.stopPropagation();
    const wp = getWaypointById(boss.nearestWaypointId);
    if (wp) {
      handleSelectWaypoint(wp);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
      moved: false,
    };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 5) {
      dragRef.current.moved = true;
    }
    setPan(clampPan(dragRef.current.origPanX + dx, dragRef.current.origPanY + dy, zoom));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const wasClick = !dragRef.current.moved;
    dragRef.current.active = false;
    setDragging(false);
    if (wasClick && selectedWpId) {
      setSelectedWpId(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.16 : -0.16;
    const nextZoom = clamp(Number((zoom + delta).toFixed(2)), 0.78, 2.35);
    if (nextZoom === zoom) return;
    const ratio = nextZoom / zoom;
    setZoom(nextZoom);
    setPan((prev) => clampPan(prev.x * ratio, prev.y * ratio, nextZoom));
  };

  const adjustZoom = (delta: number) => {
    const nextZoom = clamp(Number((zoom + delta).toFixed(2)), 0.78, 2.35);
    const ratio = nextZoom / zoom;
    setZoom(nextZoom);
    setPan((prev) => clampPan(prev.x * ratio, prev.y * ratio, nextZoom));
  };

  const playerX = mapState?.playerX ?? 0;
  const playerZ = mapState?.playerZ ?? 6.5;
  const playerYaw = mapState?.playerYaw ?? Math.PI;
  const cameraYaw = mapState?.cameraYaw ?? 0;
  const playerUV = worldToMapUV(playerX, playerZ);
  const currentRegion = getRegionNameAt(playerX, playerZ);

  // Rotation angles in degrees for CSS transform (0deg = pointing UP/North)
  const playerDeg = (Math.atan2(Math.sin(playerYaw), -Math.cos(playerYaw)) * 180) / Math.PI;
  const camDeg = (Math.atan2(-Math.sin(cameraYaw), Math.cos(cameraYaw)) * 180) / Math.PI;

  const selectedDistMeters = selectedWaypoint
    ? Math.round(Math.hypot(selectedWaypoint.x - playerX, selectedWaypoint.z - playerZ))
    : 0;

  const selectedBossInfo = selectedWaypoint?.nearbyBossId
    ? MAP_BOSS_DOMAINS.find((b) => b.id === selectedWaypoint.nearbyBossId) ?? null
    : null;
  const selectedBossLive =
    selectedBossInfo && mapState ? mapState.bossStates[selectedBossInfo.id] : null;

  const shardsCollected = mapState
    ? (mapState.shards.ember ? 1 : 0) +
      (mapState.shards.tide ? 1 : 0) +
      (mapState.shards.eclipse ? 1 : 0)
    : 0;

  return (
    <div
      id="world-map-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Aetheris World Map"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      {/* Top-Left Cartographic Header */}
      <div className="wmap-topbar-left">
        <div className="wmap-crest" aria-hidden="true">
          <svg viewBox="0 0 28 28" width="24" height="24" fill="none">
            <polygon points="14,2 26,14 14,26 2,14" stroke="#f6d57a" strokeWidth="1.5" fill="rgba(14,22,38,0.85)" />
            <polygon points="14,6.5 18.5,14 14,21.5 9.5,14" fill="#7dd3fc" />
            <circle cx="14" cy="14" r="2.2" fill="#fffbeb" />
          </svg>
        </div>
        <div className="wmap-title-block">
          <div className="wmap-title">AETHERIS</div>
          <div className="wmap-meta">
            <span>{currentRegion}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{shardsCollected} / 3 Shards</span>
          </div>
        </div>
      </div>

      {/* Top-Right Close Button */}
      <button
        type="button"
        className="wmap-close-btn"
        onClick={onClose}
        aria-label="Close World Map"
        title="Close Map (Esc / M)"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>

      {/* Interactive Pan & Zoom Map Canvas Viewport */}
      <div
        ref={viewportRef}
        className={`wmap-viewport ${dragging ? 'dragging' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      >
        <div
          className="wmap-board"
          style={{
            width: `${baseBoardSize}px`,
            height: `${baseBoardSize}px`,
            transform: `translate(-50%, -50%) translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          }}
        >
          {/* Decorative Parchment Map Border Frame */}
          <div className="wmap-board-frame" aria-hidden="true" />
          <canvas ref={bgCanvasRef} className="wmap-terrain-canvas" />

          {/* Cartographic Compass Rose (South-West Corner of Map) */}
          <div className="wmap-compass-rose" aria-hidden="true">
            <svg viewBox="0 0 72 72" width="66" height="66" fill="none">
              <circle cx="36" cy="36" r="28" stroke="rgba(246, 213, 122, 0.45)" strokeWidth="1" strokeDasharray="3 3" />
              <circle cx="36" cy="36" r="18" stroke="rgba(246, 213, 122, 0.32)" strokeWidth="0.9" />
              <polygon points="36,6 40,32 36,28 32,32" fill="#f6d57a" />
              <polygon points="36,66 40,40 36,44 32,40" fill="rgba(246, 213, 122, 0.45)" />
              <polygon points="66,36 40,40 44,36 40,32" fill="rgba(246, 213, 122, 0.45)" />
              <polygon points="6,36 32,40 28,36 32,32" fill="rgba(246, 213, 122, 0.45)" />
              <text x="36" y="18" textAnchor="middle" fill="#fffbeb" fontSize="8" fontWeight="700" fontFamily="Cinzel, serif">
                N
              </text>
            </svg>
          </div>

          {/* Region Typography Labels */}
          {MAP_REGION_LABELS.map((reg) => {
            const { u, v } = worldToMapUV(reg.x, reg.z);
            return (
              <div
                key={reg.id}
                className={`wmap-region-label size-${reg.size}`}
                style={{ left: `${u * 100}%`, top: `${v * 100}%` }}
                aria-hidden="true"
              >
                {reg.name}
              </div>
            );
          })}

          {/* Boss Domain Markers */}
          {MAP_BOSS_DOMAINS.map((boss) => {
            const { u, v } = worldToMapUV(boss.x, boss.z);
            const live = mapState?.bossStates[boss.id];
            const isDefeated = live?.dead ?? false;
            const isSealed = live?.sealed ?? false;
            const isQuestTarget = mapState?.trackedQuest?.bossId === boss.id;
            return (
              <button
                key={boss.id}
                type="button"
                className={`wmap-boss-pin accent-${boss.accent} ${isDefeated ? 'defeated' : ''} ${isSealed ? 'sealed' : ''} ${isQuestTarget ? 'quest-target' : ''}`}
                style={{ left: `${u * 100}%`, top: `${v * 100}%` }}
                onClick={(e) => handleSelectBossDomain(boss, e)}
                title={`${boss.name} · ${boss.domainName}${isQuestTarget ? ' (Active Quest)' : ''}`}
              >
                {isQuestTarget && <span className="wmap-quest-ring" aria-hidden="true" />}
                <span className="wmap-boss-icon" aria-hidden="true">
                  <svg viewBox="0 0 28 28" width="22" height="22" fill="none">
                    <polygon
                      points="14,2.5 25.5,14 14,25.5 2.5,14"
                      fill="rgba(12, 16, 28, 0.9)"
                      stroke={isQuestTarget ? '#fde047' : 'currentColor'}
                      strokeWidth={isQuestTarget ? '2.1' : '1.8'}
                    />
                    {isSealed ? (
                      <path
                        d="M11 13v-2a3 3 0 0 1 6 0v2M9.5 13h9v6h-9z"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinejoin="round"
                      />
                    ) : (
                      <path
                        d="M14 7.5L17.5 14L14 20.5L10.5 14Z"
                        fill={isQuestTarget ? '#fde047' : 'currentColor'}
                      />
                    )}
                  </svg>
                </span>
                <span className="wmap-boss-name">{boss.name}</span>
              </button>
            );
          })}

          {/* Interactive Genshin-Style Teleport Crystal Waypoints */}
          {TELEPORT_WAYPOINTS.map((wp) => {
            const { u, v } = worldToMapUV(wp.x, wp.z);
            const isSelected = selectedWpId === wp.id;
            return (
              <button
                key={wp.id}
                type="button"
                className={`wmap-crystal-pin kind-${wp.kind} accent-${wp.accent} ${isSelected ? 'selected' : ''}`}
                style={{ left: `${u * 100}%`, top: `${v * 100}%` }}
                onClick={(e) => handleSelectWaypoint(wp, e)}
                aria-label={`Select ${wp.name} Teleport Crystal`}
                aria-pressed={isSelected}
              >
                {isSelected && <span className="wmap-crystal-select-ring" aria-hidden="true" />}
                <span className="wmap-crystal-glyph" aria-hidden="true">
                  {wp.kind === 'monolith' ? (
                    <svg viewBox="0 0 32 32" width="28" height="28" fill="none">
                      <circle cx="16" cy="16" r="12.5" fill="rgba(14, 22, 36, 0.88)" stroke="#f6d57a" strokeWidth="1.5" />
                      <path d="M16 4.8L21.5 16L16 27.2L10.5 16Z" fill="#fde047" stroke="#ffffff" strokeWidth="1.1" />
                      <path d="M16 9.5L18.6 16L16 22.5L13.4 16Z" fill="#7dd3fc" />
                    </svg>
                  ) : wp.kind === 'sanctuary' ? (
                    <svg viewBox="0 0 30 30" width="25" height="25" fill="none">
                      <circle cx="15" cy="15" r="11.5" fill="rgba(12, 26, 26, 0.88)" stroke="#6ee7b7" strokeWidth="1.5" />
                      <path d="M15 5.5L20 15L15 24.5L10 15Z" fill="#34d399" stroke="#ecfdf5" strokeWidth="1.1" />
                      <circle cx="15" cy="15" r="2.2" fill="#ffffff" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 28 32" width="24" height="28" fill="none">
                      <path
                        d="M14 2L22 14.5L14 29.5L6 14.5Z"
                        fill="rgba(12, 22, 38, 0.9)"
                        stroke="#7dd3fc"
                        strokeWidth="1.5"
                      />
                      <path
                        d="M14 5.2L19.2 14.5L14 25.4L8.8 14.5Z"
                        fill="#38bdf8"
                        stroke="#f0f9ff"
                        strokeWidth="1.1"
                      />
                      <path d="M14 9.5L16.2 14.5L14 19.6L11.8 14.5Z" fill="#ffffff" />
                    </svg>
                  )}
                </span>
                <span className="wmap-crystal-tip">{wp.name}</span>
              </button>
            );
          })}

          {/* Live Player Marker & Camera View Cone */}
          <div
            className="wmap-player-marker"
            style={{ left: `${playerUV.u * 100}%`, top: `${playerUV.v * 100}%` }}
            aria-label="Your current location"
          >
            <div
              className="wmap-player-cone"
              style={{ transform: `translate(-50%, -50%) rotate(${camDeg}deg)` }}
            />
            <div
              className="wmap-player-arrow"
              style={{ transform: `translate(-50%, -50%) rotate(${playerDeg}deg)` }}
            >
              <svg viewBox="0 0 28 28" width="24" height="24" fill="none">
                <path
                  d="M14 3.5L21.5 22.5L14 18.2L6.5 22.5Z"
                  fill="#fffbeb"
                  stroke="#d97706"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom-Left Zoom & Center Controls */}
      <div className="wmap-controls">
        <button
          type="button"
          className="wmap-ctrl-btn"
          onClick={() => adjustZoom(0.24)}
          aria-label="Zoom In"
          title="Zoom In"
        >
          +
        </button>
        <button
          type="button"
          className="wmap-ctrl-btn"
          onClick={() => adjustZoom(-0.24)}
          aria-label="Zoom Out"
          title="Zoom Out"
        >
          −
        </button>
        <button
          type="button"
          className="wmap-ctrl-btn locate"
          onClick={() => centerOnWorldPos(playerX, playerZ, Math.max(zoom, 1.1), Boolean(selectedWpId))}
          aria-label="Center on Kael"
          title="Center on Kael"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <circle cx="10" cy="10" r="4.5" />
            <path d="M10 2.5v2.5M10 15v2.5M2.5 10H5M15 10h2.5" />
          </svg>
        </button>
      </div>

      {/* Subtle Bottom-Center Hint when no crystal is selected */}
      {!selectedWaypoint && (
        <div className="wmap-bottom-hint">
          Select any Crystal Waypoint on the map to teleport · Drag to pan · Scroll to zoom
        </div>
      )}

      {/* Right-Side Genshin Impact-Style Teleport Crystal Sidebar */}
      <aside
        id="map-waypoint-sidebar"
        className={selectedWaypoint ? 'open' : ''}
        aria-hidden={!selectedWaypoint}
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
      >
        {selectedWaypoint && (
          <div className="wmap-sidebar-inner">
            <div className="wmap-sidebar-top">
              <div className="wmap-sidebar-header">
                <div className="wmap-sidebar-kicker">{selectedWaypoint.subtitle}</div>
                <button
                  type="button"
                  className="wmap-sidebar-close"
                  onClick={() => setSelectedWpId(null)}
                  aria-label="Close Waypoint Details"
                >
                  ×
                </button>
              </div>

              <div className="wmap-sidebar-title-row">
                <span className={`wmap-sidebar-gem accent-${selectedWaypoint.accent}`} aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
                    <path
                      d="M12 2.5L18.5 12L12 21.5L5.5 12Z"
                      fill="currentColor"
                      stroke="#ffffff"
                      strokeWidth="1.2"
                    />
                  </svg>
                </span>
                <div className="wmap-sidebar-title-wrap">
                  <h2 className="wmap-sidebar-title">{selectedWaypoint.name}</h2>
                  <div className="wmap-sidebar-meta">
                    <span>{selectedWaypoint.region}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{selectedDistMeters}m away</span>
                  </div>
                </div>
              </div>

              <div className="wmap-sidebar-divider" aria-hidden="true" />
            </div>

            <div className="wmap-sidebar-scroll">
              <p className="wmap-sidebar-desc">{selectedWaypoint.description}</p>

              {/* Real gameplay info for this waypoint */}
              <div className="wmap-sidebar-notes">
                {selectedWaypoint.restoresVitals && (
                  <div className="wmap-sidebar-note sanctuary">
                    <span className="wmap-note-label">Sanctuary Blessing</span>
                    <span className="wmap-note-value">Restores HP &amp; Stamina on arrival</span>
                  </div>
                )}

                {selectedBossInfo && selectedBossLive && (
                  <div className="wmap-sidebar-note">
                    <span className="wmap-note-label">Nearby Guardian</span>
                    <span className="wmap-note-value">
                      {selectedBossInfo.name} ·{' '}
                      {selectedBossLive.sealed
                        ? selectedBossInfo.id === 'mizuchi'
                          ? 'Sealed (Complete Chapter I · Defeat Kurogane)'
                          : 'Sealed (Collect Ember & Tide Shards)'
                        : selectedBossLive.dead && selectedBossLive.respawnAt
                          ? `Respawning in ${formatCountdown(Math.max(0, selectedBossLive.respawnAt - nowMs))}`
                          : selectedBossLive.dead
                            ? 'Vanquished'
                            : 'Awaiting Challenger'}
                    </span>
                  </div>
                )}

                <div className="wmap-sidebar-note">
                  <span className="wmap-note-label">Coordinates</span>
                  <span className="wmap-note-value tabular-nums">
                    {Math.round(selectedWaypoint.x)}E, {Math.round(-selectedWaypoint.z)}N
                  </span>
                </div>
              </div>
            </div>

            <div className="wmap-sidebar-footer">
              <button
                type="button"
                className="wmap-teleport-btn"
                onClick={() => onTeleport(selectedWaypoint.id)}
              >
                <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
                  <path d="M10 2L14.5 10L10 18L5.5 10Z" fill="currentColor" />
                </svg>
                <span>Teleport</span>
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
