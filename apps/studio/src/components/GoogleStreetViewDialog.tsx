import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  beginGoogleConnection,
  disconnectGoogle,
  getGoogleConnectionStatus,
  MediaApiError,
  publishTourToGoogle,
  searchGooglePlaces,
  type GoogleConnectionStatus,
  type GooglePlace,
  type TourRecord,
} from "../data/mediaApi";
import { Icon } from "./Icon";

export interface GoogleStreetViewDialogProps {
  readonly tour: TourRecord;
  readonly uploadKey: string;
  readonly onTourChange: (tour: TourRecord) => void;
  readonly onClose: () => void;
}

export function GoogleStreetViewDialog({ tour, uploadKey, onTourChange, onClose }: GoogleStreetViewDialogProps) {
  const [status, setStatus] = useState<GoogleConnectionStatus | null>(null);
  const [query, setQuery] = useState(`${tour.title}${tour.stockNumber ? ` ${tour.stockNumber}` : ""}`);
  const [places, setPlaces] = useState<readonly GooglePlace[]>([]);
  const [selected, setSelected] = useState<GooglePlace | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<"" | "connect" | "search" | "publish" | "disconnect">("");
  const [error, setError] = useState("");
  const eligibleScenes = useMemo(() => tour.scenes.filter((scene) => (scene.kind ?? "panorama") === "panorama" && scene.width >= 3840 && scene.height >= 1920), [tour.scenes]);
  const skippedSpins = tour.scenes.filter((scene) => scene.kind === "spin").length;
  const lowResolution = tour.scenes.filter((scene) => (scene.kind ?? "panorama") === "panorama" && (scene.width < 3840 || scene.height < 1920)).length;

  const refresh = () => {
    const controller = new AbortController();
    void getGoogleConnectionStatus(uploadKey, controller.signal).then(setStatus, (reason) => setError(reason instanceof MediaApiError ? reason.message : "Google publishing status is unavailable."));
    return () => controller.abort();
  };

  useEffect(refresh, [uploadKey]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || (event.data as { type?: unknown })?.type !== "avirasphere-google-oauth") return;
      setBusy("");
      refresh();
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [uploadKey]);

  const connect = async () => {
    setBusy("connect");
    setError("");
    try {
      const authorizationUrl = await beginGoogleConnection(uploadKey);
      const popup = window.open(authorizationUrl, "avirasphere-google-oauth", "popup,width=620,height=760");
      if (!popup) window.location.assign(authorizationUrl);
    } catch (reason) {
      setBusy("");
      setError(reason instanceof MediaApiError ? reason.message : "Google connection could not start.");
    }
  };

  const search = async (event: FormEvent) => {
    event.preventDefault();
    if (query.trim().length < 3) return;
    setBusy("search");
    setError("");
    setSelected(null);
    try {
      const matches = await searchGooglePlaces(query.trim(), uploadKey);
      setPlaces(matches);
      if (matches.length === 0) setError("No Google Business Profile or address matched that search.");
    } catch (reason) {
      setError(reason instanceof MediaApiError ? reason.message : "Google Places search failed.");
    } finally {
      setBusy("");
    }
  };

  const publish = async () => {
    if (!selected || !confirmed) return;
    setBusy("publish");
    setError("");
    try {
      const updated = await publishTourToGoogle(tour.id, selected, uploadKey);
      onTourChange(updated);
      setConfirmed(false);
    } catch (reason) {
      setError(reason instanceof MediaApiError ? reason.message : "The Street View submission failed.");
    } finally {
      setBusy("");
    }
  };

  const disconnect = async () => {
    setBusy("disconnect");
    setError("");
    try {
      await disconnectGoogle(uploadKey);
      setStatus((current) => current ? { ...current, connected: false, expiresAt: null } : current);
    } catch (reason) {
      setError(reason instanceof MediaApiError ? reason.message : "The Google account could not be disconnected.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="dialog-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="google-publish-dialog" role="dialog" aria-modal="true" aria-labelledby="google-publish-title">
        <header>
          <div><span className="google-mark">G</span><div><small>Distribution</small><h2 id="google-publish-title">Publish to Google Street View</h2></div></div>
          <button type="button" className="round-button" aria-label="Close Google publishing" disabled={busy === "publish"} onClick={onClose}><Icon name="close" /></button>
        </header>

        {!status ? <div className="google-publish-loading"><span className="spinner" /> Checking Google connection…</div> : !status.configured ? (
          <div className="google-setup">
            <span><Icon name="settings" /></span>
            <h3>Finish Google Cloud setup</h3>
            <p>The publishing workflow is installed. Add the server-side credentials below to the VPS environment, enable Street View Publish API and Places API (New), then rebuild the media service.</p>
            <ul>{status.missing.map((name) => <li key={name}><code>{name}</code></li>)}</ul>
            <label>Authorized redirect URI<input readOnly value={status.redirectUri} onFocus={(event) => event.currentTarget.select()} /></label>
          </div>
        ) : !status.connected ? (
          <div className="google-connect">
            <span className="google-connect__icon"><Icon name="panorama" /></span>
            <h3>Connect the publishing account</h3>
            <p>Sign in to the Google account that should own these Street View photos. The Studio stores the refresh token encrypted on the server.</p>
            <button type="button" className="google-primary" disabled={Boolean(busy)} onClick={() => void connect()}>{busy === "connect" ? <><span className="spinner" /> Opening Google…</> : <>Connect Google account <Icon name="external" /></>}</button>
          </div>
        ) : (
          <div className="google-publish-body">
            <div className="google-account-row"><span><Icon name="check" /> Google account connected</span><button type="button" disabled={Boolean(busy)} onClick={() => void disconnect()}>{busy === "disconnect" ? "Disconnecting…" : "Disconnect"}</button></div>

            <section className="google-readiness">
              <div><strong>{eligibleScenes.length}</strong><span>eligible 360 photos</span></div>
              <p><Icon name="check" /> Meets Google’s 3840 × 1920 minimum</p>
              {(skippedSpins > 0 || lowResolution > 0) && <p className="google-warning"><Icon name="warning" /> {skippedSpins > 0 ? `${skippedSpins} vehicle spin ${skippedSpins === 1 ? "scene is" : "scenes are"} hosted in your tour but not sent to Street View. ` : ""}{lowResolution > 0 ? `${lowResolution} panorama ${lowResolution === 1 ? "is" : "are"} below Google’s minimum.` : ""}</p>}
              {tour.status !== "published" && <p className="google-warning"><Icon name="warning" /> Publish the hosted tour first so the submitted scene graph is an approved revision.</p>}
            </section>

            <form className="google-place-search" onSubmit={(event) => void search(event)}>
              <label htmlFor="google-place-query">Business name or exact address</label>
              <div><Icon name="search" /><input id="google-place-query" value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Dykes dealership and city" /><button type="submit" disabled={busy === "search" || query.trim().length < 3}>{busy === "search" ? "Searching…" : "Search Google"}</button></div>
            </form>

            {places.length > 0 && <div className="google-place-results" role="listbox" aria-label="Google Places results">{places.map((place) => <button type="button" role="option" aria-selected={selected?.id === place.id} key={place.id} onClick={() => setSelected(place)}><span><Icon name={selected?.id === place.id ? "check" : "compass"} /></span><span><strong>{place.displayName}</strong><small>{place.formattedAddress}</small></span></button>)}</div>}

            {selected && <div className="google-selected-place"><span><Icon name="compass" /></span><div><small>Publishing location</small><strong>{selected.displayName}</strong><p>{selected.formattedAddress}</p></div>{selected.googleMapsUri && <a href={selected.googleMapsUri} target="_blank" rel="noreferrer" aria-label="Open this place in Google Maps"><Icon name="external" /></a>}</div>}

            {tour.googlePublication && <section className="google-publication-status" data-status={tour.googlePublication.status}><header><span><Icon name={tour.googlePublication.status === "partial" ? "warning" : "check"} /></span><div><strong>{tour.googlePublication.status === "submitted" ? "Submitted to Google Maps" : tour.googlePublication.status === "partial" ? "Submission needs attention" : "Submission in progress"}</strong><small>{tour.googlePublication.photos.length} photo IDs saved · {tour.googlePublication.placeName}</small></div></header>{tour.googlePublication.photos.some((photo) => photo.shareLink) && <div>{tour.googlePublication.photos.filter((photo) => photo.shareLink).map((photo) => <a key={photo.photoId} href={photo.shareLink} target="_blank" rel="noreferrer">View scene on Google <Icon name="external" /></a>)}</div>}</section>}

            <label className="google-confirm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.currentTarget.checked)} /><span>I own or am authorized to publish these panoramas publicly at the selected Google Maps location. I understand Google reviews and hosts a separate copy.</span></label>
          </div>
        )}

        {error && <p className="google-error" role="alert"><Icon name="warning" /> {error}</p>}
        {status?.configured && status.connected && <footer><button type="button" className="secondary-action" disabled={busy === "publish"} onClick={onClose}>Close</button><button type="button" className="google-primary" disabled={busy === "publish" || !selected || !confirmed || eligibleScenes.length === 0 || tour.status !== "published"} onClick={() => void publish()}>{busy === "publish" ? <><span className="spinner" /> Uploading to Google…</> : <><Icon name="release" /> {tour.googlePublication ? "Re-publish to Google Maps" : `Publish ${eligibleScenes.length || ""} to Google Maps`}</>}</button></footer>}
      </section>
    </div>
  );
}
