import { useMemo, useRef, useState } from "react";
import { studioBrand } from "../config/branding";
import type { TourRecord } from "../data/mediaApi";
import { Icon } from "./Icon";

export interface TourShareDialogProps {
  readonly tour: TourRecord;
  readonly initialUnbranded?: boolean;
  readonly onClose: () => void;
}

export function TourShareDialog({ tour, initialUnbranded = false, onClose }: TourShareDialogProps) {
  const [unbranded, setUnbranded] = useState(initialUnbranded);
  const [copied, setCopied] = useState<"link" | "embed" | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const shareUrl = useMemo(() => unbranded ? `${tour.shareUrl}?clean=1` : tour.shareUrl, [tour.shareUrl, unbranded]);
  const embedUrl = useMemo(() => unbranded ? `${tour.embedUrl}&clean=1` : tour.embedUrl, [tour.embedUrl, unbranded]);
  const embedCode = `<iframe src="${embedUrl}" title="${tour.title}" loading="lazy" allow="fullscreen" allowfullscreen style="width:100%;aspect-ratio:16/9;border:0"></iframe>`;

  const copy = async (kind: "link" | "embed", value: string) => {
    await navigator.clipboard.writeText(value);
    setCopied(kind);
  };

  return (
    <div className="dialog-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-dialog-title">
        <header>
          <div>
            <span><Icon name="share" /></span>
            <div><small>Publish & distribute</small><h2 id="share-dialog-title">Share</h2></div>
          </div>
          <button ref={closeRef} type="button" className="round-button" aria-label="Close share dialog" onClick={onClose}><Icon name="close" /></button>
        </header>

        <div className="share-dialog__body">
          <label className="share-toggle">
            <span><strong>Unbranded link</strong><small>Hide the {studioBrand.brandName} viewer header for website and listing embeds.</small></span>
            <input type="checkbox" checked={unbranded} onChange={(event) => setUnbranded(event.currentTarget.checked)} />
          </label>

          <div className="share-field">
            <label htmlFor="direct-tour-link">Direct link</label>
            <div><input id="direct-tour-link" value={shareUrl} readOnly /><button type="button" onClick={() => void copy("link", shareUrl)}><Icon name="copy" /> {copied === "link" ? "Copied" : "Copy"}</button></div>
          </div>

          <div className="share-field">
            <label htmlFor="tour-embed-code">Embed code</label>
            <div><textarea id="tour-embed-code" value={embedCode} readOnly rows={3} /><button type="button" onClick={() => void copy("embed", embedCode)}><Icon name="copy" /> {copied === "embed" ? "Copied" : "Copy"}</button></div>
          </div>

          <div className="share-social">
            <span>Share on</span>
            <div>
              <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`} target="_blank" rel="noreferrer">Facebook</a>
              <a href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`} target="_blank" rel="noreferrer">LinkedIn</a>
              <a href={`mailto:?subject=${encodeURIComponent(tour.title)}&body=${encodeURIComponent(shareUrl)}`}>Email</a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
