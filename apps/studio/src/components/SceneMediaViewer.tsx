import { SpinViewer, normalizeFrame } from "@avirasphere/spin-viewer";
import { useMemo, useState } from "react";
import type { TourHotspot, TourScene, TourView } from "../data/mediaApi";
import { Icon } from "./Icon";
import { Panorama360Viewer } from "./Panorama360Viewer";

export interface SceneMediaViewerProps {
  readonly scene: TourScene;
  readonly autoRotate?: boolean;
  readonly showHint?: boolean;
  readonly onViewChange?: (view: TourView) => void;
  readonly onHotspotSelect?: (hotspot: TourHotspot) => void;
}

function normalizedYaw(value: number): number {
  return ((value + 180) % 360 + 360) % 360 - 180;
}

function frameFromYaw(yaw: number, frameCount: number): number {
  return normalizeFrame(Math.round((((yaw % 360) + 360) % 360) / 360 * frameCount), frameCount);
}

function hotspotPosition(hotspot: TourHotspot, currentYaw: number, spherical: boolean): { left: string; top: string; hidden: boolean } {
  const delta = normalizedYaw(hotspot.yaw - currentYaw);
  const hidden = spherical && Math.abs(delta) > 88;
  const x = spherical ? 50 + delta / 176 * 100 : 50 + hotspot.yaw / 360 * 100;
  const y = Math.max(8, Math.min(88, 50 - hotspot.pitch / 178 * 100));
  return { left: `${Math.max(4, Math.min(96, x))}%`, top: `${y}%`, hidden };
}

export function SceneMediaViewer({ scene, autoRotate = false, showHint = true, onViewChange, onHotspotSelect }: SceneMediaViewerProps) {
  const frameCount = scene.frameUrls?.length ?? scene.frameCount ?? 1;
  const [frame, setFrame] = useState(() => frameFromYaw(scene.initialView.yaw, frameCount));
  const currentYaw = normalizedYaw(frame / Math.max(1, frameCount) * 360);
  const visibleHotspots = useMemo(() => scene.hotspots.map((hotspot) => ({
    hotspot,
    position: hotspotPosition(hotspot, currentYaw, scene.kind === "spin"),
  })), [currentYaw, scene.hotspots, scene.kind]);

  if (scene.kind === "panorama" || !scene.kind) {
    return <Panorama360Viewer imageUrl={scene.previewUrl} ariaLabel={`Look around ${scene.title}`} autoRotate={autoRotate} initialView={scene.initialView} hotspots={scene.hotspots} onViewChange={onViewChange} onHotspotSelect={onHotspotSelect} showHint={showHint} />;
  }

  const selectFrame = (nextFrame: number) => {
    setFrame(nextFrame);
    onViewChange?.({ yaw: normalizedYaw(nextFrame / Math.max(1, frameCount) * 360), pitch: 0, fov: 72 });
  };

  return (
    <section className="scene-media-viewer" data-kind={scene.kind}>
      {scene.kind === "spin" ? (
        <SpinViewer frame={frame} frameCount={frameCount} frameUrls={scene.frameUrls} onFrameChange={selectFrame} ariaLabel={`Rotate ${scene.title}`} />
      ) : (
        <div className="scene-media-viewer__image"><img src={scene.previewUrl} alt={scene.title} /></div>
      )}
      <div className="scene-media-viewer__hotspots" aria-label="Scene hotspots">
        {visibleHotspots.map(({ hotspot, position }) => !position.hidden && (
          <button
            type="button"
            key={hotspot.id}
            className="scene-media-hotspot"
            data-kind={hotspot.kind}
            data-style={hotspot.style ?? "white"}
            style={{ left: position.left, top: position.top }}
            aria-label={hotspot.label}
            onClick={() => onHotspotSelect?.(hotspot)}
          >
            <Icon name={hotspot.kind === "link" ? "arrow" : "info"} />
            <span>{hotspot.label}</span>
          </button>
        ))}
      </div>
      {showHint && scene.kind === "image" && <span className="scene-media-viewer__label"><Icon name="image" /> 2D scene</span>}
    </section>
  );
}
