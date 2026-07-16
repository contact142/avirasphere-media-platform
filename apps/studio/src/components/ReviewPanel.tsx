import {
  canPublish,
  isReadyMediaAsset,
  mediaAssetForVariant,
  selectMediaPreviewMode,
  stateLabels,
  vehicleName,
  type InventoryItem,
  type MediaAssetKind,
  type MediaRevisionManifest,
  type SpinVariant,
} from "@avirasphere/contracts";
import { SpinViewer } from "@avirasphere/spin-viewer";
import { useEffect, useState } from "react";
import { Icon } from "./Icon";

export interface ReviewPanelProps {
  readonly item: InventoryItem;
  readonly manifest: MediaRevisionManifest;
  readonly frame: number;
  readonly variant: SpinVariant;
  readonly onFrameChange: (frame: number) => void;
  readonly onVariantChange: (variant: SpinVariant) => void;
  readonly onPreview: () => void;
}

const mediaAssetLabels: Readonly<Record<MediaAssetKind, string>> = {
  original_frame_set: "Original frames",
  processed_frame_set: "Processed frames",
  poster: "Poster fallback",
  still_gallery: "Still gallery",
};

function FindingIcon({ severity }: { readonly severity: "pass" | "notice" | "blocker" }) {
  return (
    <span className="finding-icon" data-severity={severity}>
      <Icon name={severity === "pass" ? "check" : "warning"} />
    </span>
  );
}

export function ReviewPanel({
  item,
  manifest,
  frame,
  variant,
  onFrameChange,
  onVariantChange,
  onPreview,
}: ReviewPanelProps) {
  const [showReadiness, setShowReadiness] = useState(false);
  const publishable = canPublish(item);
  const selectedAsset = mediaAssetForVariant(manifest, variant);
  const selectedVariantReady = isReadyMediaAsset(selectedAsset);
  const previewMode = selectMediaPreviewMode(manifest);
  const hasCapturedEvidence =
    item.frameCount > 0 || (selectedAsset !== null && selectedAsset.status !== "missing");

  useEffect(() => {
    setShowReadiness(false);
  }, [item.id]);

  useEffect(() => {
    if (!showReadiness) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowReadiness(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showReadiness]);

  return (
    <aside className="review-panel" aria-labelledby="review-title">
      <header className="review-panel__header">
        <div>
          <p className="eyebrow">Selected inventory</p>
          <h2 id="review-title">{vehicleName(item)}</h2>
          <p>{item.stockNumber} · Synthetic fixture</p>
        </div>
        <span className="state-badge" data-state={item.state}>
          <span className="state-badge__dot" aria-hidden="true" />
          {stateLabels[item.state]}
        </span>
      </header>

      <div className="version-bar" aria-label="Spin derivative version">
        <div>
          <span className="version-bar__label">Review version</span>
          <span className="version-bar__help">Source is always preserved</span>
        </div>
        <div className="segmented-control">
          <button type="button" aria-pressed={variant === "original"} onClick={() => onVariantChange("original")}>Original</button>
          <button type="button" aria-pressed={variant === "processed"} onClick={() => onVariantChange("processed")}>Processed</button>
        </div>
      </div>

      {selectedVariantReady ? (
        <SpinViewer
          frame={frame}
          frameCount={selectedAsset.assetCount}
          variant={variant}
          onFrameChange={onFrameChange}
          ariaLabel={`Rotate synthetic ${vehicleName(item)}`}
        />
      ) : !hasCapturedEvidence ? (
        <div className="capture-empty">
          <span><Icon name="camera" /></span>
          <h3>No spin captured yet</h3>
          <p>Assign a capture task to begin the resumable source-media workflow.</p>
          <button type="button" className="button button--secondary" disabled title="Synthetic pilot does not create assignments">
            Assign in connected workspace
          </button>
        </div>
      ) : (
        <div className="derivative-empty" data-status={selectedAsset?.status ?? "missing"}>
          <span><Icon name={selectedAsset?.status === "failed" ? "warning" : "pulse"} /></span>
          <h3>{variant === "processed" ? "Processed derivative" : "Original frame set"} is not ready</h3>
          <p>
            Manifest evidence reports {selectedAsset?.status ?? "missing"}. The review surface will not render that variant until ready evidence exists.
          </p>
          <small>Immutable source evidence remains unchanged.</small>
        </div>
      )}

      <div className="metric-strip" aria-label="Spin quality summary">
        <div>
          <span>Quality</span>
          <strong>{item.qualityScore ?? "—"}{item.qualityScore !== null ? <small>/100</small> : null}</strong>
        </div>
        <div>
          <span>Frames</span>
          <strong>{item.frameCount || "—"}</strong>
        </div>
        <div>
          <span>Revision</span>
          <strong>{item.currentRevision ? `r${item.currentRevision}` : "Draft"}</strong>
        </div>
      </div>

      <section className="manifest-card" aria-labelledby="manifest-heading">
        <div className="manifest-card__heading">
          <div>
            <p className="eyebrow">Media manifest</p>
            <h3 id="manifest-heading">Revision evidence</h3>
          </div>
          <span className="manifest-status" data-status={manifest.status}>
            <span aria-hidden="true" /> {manifest.status}
          </span>
        </div>
        <dl className="manifest-assets">
          {manifest.assets.map((asset) => (
            <div key={asset.id} data-status={asset.status}>
              <dt>{mediaAssetLabels[asset.kind]}</dt>
              <dd>
                <strong>{asset.status}</strong>
                <span>{asset.assetCount > 0 ? `${asset.assetCount} assets` : "No asset evidence"}</span>
              </dd>
            </div>
          ))}
        </dl>
        <p className="manifest-card__boundary">
          Source locked · metadata evidence only · procedural renderer · no storage locator
        </p>
      </section>

      <section className="quality-card" aria-labelledby="quality-heading">
        <div className="section-heading-row">
          <div>
            <p className="eyebrow">Automated QA</p>
            <h3 id="quality-heading">Quality findings</h3>
          </div>
          {item.findings.length > 0 && <span>{item.findings.length} checks</span>}
        </div>
        {item.findings.length > 0 ? (
          <ul className="finding-list">
            {item.findings.map((finding) => (
              <li key={finding.code}>
                <FindingIcon severity={finding.severity} />
                <span><strong>{finding.label}</strong><small>{finding.detail}</small></span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="quiet-message">Quality checks appear when processing reaches review.</p>
        )}
      </section>

      <div className="review-actions">
        <button
          type="button"
          className="button button--secondary"
          onClick={onPreview}
          disabled={previewMode === "unavailable"}
          title={previewMode === "unavailable" ? "No ready spin, gallery, or poster evidence exists" : undefined}
        >
          <Icon name="external" />
          Shopper preview
        </button>
        <button type="button" className="button button--primary" onClick={() => setShowReadiness(true)} disabled={item.publishChecks.length === 0}>
          <Icon name="release" />
          Review readiness
        </button>
      </div>

      {showReadiness && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setShowReadiness(false)}>
          <section className="readiness-modal" role="dialog" aria-modal="true" aria-labelledby="readiness-title">
            <header>
              <div>
                <p className="eyebrow">Immutable revision</p>
                <h2 id="readiness-title">Publish readiness</h2>
              </div>
              <button type="button" className="icon-button" aria-label="Close publish readiness" onClick={() => setShowReadiness(false)}>
                <Icon name="close" />
              </button>
            </header>
            <p className="readiness-intro">Every required asset and delivery boundary must pass before a new live revision can exist.</p>
            <ul className="readiness-list">
              {item.publishChecks.map((check) => (
                <li key={check.id} data-passed={check.passed}>
                  <FindingIcon severity={check.passed ? "pass" : "blocker"} />
                  <span><strong>{check.label}</strong><small>{check.detail}</small></span>
                </li>
              ))}
            </ul>
            <div className="readiness-summary" data-ready={publishable}>
              <Icon name={publishable ? "check" : "warning"} />
              <div>
                <strong>{publishable ? "Ready for operator approval" : "Publishing is blocked"}</strong>
                <span>{publishable ? "All machine gates passed. A Dykes approver is still required." : "Resolve every failed gate before requesting approval."}</span>
              </div>
            </div>
            <footer>
              <button type="button" className="button button--secondary" onClick={() => setShowReadiness(false)}>Return to review</button>
              <button type="button" className="button button--primary" disabled title="Synthetic pilot has no production write path">
                Publish unavailable in synthetic mode
              </button>
            </footer>
          </section>
        </div>
      )}
    </aside>
  );
}
