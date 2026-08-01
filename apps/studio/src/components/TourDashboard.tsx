import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { archiveTour, cloneTour, createTour, listTours, logoutStudioSession, MediaApiError, sceneAccept, sceneFileIssue, uploadTourScene, type StudioSession, type TourRecord, type TourSceneKind } from "../data/mediaApi";
import { CreateExperienceDialog, experienceOptions, type ExperienceOption } from "./CreateExperienceDialog";
import { Icon } from "./Icon";
import { MarketingShowcase } from "./MarketingShowcase";
import { StudioOverview } from "./StudioOverview";
import { StudioSidebar } from "./StudioSidebar";
import { TourShareDialog } from "./TourShareDialog";

export interface TourDashboardProps {
  readonly session: StudioSession;
  readonly onEdit: (tourId: string) => void;
  readonly onView: (tourId: string, preview: boolean) => void;
}

type ProtectedAction = { readonly kind: "clone" | "archive"; readonly tour: TourRecord };
type UploadStatus = "waiting" | "uploading" | "uploaded" | "failed";
type TourFilter = "all" | "published" | "draft" | "google";
type TourSort = "updated" | "title" | "created";
type TourView = "grid" | "list";
interface QueuedPanorama {
  readonly id: string;
  readonly file: File;
  readonly kind: TourSceneKind;
  readonly status: UploadStatus;
  readonly error: string;
}
const accessStorageKey = "avirasphere-studio-access";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function queueId(file: File, index: number): string {
  return `${file.name}-${file.size}-${file.lastModified}-${Date.now()}-${index}`;
}

function initials(value: string): string {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "A";
}

export function TourDashboard({ session, onEdit, onView }: TourDashboardProps) {
  const usesSso = session.mode === "oidc" && session.authenticated;
  const [tours, setTours] = useState<readonly TourRecord[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading");
  const [query, setQuery] = useState("");
  const [tourFilter, setTourFilter] = useState<TourFilter>("all");
  const [tourSort, setTourSort] = useState<TourSort>("updated");
  const [tourView, setTourView] = useState<TourView>("grid");
  const [pageError, setPageError] = useState("");
  const [shareTour, setShareTour] = useState<TourRecord | null>(null);
  const [createPickerOpen, setCreatePickerOpen] = useState(false);
  const [experience, setExperience] = useState<ExperienceOption>(experienceOptions[0]);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [wizardKind, setWizardKind] = useState<TourSceneKind>("panorama");
  const [tourTitle, setTourTitle] = useState("");
  const [stockNumber, setStockNumber] = useState("");
  const [wizardKey, setWizardKey] = useState(() => window.sessionStorage.getItem(accessStorageKey) ?? "");
  const [uploads, setUploads] = useState<readonly QueuedPanorama[]>([]);
  const [fileNotice, setFileNotice] = useState("");
  const [createState, setCreateState] = useState<{ readonly busy: boolean; readonly completed: number; readonly total: number; readonly error: string }>({ busy: false, completed: 0, total: 0, error: "" });
  const [createdDraft, setCreatedDraft] = useState<TourRecord | null>(null);
  const [accessOpen, setAccessOpen] = useState(false);
  const [accessKey, setAccessKey] = useState(() => window.sessionStorage.getItem(accessStorageKey) ?? "");
  const [pendingAction, setPendingAction] = useState<ProtectedAction | null>(null);
  const [deleteTour, setDeleteTour] = useState<TourRecord | null>(null);
  const [busyTourId, setBusyTourId] = useState("");

  const load = () => {
    const controller = new AbortController();
    setLoadState("loading");
    void listTours(controller.signal).then((items) => {
      setTours(items);
      setLoadState("ready");
    }, () => setLoadState("failed"));
    return () => controller.abort();
  };

  useEffect(load, []);

  const filteredTours = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matchesFilter = (tour: TourRecord) => tourFilter === "all"
      || (tourFilter === "published" && tour.status === "published")
      || (tourFilter === "draft" && tour.status === "draft")
      || (tourFilter === "google" && Boolean(tour.googlePublication));
    return tours
      .filter((tour) => matchesFilter(tour) && (!needle || `${tour.title} ${tour.stockNumber}`.toLowerCase().includes(needle)))
      .slice()
      .sort((a, b) => tourSort === "title"
        ? a.title.localeCompare(b.title)
        : new Date(tourSort === "created" ? b.createdAt : b.updatedAt).getTime() - new Date(tourSort === "created" ? a.createdAt : a.updatedAt).getTime());
  }, [query, tourFilter, tourSort, tours]);

  const openCreate = (option?: ExperienceOption) => {
    if (option) openWizard(option);
    else setCreatePickerOpen(true);
  };

  const openWizard = (option: ExperienceOption) => {
    setCreatePickerOpen(false);
    setExperience(option);
    setWizardStep(1);
    setTourTitle("");
    setStockNumber("");
    setUploads([]);
    setWizardKind(option.sceneKind);
    setFileNotice("");
    setCreatedDraft(null);
    setWizardKey(window.sessionStorage.getItem(accessStorageKey) ?? "");
    setCreateState({ busy: false, completed: 0, total: 0, error: "" });
    setWizardOpen(true);
  };

  const chooseFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    const rejected = incoming.filter((file) => sceneFileIssue(file, wizardKind));
    const accepted = incoming.filter((file) => !sceneFileIssue(file, wizardKind)).slice(0, Math.max(0, 24 - uploads.length));
    const rejectedCount = incoming.length - accepted.length;
    setUploads((current) => [...current, ...accepted.map((file, index) => ({ id: queueId(file, index), file, kind: wizardKind, status: "waiting" as const, error: "" }))]);
    const firstProblem = rejected[0] ? `${rejected[0].name} ${sceneFileIssue(rejected[0], wizardKind)}` : rejectedCount ? "The 24-scene limit was reached" : "";
    setFileNotice(`${accepted.length} ${accepted.length === 1 ? "file" : "files"} selected${rejectedCount ? `; ${rejectedCount} rejected${firstProblem ? ` (${firstProblem})` : ""}` : ""}.`);
  };

  const buildTour = async () => {
    const pending = uploads.filter((upload) => upload.status !== "uploaded");
    if (!tourTitle.trim() || (!usesSso && wizardKey.length < 24) || pending.length === 0 || createState.busy) return;
    const alreadyUploaded = uploads.length - pending.length;
    setCreateState({ busy: true, completed: alreadyUploaded, total: uploads.length, error: "" });
    try {
      let created = createdDraft;
      if (!created) {
        created = await createTour(tourTitle, stockNumber, wizardKey);
        setCreatedDraft(created);
        setTours((current) => [created!, ...current]);
        if (!usesSso) {
          window.sessionStorage.setItem(accessStorageKey, wizardKey);
          setAccessKey(wizardKey);
        }
      }
      const failures: string[] = [];
      let completed = alreadyUploaded;
      for (const upload of pending) {
        setUploads((current) => current.map((candidate) => candidate.id === upload.id ? { ...candidate, status: "uploading", error: "" } : candidate));
        try {
          created = await uploadTourScene(created.id, upload.file, wizardKey, undefined, upload.kind);
          setCreatedDraft(created);
          setTours((current) => current.map((tour) => tour.id === created!.id ? created! : tour));
          setUploads((current) => current.map((candidate) => candidate.id === upload.id ? { ...candidate, status: "uploaded", error: "" } : candidate));
        } catch (error) {
          const message = error instanceof MediaApiError ? error.message : "Panorama upload failed.";
          failures.push(`${upload.file.name}: ${message}`);
          setUploads((current) => current.map((candidate) => candidate.id === upload.id ? { ...candidate, status: "failed", error: message } : candidate));
        }
        completed += 1;
        setCreateState({ busy: true, completed, total: uploads.length, error: "" });
      }
      if (failures.length > 0) {
        setCreateState({ busy: false, completed, total: uploads.length, error: `${failures.length} ${failures.length === 1 ? "image needs" : "images need"} attention. Retry the failed uploads or open the saved draft.` });
        return;
      }
      setWizardOpen(false);
      onEdit(created.id);
    } catch (error) {
      setCreateState((current) => ({ ...current, busy: false, error: error instanceof MediaApiError ? error.message : "The tour could not be created." }));
    }
  };

  const openCreatedDraft = () => {
    if (!createdDraft) return;
    setWizardOpen(false);
    onEdit(createdDraft.id);
  };

  const executeProtected = async (action: ProtectedAction, key: string) => {
    setBusyTourId(action.tour.id);
    setPageError("");
    try {
      if (action.kind === "clone") {
        const created = await cloneTour(action.tour.id, key);
        setTours((current) => [created, ...current]);
      } else {
        await archiveTour(action.tour.id, key);
        setTours((current) => current.filter((tour) => tour.id !== action.tour.id));
      }
    } catch (error) {
      setPageError(error instanceof MediaApiError ? error.message : "The tour action failed.");
    } finally {
      setBusyTourId("");
      setDeleteTour(null);
    }
  };

  const requestProtected = (action: ProtectedAction) => {
    if (usesSso) {
      void executeProtected(action, "");
      return;
    }
    const key = window.sessionStorage.getItem(accessStorageKey) ?? "";
    if (key.length >= 24) void executeProtected(action, key);
    else {
      setPendingAction(action);
      setAccessOpen(true);
    }
  };

  const saveAccess = () => {
    if (accessKey.length < 24) return;
    window.sessionStorage.setItem(accessStorageKey, accessKey);
    setAccessOpen(false);
    const action = pendingAction;
    setPendingAction(null);
    if (action) void executeProtected(action, accessKey);
  };

  const signOut = async () => {
    try {
      await logoutStudioSession();
    } finally {
      window.location.reload();
    }
  };

  return (
    <main className="tour-dashboard tour-dashboard--workspace">
      <StudioSidebar session={session} usesSso={usesSso} onCreate={() => openCreate()} onOpenAccess={() => setAccessOpen(true)} onSignOut={() => void signOut()} />

      <section className="studio-workspace">
        <header className="dashboard-nav studio-topbar">
          <div className="studio-topbar__title"><small>Your Studio</small><strong>{usesSso ? session.principal?.name || "Business Center" : "Avirasphere workspace"}</strong></div>
          <div className="studio-topbar__search"><Icon name="search" /><input value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Search your tours" aria-label="Search tours" />{query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><Icon name="close" /></button>}</div>
          <div className="dashboard-nav__actions">
            <a className="topbar-icon" href="#create" aria-label="Getting started" title="Getting started"><Icon name="check" /></a>
            <button type="button" className="topbar-icon" aria-label="Notifications" title="Notifications"><Icon name="info" /></button>
            <button type="button" className="primary-action" onClick={() => openCreate()}><Icon name="plus" /> Create</button>
            <button type="button" className="avatar avatar--button" aria-label={usesSso ? `${session.principal?.name || "Business Center"} · Sign out` : "Open Studio access"} onClick={usesSso ? () => void signOut() : () => setAccessOpen(true)}>{usesSso ? initials(session.principal?.name || "") : "A"}</button>
          </div>
        </header>

        <div className="dashboard-content">
          {usesSso && <p className="business-center-context"><Icon name="shield" /> Secure Business Center workspace <span>{session.principal?.accountId}</span></p>}
          <StudioOverview tours={tours} onCreate={openCreate} />

          <section className="tour-library" id="tours" aria-labelledby="tour-library-title">
            <header className="tour-library__header">
              <div><span>Your work</span><h2 id="tour-library-title">My Tours</h2></div>
              <div className="tour-library__view" aria-label="Tour view">
                <button type="button" aria-label="Grid view" aria-pressed={tourView === "grid"} onClick={() => setTourView("grid")}><Icon name="grid" /></button>
                <button type="button" aria-label="List view" aria-pressed={tourView === "list"} onClick={() => setTourView("list")}><Icon name="menu" /></button>
              </div>
            </header>

            <div className="tour-library__tabs" role="tablist" aria-label="Filter tours">
              {([['all', 'My Tours'], ['published', 'Published'], ['draft', 'Drafts'], ['google', 'Published to GSV']] as const).map(([value, label]) => <button type="button" role="tab" aria-selected={tourFilter === value} key={value} onClick={() => setTourFilter(value)}>{label}{value === "all" && <span>{tours.length}</span>}</button>)}
            </div>

            <div className="tour-library__toolbar">
              <div className="tour-search"><Icon name="search" /><input value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Search by name, stock, or VIN" aria-label="Search tour library" />{query && <button type="button" aria-label="Clear library search" onClick={() => setQuery("")}><Icon name="close" /></button>}</div>
              <label>Sort by<select aria-label="Sort tours" value={tourSort} onChange={(event) => setTourSort(event.currentTarget.value as TourSort)}><option value="updated">Recently updated</option><option value="created">Newest created</option><option value="title">Name A–Z</option></select></label>
            </div>

            {pageError && <p className="dashboard-alert" role="alert">{pageError}</p>}
            {loadState === "loading" && <div className="dashboard-state" role="status"><span className="spinner" /><h2>Loading your tours</h2></div>}
            {loadState === "failed" && <div className="dashboard-state"><Icon name="warning" /><h2>Tour library unavailable</h2><p>The Studio could not load the tour library.</p><button type="button" className="secondary-action" onClick={load}>Try again</button></div>}
            {loadState === "ready" && filteredTours.length === 0 && <div className="dashboard-state dashboard-state--empty"><span><Icon name="panorama" /></span><h2>{query || tourFilter !== "all" ? "No tours match this view" : "Create your first immersive experience"}</h2><p>{query || tourFilter !== "all" ? "Try another search or choose My Tours." : "Start with a 360° tour, video, slideshow, or interactive spin."}</p>{!query && tourFilter === "all" && <button type="button" className="primary-action" onClick={() => openCreate()}><Icon name="plus" /> Create</button>}</div>}

            {loadState === "ready" && filteredTours.length > 0 && (
              <div className={`tour-grid${tourView === "list" ? " tour-grid--list" : ""}`} aria-label="Tour library">
                {filteredTours.map((tour) => (
                  <article className="tour-card" key={tour.id}>
                    <button type="button" className="tour-card__cover" onClick={() => onView(tour.id, tour.status === "draft")} aria-label={`View ${tour.title}`}>
                      {tour.coverUrl ? <img src={tour.coverUrl} alt="" loading="lazy" /> : <span><Icon name="panorama" /></span>}
                      <i data-status={tour.status}>{tour.status === "published" ? "Published" : "Draft"}</i>
                      <b><Icon name="eye" /></b>
                    </button>
                    <div className="tour-card__body">
                      <div><h3>{tour.title}</h3><p>{tour.stockNumber || "No inventory ID"} · {tour.scenes.length} {tour.scenes.length === 1 ? "scene" : "scenes"}</p></div>
                      <small>{tour.hasUnpublishedChanges && tour.status === "published" ? "Unpublished changes · " : ""}Updated {formatDate(tour.updatedAt)}</small>
                    </div>
                    <footer>
                      <button type="button" onClick={() => onView(tour.id, tour.status === "draft")}><Icon name="eye" /> View</button>
                      <button type="button" disabled={tour.legacy} onClick={() => onEdit(tour.id)}><Icon name="settings" /> Edit</button>
                      <button type="button" disabled={tour.status !== "published"} onClick={() => setShareTour(tour)}><Icon name="share" /> Share</button>
                      <button type="button" disabled={tour.legacy || busyTourId === tour.id} onClick={() => requestProtected({ kind: "clone", tour })}><Icon name="copy" /> Clone</button>
                      <button type="button" disabled={tour.legacy || busyTourId === tour.id} className="danger-link" onClick={() => setDeleteTour(tour)}><Icon name="trash" /> Delete</button>
                    </footer>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="studio-growth" aria-labelledby="studio-growth-title"><header><span>Built for your business</span><h2 id="studio-growth-title">Turn immersive media into measurable attention.</h2></header><MarketingShowcase /></section>
        </div>
      </section>

      {createPickerOpen && <CreateExperienceDialog onChoose={openWizard} onClose={() => setCreatePickerOpen(false)} />}

      {wizardOpen && (
        <div className="dialog-scrim" role="presentation">
          <section className="new-tour-dialog" role="dialog" aria-modal="true" aria-labelledby="new-tour-title">
            <header><div><span>{wizardStep}</span><div><small>New {experience.label}</small><h2 id="new-tour-title">{wizardStep === 1 ? "Name your tour" : "Add your first scenes"}</h2></div></div><button type="button" className="round-button" aria-label="Close creation wizard" disabled={createState.busy} onClick={() => setWizardOpen(false)}><Icon name="close" /></button></header>
            <div className="new-tour-progress"><span data-active="true" /><span data-active={wizardStep === 2 || undefined} /></div>
            {wizardStep === 1 ? (
              <div className="new-tour-dialog__body">
                <label>Tour name<input autoFocus value={tourTitle} maxLength={120} placeholder="2026 Escalade interior" onChange={(event) => setTourTitle(event.currentTarget.value)} /></label>
                <label>Stock number or VIN <small>Optional</small><input value={stockNumber} maxLength={50} placeholder="Stock or VIN" onChange={(event) => setStockNumber(event.currentTarget.value)} /></label>
                {!usesSso && <label>Studio access password<input type="password" value={wizardKey} autoComplete="current-password" placeholder="Required to upload" onChange={(event) => setWizardKey(event.currentTarget.value)} /></label>}
                <p className="form-help"><Icon name="lock" /> {usesSso ? "This tour belongs only to the current Business Center client account." : "Your access password is kept only for this browser session."}</p>
              </div>
            ) : (
              <div className="new-tour-dialog__body">
                <div className="wizard-scene-types" role="tablist" aria-label="Scene media type">
                  <button type="button" role="tab" aria-selected={wizardKind === "panorama"} onClick={() => setWizardKind("panorama")}><Icon name="panorama" /><span><strong>360° Photo</strong><small>Insta360 JPEG</small></span></button>
                  <button type="button" role="tab" aria-selected={wizardKind === "spin"} onClick={() => setWizardKind("spin")}><Icon name="car" /><span><strong>Car Spin</strong><small>Walkaround video</small></span></button>
                  <button type="button" role="tab" aria-selected={wizardKind === "image"} onClick={() => setWizardKind("image")}><Icon name="image" /><span><strong>2D Image</strong><small>JPEG or PNG</small></span></button>
                </div>
                <label className="pano-dropzone">
                  <input type="file" className="sr-only" accept={sceneAccept(wizardKind)} multiple={wizardKind !== "spin"} aria-label="Select tour media" onChange={chooseFiles} />
                  <span><Icon name={wizardKind === "spin" ? "car" : wizardKind === "image" ? "image" : "panorama"} /></span><strong>{wizardKind === "spin" ? "Choose a vehicle walkaround" : wizardKind === "image" ? "Choose supporting 2D images" : "Choose stitched panorama images"}</strong><small>{wizardKind === "spin" ? "MP4 or MOV · converted into interactive spin frames · 500 MB max" : wizardKind === "image" ? "JPEG or PNG · 200 MB max each" : "Insta360 equirectangular JPEG · approximately 2:1 · 200 MB max each"}</small><em><Icon name="plus" /> Select {wizardKind === "spin" ? "Video" : "Images"}</em>
                </label>
                {fileNotice && <p className="file-notice" aria-live="polite">{fileNotice}</p>}
                {uploads.length > 0 && (
                  <ul className="selected-panos">
                    {uploads.map((upload) => (
                      <li key={upload.id} data-status={upload.status}>
                        <span>
                          <Icon name={upload.status === "failed" ? "warning" : upload.status === "uploaded" ? "check" : upload.status === "uploading" ? "refresh" : upload.kind === "spin" ? "car" : upload.kind === "panorama" ? "panorama" : "image"} />
                          <span>
                            <strong>{upload.file.name}</strong>
                            <small>{upload.status === "failed" ? upload.error : upload.status === "uploaded" ? "Uploaded to saved draft" : upload.status === "uploading" ? upload.kind === "spin" ? "Uploading and extracting spin frames…" : "Uploading and validating…" : `${upload.kind === "spin" ? "Car spin" : upload.kind === "image" ? "2D image" : "360 panorama"} · ${Math.max(1, Math.round(upload.file.size / 1024 / 1024))} MB · Ready`}</small>
                          </span>
                        </span>
                        {(upload.status === "waiting" || upload.status === "failed") && <button type="button" aria-label={`Remove ${upload.file.name}`} disabled={createState.busy} onClick={() => setUploads((current) => current.filter((candidate) => candidate.id !== upload.id))}><Icon name="close" /></button>}
                      </li>
                    ))}
                  </ul>
                )}
                {createState.busy && <div className="upload-progress" role="status"><span><i style={{ width: `${createState.total ? createState.completed / createState.total * 100 : 0}%` }} /></span><p>Uploading scene {Math.min(createState.completed + 1, createState.total)} of {createState.total}</p></div>}
                {createState.error && <p className="form-error" role="alert">{createState.error}</p>}
              </div>
            )}
            <footer>
              {wizardStep === 2 ? <button type="button" className="secondary-action" disabled={createState.busy || Boolean(createdDraft)} onClick={() => setWizardStep(1)}>Back</button> : <span />}
              <div className="new-tour-dialog__actions">
                {wizardStep === 2 && createdDraft && <button type="button" className="secondary-action" disabled={createState.busy} onClick={openCreatedDraft}>Open saved draft</button>}
                <button type="button" className="primary-action" disabled={createState.busy || !tourTitle.trim() || (!usesSso && wizardKey.length < 24) || (wizardStep === 2 && !uploads.some((upload) => upload.status !== "uploaded"))} onClick={() => wizardStep === 1 ? setWizardStep(2) : void buildTour()}>{wizardStep === 1 ? <>Next <Icon name="chevronRight" /></> : createState.busy ? "Uploading…" : createdDraft && uploads.some((upload) => upload.status === "failed") ? <>Retry failed uploads <Icon name="refresh" /></> : <>Create {experience.label} <Icon name="arrow" /></>}</button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {accessOpen && !usesSso && (
        <div className="dialog-scrim" role="presentation"><section className="access-dialog" role="dialog" aria-modal="true" aria-labelledby="access-title"><button type="button" className="round-button" aria-label="Close Studio access" onClick={() => { setAccessOpen(false); setPendingAction(null); }}><Icon name="close" /></button><span><Icon name="lock" /></span><h2 id="access-title">Studio access</h2><p>Enter the VPS upload password to create, clone, edit, publish, or archive tours.</p><label>Password<input autoFocus type="password" value={accessKey} onChange={(event) => setAccessKey(event.currentTarget.value)} /></label><button type="button" className="primary-action" disabled={accessKey.length < 24} onClick={saveAccess}>Continue</button></section></div>
      )}

      {deleteTour && (
        <div className="dialog-scrim" role="presentation"><section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-title"><span><Icon name="trash" /></span><h2 id="delete-title">Remove “{deleteTour.title}”?</h2><p>The tour leaves the dashboard, while source panoramas and published revision history remain preserved on the VPS.</p><div><button type="button" className="secondary-action" onClick={() => setDeleteTour(null)}>Cancel</button><button type="button" className="danger-action" onClick={() => requestProtected({ kind: "archive", tour: deleteTour })}>Remove tour</button></div></section></div>
      )}
      {shareTour && <TourShareDialog tour={shareTour} onClose={() => setShareTour(null)} />}
    </main>
  );
}
