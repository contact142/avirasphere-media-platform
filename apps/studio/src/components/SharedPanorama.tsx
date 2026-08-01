import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import { studioBrand } from "../config/branding";
import { getPanorama, type PanoramaRecord } from "../data/mediaApi";
import { Icon } from "./Icon";
import { Panorama360Viewer } from "./Panorama360Viewer";

export interface SharedPanoramaProps {
  readonly panoramaId: string;
  readonly onBack: () => void;
}

export function SharedPanorama({ panoramaId, onBack }: SharedPanoramaProps) {
  const [record, setRecord] = useState<PanoramaRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const embed = new URLSearchParams(window.location.search).get("embed") === "1";

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void getPanorama(panoramaId, controller.signal).then(setRecord, () => setFailed(true));
    return () => controller.abort();
  }, [panoramaId]);

  const copyEmbed = async () => {
    if (!record) return;
    const snippet = `<iframe src="${record.embedUrl}" title="${record.title}" loading="lazy" allowfullscreen style="width:100%;aspect-ratio:16/9;border:0"></iframe>`;
    await navigator.clipboard.writeText(snippet);
    setCopied(true);
  };

  if (!record) {
    return <main className="shared-pano-boundary" aria-live="polite"><Icon name={failed ? "warning" : "panorama"} /><h1>{failed ? "Panorama unavailable" : "Loading panorama"}</h1>{!embed && <button type="button" className="button button--quiet" onClick={onBack}>Return to studio</button>}</main>;
  }
  const tour = record.tour ?? { accent: "#1769ff", autoRotate: true, hotspots: [] };

  return (
    <main className="shared-pano" data-embed={embed || undefined} style={{ "--tour-accent": tour.accent } as CSSProperties}>
      {!embed && (
        <header className="shared-pano__header">
          <div>{studioBrand.logoUrl ? <img className="brand-mark__logo" src={studioBrand.logoUrl} alt="" /> : <span className="brand-mark"><span /></span>}<div><strong>{studioBrand.wordmark}</strong><small>{studioBrand.productName}</small></div></div>
          <button type="button" className="button button--quiet" onClick={onBack}>{studioBrand.productName}</button>
        </header>
      )}
      <section className="shared-pano__viewer">
        <Panorama360Viewer imageUrl={record.previewUrl} ariaLabel={`Look around ${record.title}`} autoRotate={tour.autoRotate} />
        {tour.hotspots.map((hotspot, index) => <button key={hotspot.id} type="button" className="tour-hotspot shared-pano__hotspot" style={{ left: `${hotspot.x}%`, top: `${hotspot.y}%` }} aria-label={hotspot.label}><span>{index + 1}</span><small>{hotspot.label}</small></button>)}
        <div className="shared-pano__overlay">
          <p className="eyebrow">Inventory panorama · {record.stockNumber}</p>
          <h1>{record.title}</h1>
          <p>{record.width} × {record.height} source · Published {new Date(record.createdAt).toLocaleDateString()}</p>
        </div>
      </section>
      {!embed && (
        <footer className="shared-pano__footer">
          <div><Icon name="check" /><span><strong>Share-ready 360° preview</strong><small>Original preserved; web derivative displayed</small></span></div>
          <button type="button" className="button button--primary" onClick={() => void copyEmbed()}>{copied ? "Embed code copied" : "Copy website embed"}</button>
        </footer>
      )}
    </main>
  );
}
