import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { getPublicTour, getTour, type TourHotspot, type TourRecord } from "../data/mediaApi";
import { Icon } from "./Icon";
import { SceneMediaViewer } from "./SceneMediaViewer";
import { TourShareDialog } from "./TourShareDialog";

export interface TourViewerProps {
  readonly tourId: string;
  readonly preview?: boolean;
  readonly onBack: () => void;
}

export function TourViewer({ tourId, preview = false, onBack }: TourViewerProps) {
  const [tour, setTour] = useState<TourRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const [sceneId, setSceneId] = useState("");
  const [infoHotspot, setInfoHotspot] = useState<TourHotspot | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const embed = params.get("embed") === "1";
  const clean = params.get("clean") === "1";

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    const request = preview ? getTour(tourId, controller.signal) : getPublicTour(tourId, controller.signal);
    void request.then((record) => {
      setTour(record);
      setSceneId(record.initialSceneId ?? [...record.scenes].sort((left, right) => left.order - right.order)[0]?.id ?? "");
    }, () => setFailed(true));
    return () => controller.abort();
  }, [preview, tourId]);

  const scenes = useMemo(() => [...(tour?.scenes ?? [])].sort((left, right) => left.order - right.order), [tour?.scenes]);
  const scene = scenes.find((candidate) => candidate.id === sceneId) ?? scenes[0] ?? null;

  const selectHotspot = (hotspot: TourHotspot) => {
    if (hotspot.kind === "link" && hotspot.targetSceneId && scenes.some((candidate) => candidate.id === hotspot.targetSceneId)) {
      setSceneId(hotspot.targetSceneId);
      setInfoHotspot(null);
    } else {
      setInfoHotspot(hotspot);
    }
  };

  if (!tour || !scene) {
    return <main className="viewer-boundary" aria-live="polite"><span><Icon name={failed ? "warning" : "panorama"} /></span><h1>{failed ? preview ? "Tour preview unavailable" : "Tour has not been published" : "Loading 360° tour"}</h1><p>{failed && !preview ? "Return to Studio and publish a revision before sharing this link." : ""}</p>{!embed && <button type="button" className="secondary-action" onClick={onBack}>Back to My Tours</button>}</main>;
  }

  return (
    <main className="tour-viewer" data-embed={embed || undefined} data-clean={clean || undefined} style={{ "--tour-accent": tour.accent } as CSSProperties}>
      <SceneMediaViewer key={scene.id} scene={scene} autoRotate={tour.autoRotate} onHotspotSelect={selectHotspot} showHint={!embed} />

      {!embed && !clean && <div className="viewer-brand"><span className="studio-brand__symbol"><span /></span><span><strong>AVIRASPHERE</strong><small>360 Studio</small></span></div>}
      {preview && <span className="preview-badge">Draft preview</span>}
      {!embed && <div className="viewer-actions"><button type="button" aria-label="Back to tours" onClick={onBack}><Icon name="chevronLeft" /></button>{tour.status === "published" && <button type="button" aria-label="Share tour" onClick={() => setShareOpen(true)}><Icon name="share" /></button>}<button type="button" aria-label="Open fullscreen" onClick={() => void document.documentElement.requestFullscreen?.()}><Icon name="external" /></button></div>}

      <div className="viewer-title"><small>{tour.stockNumber || `Scene ${scenes.findIndex((candidate) => candidate.id === scene.id) + 1} of ${scenes.length}`}</small><h1>{tour.title}</h1><p>{scene.title}</p></div>

      {tour.sceneRibbon && scenes.length > 1 && <nav className="viewer-scenes" aria-label="Tour scenes">{scenes.map((candidate, index) => <button type="button" key={candidate.id} aria-pressed={candidate.id === scene.id} onClick={() => { setSceneId(candidate.id); setInfoHotspot(null); }}><span><img src={candidate.previewUrl} alt="" /><i>{index + 1}</i></span><strong>{candidate.title}</strong></button>)}</nav>}

      {infoHotspot && <aside className="viewer-info" data-style={infoHotspot.style ?? "white"} role="dialog" aria-label={infoHotspot.label}><button type="button" aria-label="Close information" onClick={() => setInfoHotspot(null)}><Icon name="close" /></button><span><Icon name="info" /></span><h2>{infoHotspot.label}</h2>{infoHotspot.description && <p>{infoHotspot.description}</p>}{infoHotspot.actionUrl && <a href={infoHotspot.actionUrl} target={infoHotspot.openInNewWindow === false ? "_self" : "_blank"} rel="noreferrer">Open link <Icon name="external" /></a>}</aside>}
      {shareOpen && <TourShareDialog tour={tour} onClose={() => setShareOpen(false)} />}
    </main>
  );
}
