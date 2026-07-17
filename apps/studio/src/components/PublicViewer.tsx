import {
  isReadyMediaAsset,
  mediaAssetForKind,
  mediaAssetForVariant,
  selectMediaPreviewMode,
  vehicleName,
  type InventoryItem,
  type MediaRevisionManifest,
} from "@avirasphere/contracts";
import { SpinViewer } from "@avirasphere/spin-viewer";
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { Icon } from "./Icon";
import { Panorama360Viewer } from "./Panorama360Viewer";
import { listPanoramas, type PanoramaRecord } from "../data/mediaApi";

export interface PublicViewerProps {
  readonly item: InventoryItem;
  readonly manifest: MediaRevisionManifest;
  readonly onBack: () => void;
}

const photoLabels = [
  "Front three-quarter",
  "Driver profile",
  "Rear three-quarter",
  "Interior cockpit",
  "Passenger profile",
  "Rear detail",
] as const;

type ActiveMedia = "panorama" | "spin" | "photos" | "poster" | "unavailable";

function initialMediaFor(mode: ReturnType<typeof selectMediaPreviewMode>): ActiveMedia {
  return mode === "gallery" ? "photos" : mode;
}

export function PublicViewer({ item, manifest, onBack }: PublicViewerProps) {
  const galleryAsset = mediaAssetForKind(manifest, "still_gallery");
  const posterAsset = mediaAssetForKind(manifest, "poster");
  const spinAsset = mediaAssetForVariant(manifest, manifest.publicVariant);
  const spinReady = isReadyMediaAsset(spinAsset);
  const galleryReady = isReadyMediaAsset(galleryAsset);
  const posterReady = isReadyMediaAsset(posterAsset);
  const previewMode = selectMediaPreviewMode(manifest);
  const initialMedia = initialMediaFor(previewMode);
  const [frame, setFrame] = useState(0);
  const [activeMedia, setActiveMedia] = useState<ActiveMedia>(initialMedia);
  const [leadOpen, setLeadOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [panoramas, setPanoramas] = useState<readonly PanoramaRecord[]>([]);
  const leadTrigger = useRef<HTMLButtonElement | null>(null);
  const galleryCount = galleryReady ? galleryAsset.assetCount : 0;
  const visiblePhotoCount = Math.min(galleryCount, photoLabels.length);

  useEffect(() => {
    setActiveMedia(initialMedia);
    setFrame(0);
  }, [initialMedia, manifest.id]);

  useEffect(() => {
    const controller = new AbortController();
    void listPanoramas(item.id, controller.signal).then((records) => {
      setPanoramas(records);
      if (records.length > 0) setActiveMedia("panorama");
    }, () => setPanoramas([]));
    return () => controller.abort();
  }, [item.id]);

  const closeLead = () => {
    setLeadOpen(false);
    requestAnimationFrame(() => leadTrigger.current?.focus());
  };

  const openLead = (event: MouseEvent<HTMLButtonElement>) => {
    leadTrigger.current = event.currentTarget;
    setSubmitted(false);
    setLeadOpen(true);
  };

  useEffect(() => {
    if (!leadOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeLead();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [leadOpen]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
  };

  const mediaPanel = activeMedia === "panorama" && panoramas[0] ? (
    <div id="panorama-panel" role="tabpanel" aria-labelledby="panorama-tab">
      <Panorama360Viewer imageUrl={panoramas[0].previewUrl} ariaLabel={`Look around ${panoramas[0].title}`} />
    </div>
  ) : activeMedia === "spin" && spinReady ? (
    <div id="spin-panel" role="tabpanel" aria-labelledby="spin-tab">
      <SpinViewer
        frame={frame}
        frameCount={spinAsset.assetCount}
        variant={manifest.publicVariant}
        onFrameChange={setFrame}
        ariaLabel={`Rotate ${vehicleName(item)} exterior`}
      />
    </div>
  ) : activeMedia === "photos" && galleryReady ? (
    <div id="photos-panel" className="photo-grid" role="tabpanel" aria-labelledby="photos-tab">
      {photoLabels.slice(0, visiblePhotoCount).map((label, index) => (
        <article key={label} className="synthetic-photo" data-angle={index}>
          <Icon name="car" />
          <span>{label}</span>
        </article>
      ))}
    </div>
  ) : activeMedia === "poster" && posterReady ? (
    <div className="public-media-fallback" data-mode="poster" role="status">
      <span><Icon name="car" /></span>
      <p className="eyebrow">Poster fallback evidence</p>
      <h2>Static fallback ready</h2>
      <p>The selected spin and gallery are unavailable, so this synthetic preview stops at the validated poster boundary.</p>
    </div>
  ) : (
    <div className="public-media-fallback" data-mode="unavailable" role="status">
      <span><Icon name="warning" /></span>
      <p className="eyebrow">Manifest-safe fallback</p>
      <h2>Vehicle media unavailable</h2>
      <p>No ready spin, gallery, or poster evidence exists. The viewer will not synthesize a successful delivery state.</p>
    </div>
  );

  const availabilityLabel = previewMode === "spin"
    ? "Primary media ready in pilot"
    : previewMode === "gallery"
      ? "Gallery fallback in pilot"
      : previewMode === "poster"
        ? "Poster fallback in pilot"
        : "Media unavailable in pilot";

  return (
    <main className="public-viewer">
      <header className="public-header">
        <div className="dykes-wordmark" aria-label="Dykes Motors synthetic pilot">
          <span>DYKES</span>
          <small>MOTORS</small>
        </div>
        <div className="public-header__meta">
          <span className="synthetic-badge"><Icon name="spark" /> Synthetic pilot</span>
          <button type="button" className="button button--quiet" onClick={onBack}>Return to studio</button>
        </div>
      </header>

      <section className="public-shell">
        <div className="public-titlebar">
          <div>
            <p className="eyebrow">Available inventory · {item.stockNumber}</p>
            <h1>{vehicleName(item)}</h1>
            <p>{item.color} · Synthetic inventory preview</p>
          </div>
          <div className="public-price">
            <span>Demo price</span>
            <strong>$84,900</strong>
            <small>No live offer or inventory data</small>
          </div>
        </div>

        {panoramas.length > 0 || spinReady || galleryReady ? (
          <div className="media-tabs" role="tablist" aria-label="Vehicle media">
            {panoramas.length > 0 && <button id="panorama-tab" type="button" role="tab" aria-controls="panorama-panel" aria-selected={activeMedia === "panorama"} onClick={() => setActiveMedia("panorama")}>Interior 360° <span>{panoramas.length}</span></button>}
            <button id="spin-tab" type="button" role="tab" aria-controls="spin-panel" aria-selected={activeMedia === "spin"} disabled={!spinReady} onClick={() => setActiveMedia("spin")}>360° exterior</button>
            <button id="photos-tab" type="button" role="tab" aria-controls="photos-panel" aria-selected={activeMedia === "photos"} disabled={!galleryReady} onClick={() => setActiveMedia("photos")}>Photos <span>{galleryCount}</span></button>
          </div>
        ) : (
          <div className="media-fallback-label" data-mode={previewMode}>
            <Icon name={previewMode === "unavailable" ? "warning" : "car"} />
            {previewMode === "poster" ? "Poster-only fallback" : "No ready media"}
          </div>
        )}

        <div className="public-grid">
          <section className="public-media" aria-label="Vehicle media preview">
            {mediaPanel}
            <div className="viewer-proofbar">
              <span><Icon name="check" /> {panoramas.length > 0 ? "Inventory-linked panorama" : "Manifest-linked fixture"}</span>
              <span><Icon name={previewMode === "unavailable" && panoramas.length === 0 ? "warning" : "check"} /> Delivery mode: {activeMedia === "panorama" ? "immersive panorama" : previewMode}</span>
              <span><Icon name="check" /> Immutable source evidence</span>
              <span><Icon name="check" /> {activeMedia === "panorama" ? "Immutable uploaded source" : "Procedural rendering only"}</span>
            </div>
          </section>

          <aside className="public-details">
            <div className="availability-card" data-mode={previewMode}>
              <span className="availability-dot" aria-hidden="true" />
              <div><strong>{availabilityLabel}</strong><small>Derived from validated fixture evidence</small></div>
            </div>

            <dl className="spec-list">
              <div><dt>Stock</dt><dd>{item.stockNumber}</dd></div>
              <div><dt>Exterior</dt><dd>{item.color}</dd></div>
              <div><dt>Media revision</dt><dd>{manifest.revision ? `Revision ${manifest.revision}` : "Draft preview"}</dd></div>
              <div><dt>Manifest state</dt><dd>{manifest.status}</dd></div>
              <div><dt>Spin quality</dt><dd>{item.qualityScore ? `${item.qualityScore}/100` : "Pending"}</dd></div>
            </dl>

            <div className="public-cta-stack">
              <button type="button" className="button button--public-primary" onClick={openLead}>Request details</button>
              <button type="button" className="button button--public-secondary" onClick={openLead}>Schedule a test drive</button>
            </div>

            <p className="public-fineprint">{panoramas.length > 0 ? "The immersive panorama is linked to this inventory identity and served from immutable VPS media storage. Inquiry actions remain a non-sending demo." : "This isolated preview uses synthetic inventory, validated manifest metadata, and procedural vehicle art. It has no media storage locator and does not contact a CRM or dealership."}</p>
          </aside>
        </div>
      </section>

      {leadOpen && (
        <div className="modal-backdrop modal-backdrop--light" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && closeLead()}>
          <section className="lead-modal" role="dialog" aria-modal="true" aria-labelledby="lead-title">
            <header>
              <div>
                <p className="eyebrow">Product-bound inquiry</p>
                <h2 id="lead-title">Ask about {item.stockNumber}</h2>
              </div>
              <button type="button" className="icon-button" aria-label="Close inquiry" onClick={closeLead}><Icon name="close" /></button>
            </header>
            {submitted ? (
              <div className="lead-success" role="status">
                <span><Icon name="check" /></span>
                <h3>Demo interaction complete</h3>
                <p>No information was sent or stored. Production will deliver stock and revision context through the approved Dykes CRM adapter.</p>
                <button type="button" className="button button--public-primary" onClick={closeLead}>Close demo</button>
              </div>
            ) : (
              <form onSubmit={onSubmit}>
                <p className="lead-context"><strong>{vehicleName(item)}</strong><span>{item.stockNumber} · media revision {item.currentRevision ?? "draft"}</span></p>
                <label>Name<input name="name" autoComplete="name" autoFocus required /></label>
                <label>Email<input type="email" name="email" autoComplete="email" required /></label>
                <label>How can Dykes help?<textarea name="message" rows={3} defaultValue="I would like more information about this vehicle." /></label>
                <label className="consent-row"><input type="checkbox" required /> <span>I understand this is a local demo and sends no information.</span></label>
                <button type="submit" className="button button--public-primary">Complete demo inquiry</button>
              </form>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
