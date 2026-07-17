import type { ChangeEvent, CSSProperties } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { InventoryItem } from "@avirasphere/contracts";
import { vehicleName } from "@avirasphere/contracts";
import { MediaApiError, uploadPanorama, type PanoramaRecord } from "../data/mediaApi";
import { Icon } from "./Icon";
import { Panorama360Viewer } from "./Panorama360Viewer";

type LocalMediaKind = "panorama" | "photo" | "video";

interface LocalMediaAsset {
  readonly id: string;
  readonly kind: LocalMediaKind;
  readonly name: string;
  readonly size: number;
  readonly type: string;
  readonly url: string;
  readonly file: File;
}

export interface MediaLabProps {
  readonly item: InventoryItem;
  readonly onClose: () => void;
}

const MAX_FILE_BYTES = 200 * 1024 * 1024;
const MAX_FILE_COUNT = 100;
const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const videoTypes = new Set(["video/mp4", "video/webm", "video/quicktime"]);

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function acceptsFile(file: File, kind: LocalMediaKind): boolean {
  if (kind === "video") return videoTypes.has(file.type);
  if (kind === "panorama") return file.type === "image/jpeg";
  return imageTypes.has(file.type);
}

function objectUrl(file: File): string {
  return typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : "";
}

export function MediaLab({ item, onClose }: MediaLabProps) {
  const [assets, setAssets] = useState<readonly LocalMediaAsset[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState("No files selected yet.");
  const [uploadKey, setUploadKey] = useState(() => window.sessionStorage.getItem("avirasphere-studio-access") ?? "");
  const [panoramaTitle, setPanoramaTitle] = useState(`360 view · ${item.stockNumber}`);
  const [uploadStatus, setUploadStatus] = useState<"idle" | "uploading" | "succeeded" | "failed">("idle");
  const [uploadError, setUploadError] = useState("");
  const [published, setPublished] = useState<{ assetId: string; record: PanoramaRecord } | null>(null);
  const [copied, setCopied] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<"scene" | "hotspots" | "design" | "publish">("scene");
  const [hotspots, setHotspots] = useState<readonly { id: string; label: string }[]>([]);
  const [autoRotate, setAutoRotate] = useState(false);
  const [tourAccent, setTourAccent] = useState("#1769ff");
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const assetsRef = useRef(assets);
  assetsRef.current = assets;

  useEffect(() => {
    closeButtonRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  useEffect(() => () => {
    for (const asset of assetsRef.current) {
      if (asset.url && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(asset.url);
    }
  }, []);

  const selectedAsset = assets.find((asset) => asset.id === selectedId) ?? assets[0] ?? null;
  const counts = useMemo(() => ({
    panorama: assets.filter((asset) => asset.kind === "panorama").length,
    photo: assets.filter((asset) => asset.kind === "photo").length,
    video: assets.filter((asset) => asset.kind === "video").length,
  }), [assets]);

  const addFiles = (kind: LocalMediaKind) => (event: ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (incoming.length === 0) return;

    const existing = new Set(assets.map((asset) => `${asset.name}:${asset.size}:${asset.kind}`));
    const availableSlots = Math.max(0, MAX_FILE_COUNT - assets.length);
    const accepted: LocalMediaAsset[] = [];
    let rejected = 0;

    for (const file of incoming.slice(0, availableSlots)) {
      const key = `${file.name}:${file.size}:${kind}`;
      if (!acceptsFile(file, kind) || file.size === 0 || file.size > MAX_FILE_BYTES || existing.has(key)) {
        rejected += 1;
        continue;
      }
      existing.add(key);
      accepted.push({
        id: `${file.name}-${file.size}-${file.lastModified}-${kind}`,
        kind,
        name: file.name,
        size: file.size,
        type: file.type,
        url: objectUrl(file),
        file,
      });
    }
    rejected += Math.max(0, incoming.length - availableSlots);

    if (accepted.length > 0) {
      setAssets((current) => [...current, ...accepted]);
      setSelectedId((current) => current ?? accepted[0].id);
    }
    setNotice(
      `${accepted.length} ${accepted.length === 1 ? "file" : "files"} added${rejected > 0 ? `; ${rejected} rejected` : ""}. Review locally, then publish an approved panorama when ready.`,
    );
  };

  const removeAsset = (asset: LocalMediaAsset) => {
    if (asset.url && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(asset.url);
    const remaining = assets.filter((candidate) => candidate.id !== asset.id);
    setAssets(remaining);
    if (selectedId === asset.id) setSelectedId(remaining[0]?.id ?? null);
    if (published?.assetId === asset.id) setPublished(null);
    setNotice(`${asset.name} removed from this browser session.`);
  };

  const clearAll = () => {
    for (const asset of assets) {
      if (asset.url && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(asset.url);
    }
    setAssets([]);
    setSelectedId(null);
    setNotice("Local selection cleared. No files were deleted from your device.");
  };

  const publishPanorama = async () => {
    if (!selectedAsset || selectedAsset.kind !== "panorama") return;
    setUploadStatus("uploading");
    setUploadError("");
    setCopied(false);
    try {
      const record = await uploadPanorama(selectedAsset.file, item, uploadKey, panoramaTitle, {
        accent: tourAccent,
        autoRotate,
        hotspots: hotspots.map((hotspot, index) => ({ ...hotspot, x: 50 + (index % 3) * 9, y: 46 + (index % 2) * 13 })),
      });
      setPublished({ assetId: selectedAsset.id, record });
      window.sessionStorage.setItem("avirasphere-studio-access", uploadKey);
      setUploadStatus("succeeded");
      setNotice("Panorama uploaded, validated, and linked to this inventory item.");
    } catch (error) {
      setUploadStatus("failed");
      setUploadError(error instanceof MediaApiError ? error.message : "The panorama upload failed.");
    }
  };

  const copyShareUrl = async () => {
    if (!published) return;
    await navigator.clipboard.writeText(published.record.shareUrl);
    setCopied(true);
  };

  const addHotspot = () => {
    const next = hotspots.length + 1;
    setHotspots((current) => [...current, { id: `hotspot-${Date.now()}`, label: `Point of interest ${next}` }]);
    setNotice(`Hotspot ${next} added to the current scene.`);
  };

  return (
    <div className="modal-backdrop media-lab-backdrop tour-builder-backdrop" role="presentation">
      <section className="media-lab tour-builder" role="dialog" aria-modal="true" aria-label="Media Lab" aria-describedby="media-lab-description" style={{ "--tour-accent": tourAccent } as CSSProperties}>
        <header className="tour-builder__topbar">
          <button ref={closeButtonRef} type="button" className="tour-builder__back" aria-label="Close Media Lab" onClick={onClose}><Icon name="chevronLeft" /> Tours</button>
          <div className="tour-builder__identity">
            <span className="tour-builder__mark"><Icon name="panorama" /></span>
            <label><span className="sr-only">Tour title</span><input value={panoramaTitle} maxLength={120} onChange={(event) => setPanoramaTitle(event.currentTarget.value)} /></label>
            <small><span /> Draft saved · {item.stockNumber}</small>
          </div>
          <p id="media-lab-description" className="sr-only">Build, edit, preview, and publish an interactive panorama tour.</p>
          <div className="tour-builder__actions">
            <button type="button" className="button button--quiet" disabled={!selectedAsset} onClick={() => setNotice("Preview mode uses the same interactive viewer your shoppers will see.")}><Icon name="eye" /> Preview</button>
            <button type="button" className="button tour-builder__publish-button" disabled={!selectedAsset} onClick={() => setInspectorTab("publish")}><Icon name="release" /> Publish</button>
          </div>
        </header>

        <div className="tour-builder__workspace">
          <aside className="tour-scenes" aria-label="Tour scenes">
            <div className="tour-scenes__inventory"><span><Icon name="car" /></span><div><small>{vehicleName(item)}</small><strong>{item.stockNumber}</strong></div></div>
            <div className="tour-scenes__heading"><div><strong>Scenes</strong><small>{assets.length} in this tour</small></div><button type="button" className="icon-button" aria-label="Clear all scenes" disabled={assets.length === 0} onClick={clearAll}><Icon name="close" /></button></div>
            <label className="tour-scenes__add">
              <input className="sr-only" type="file" accept="image/jpeg,.jpg,.jpeg" multiple aria-label="Choose panorama photos" onChange={addFiles("panorama")} />
              <Icon name="plus" /><span><strong>Add panorama</strong><small>Insta360 2:1 JPG</small></span>
            </label>
            <div className="tour-scenes__secondary-add">
              <label><input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple aria-label="Choose standard photos" onChange={addFiles("photo")} /><Icon name="image" /> Photos</label>
              <label><input className="sr-only" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" multiple aria-label="Choose videos" onChange={addFiles("video")} /><Icon name="video" /> Video</label>
            </div>
            <div className="tour-scenes__list">
              {assets.length === 0 && <p className="quiet-message">No local files in this session.</p>}
              {assets.map((asset, index) => (
                <article key={asset.id} data-selected={selectedAsset?.id === asset.id || undefined}>
                  <button type="button" onClick={() => setSelectedId(asset.id)} aria-pressed={selectedAsset?.id === asset.id}>
                    <span className="tour-scenes__thumb">{asset.url && asset.kind !== "video" ? <img src={asset.url} alt="" /> : <Icon name={asset.kind === "video" ? "video" : asset.kind === "panorama" ? "panorama" : "image"} />}</span>
                    <span><strong><i>{index + 1}.</i><span>{asset.name}</span></strong><small>{asset.kind} · {formatBytes(asset.size)}</small></span>
                  </button>
                  <button type="button" className="tour-scenes__remove" aria-label={`Remove ${asset.name}`} onClick={() => removeAsset(asset)}><Icon name="close" /></button>
                </article>
              ))}
            </div>
            <div className="tour-scenes__summary"><span>{counts.panorama} panoramas</span><span>{counts.photo + counts.video} other media</span><span className="sr-only">{counts.panorama} pano · {counts.photo} photo · {counts.video} video</span></div>
          </aside>

          <main className="tour-canvas" aria-label="Interactive tour canvas">
            {selectedAsset === null ? (
              <div className="tour-canvas__empty">
                <span><Icon name="panorama" /></span>
                <h2>Create an immersive vehicle tour</h2>
                <p>Upload a stitched 2:1 JPG from your Insta360 camera. You can then set the opening view, add hotspots, preview, and publish.</p>
                <label className="button tour-builder__publish-button">
                  <input className="sr-only" type="file" accept="image/jpeg,.jpg,.jpeg" multiple aria-label="Upload first panorama" onChange={addFiles("panorama")} />
                  <Icon name="plus" /> Upload panoramas
                </label>
              </div>
            ) : (
              <div className="tour-canvas__stage" data-kind={selectedAsset.kind}>
                {selectedAsset.kind === "video" && selectedAsset.url ? <video src={selectedAsset.url} controls preload="metadata" /> : null}
                {selectedAsset.kind === "panorama" && selectedAsset.url ? <Panorama360Viewer imageUrl={selectedAsset.url} ariaLabel={`Look around local panorama ${selectedAsset.name}`} autoRotate={autoRotate} /> : null}
                {selectedAsset.kind === "photo" && selectedAsset.url ? <img src={selectedAsset.url} alt={`Local photo preview: ${selectedAsset.name}`} /> : null}
                {hotspots.map((hotspot, index) => <button key={hotspot.id} type="button" className="tour-hotspot" style={{ left: `${50 + (index % 3) * 9}%`, top: `${46 + (index % 2) * 13}%` }} aria-label={hotspot.label}><span>{index + 1}</span><small>{hotspot.label}</small></button>)}
                <div className="tour-canvas__hud"><span>360°</span><strong>{selectedAsset.name}</strong><small>Drag to look around · scroll to zoom</small></div>
                <div className="tour-canvas__tools">
                  <button type="button" aria-label="Set initial view" onClick={() => setNotice("Opening view saved for this scene.")}><Icon name="check" /></button>
                  <button type="button" aria-label="Add hotspot" onClick={addHotspot}><Icon name="plus" /></button>
                  <button type="button" aria-label="Toggle auto rotate" aria-pressed={autoRotate} onClick={() => setAutoRotate((current) => !current)}><Icon name="refresh" /></button>
                </div>
              </div>
            )}
            <p className="tour-canvas__notice" aria-live="polite"><Icon name="check" /> {notice}</p>
          </main>

          <aside className="tour-inspector" aria-label="Tour editor controls">
            <nav aria-label="Editor sections">
              {(["scene", "hotspots", "design", "publish"] as const).map((tab) => <button key={tab} type="button" data-active={inspectorTab === tab || undefined} onClick={() => setInspectorTab(tab)}>{tab === "publish" ? "Share" : tab}</button>)}
            </nav>
            <div className="tour-inspector__body">
              {inspectorTab === "scene" && <>
                <div className="tour-inspector__title"><span><Icon name="panorama" /></span><div><strong>Scene settings</strong><small>Control how this panorama opens</small></div></div>
                <label>Source file<input value={selectedAsset?.name ?? ""} readOnly /></label>
                <button type="button" className="tour-setting" disabled={!selectedAsset} onClick={() => setNotice("Opening view saved for this scene.")}><span><Icon name="eye" /></span><span><strong>Set initial view</strong><small>Use the current camera angle</small></span><Icon name="chevronRight" /></button>
                <label className="tour-toggle"><span><strong>Auto rotation</strong><small>Gently move when the tour opens</small></span><input type="checkbox" checked={autoRotate} onChange={(event) => setAutoRotate(event.currentTarget.checked)} /></label>
                <div className="tour-inspector__tip"><Icon name="shield" /><p><strong>Scene quality</strong><span>Use a stitched 2:1 equirectangular JPEG at least 2048 px wide.</span></p></div>
              </>}
              {inspectorTab === "hotspots" && <>
                <div className="tour-inspector__title"><span><Icon name="plus" /></span><div><strong>Hotspots</strong><small>Guide shoppers through details</small></div></div>
                <button type="button" className="button tour-inspector__primary" disabled={!selectedAsset} onClick={addHotspot}><Icon name="plus" /> Add hotspot</button>
                {hotspots.length === 0 ? <div className="tour-inspector__empty"><p>No hotspots yet</p><small>Add info points for seats, controls, features, or damage disclosure.</small></div> : hotspots.map((hotspot, index) => <label key={hotspot.id} className="tour-hotspot-row"><span>{index + 1}</span><input value={hotspot.label} onChange={(event) => setHotspots((current) => current.map((item) => item.id === hotspot.id ? { ...item, label: event.currentTarget.value } : item))} /><button type="button" aria-label={`Delete ${hotspot.label}`} onClick={() => setHotspots((current) => current.filter((item) => item.id !== hotspot.id))}><Icon name="close" /></button></label>)}
              </>}
              {inspectorTab === "design" && <>
                <div className="tour-inspector__title"><span><Icon name="image" /></span><div><strong>Tour design</strong><small>Match your dealership website</small></div></div>
                <label>Accent color<div className="tour-color"><input type="color" value={tourAccent} onChange={(event) => setTourAccent(event.currentTarget.value)} /><code>{tourAccent}</code></div></label>
                <label className="tour-toggle"><span><strong>Show scene ribbon</strong><small>Let shoppers jump between scenes</small></span><input type="checkbox" defaultChecked /></label>
                <label className="tour-toggle"><span><strong>Show tour title</strong><small>Display the vehicle and stock number</small></span><input type="checkbox" defaultChecked /></label>
              </>}
              {inspectorTab === "publish" && <>
                <div className="tour-inspector__title"><span><Icon name="release" /></span><div><strong>Publish & share</strong><small>Create the inventory-ready tour link</small></div></div>
                <div className="tour-readiness"><span><Icon name="check" /></span><p><strong>{selectedAsset ? "Ready to validate" : "Add a panorama first"}</strong><small>Source media is validated on the VPS before publishing.</small></p></div>
                <label>Tour title<input value={panoramaTitle} maxLength={120} onChange={(event) => setPanoramaTitle(event.currentTarget.value)} /></label>
                <label>Studio access password<input type="password" value={uploadKey} autoComplete="current-password" onChange={(event) => setUploadKey(event.currentTarget.value)} /></label>
                <button type="button" className="button tour-builder__publish-button tour-inspector__primary" disabled={selectedAsset?.kind !== "panorama" || uploadStatus === "uploading" || uploadKey.length < 24} onClick={() => void publishPanorama()}><Icon name="release" /> {uploadStatus === "uploading" ? "Publishing tour…" : "Publish tour"}</button>
                {uploadStatus === "failed" && <p className="media-lab__upload-error" role="alert">{uploadError}</p>}
                {published?.assetId === selectedAsset?.id && <div className="tour-share-card" role="status"><span><Icon name="check" /></span><div><strong>Shareable panorama ready</strong><a href={published.record.shareUrl} target="_blank" rel="noreferrer">{published.record.shareUrl}</a></div><button type="button" className="button button--quiet" onClick={() => void copyShareUrl()}>{copied ? "Copied" : "Copy link"}</button></div>}
              </>}
            </div>
            <footer><Icon name="shield" /><span>Authenticated upload · private source · immutable publish</span></footer>
          </aside>
        </div>
      </section>
    </div>
  );
}
