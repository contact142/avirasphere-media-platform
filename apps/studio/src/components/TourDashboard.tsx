import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { studioBrand } from "../config/branding";
import { archiveTour, cloneTour, createTour, createTourCollection, getStudioAnalytics, listTourCollections, listTours, logoutStudioSession, MediaApiError, restoreTour, sceneAccept, sceneFileIssue, updateTourCollection, uploadTourScene, type StudioAnalytics, type StudioSession, type TourCollection, type TourRecord, type TourSceneKind } from "../data/mediaApi";
import { CreateExperienceDialog, experienceOptions, type ExperienceOption } from "./CreateExperienceDialog";
import { Icon } from "./Icon";
import { MarketingShowcase } from "./MarketingShowcase";
import { StudioControlDialog, type StudioControlId } from "./StudioControlDialog";
import { StudioOverview } from "./StudioOverview";
import { StudioSidebar } from "./StudioSidebar";
import { TourShareDialog } from "./TourShareDialog";

export interface TourDashboardProps {
  readonly session: StudioSession;
  readonly onEdit: (tourId: string) => void;
  readonly onView: (tourId: string, preview: boolean) => void;
}

type ProtectedAction = { readonly kind: "clone" | "archive" | "restore"; readonly tour: TourRecord };
type UploadStatus = "waiting" | "uploading" | "uploaded" | "failed";
type TourFilter = "all" | "shared" | "google" | "demos" | "clients" | "recycle";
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
const collectionStoragePrefix = "avirasphere-studio-collections";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function queueId(file: File, index: number): string {
  return `${file.name}-${file.size}-${file.lastModified}-${Date.now()}-${index}`;
}

function initials(value: string): string {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "A";
}

function readCollections(storageKey: string): readonly TourCollection[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is TourCollection => Boolean(value && typeof value === "object" && "id" in value && "name" in value && "tourIds" in value));
  } catch {
    return [];
  }
}

export function TourDashboard({ session, onEdit, onView }: TourDashboardProps) {
  const usesSso = session.mode === "oidc" && session.authenticated;
  const [tours, setTours] = useState<readonly TourRecord[]>([]);
  const [analytics, setAnalytics] = useState<StudioAnalytics>({ totalViews: 0, viewsThisMonth: 0, byTour: {} });
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading");
  const [query, setQuery] = useState("");
  const [tourFilter, setTourFilter] = useState<TourFilter>("all");
  const [tourSort, setTourSort] = useState<TourSort>("updated");
  const [sortAscending, setSortAscending] = useState(false);
  const [tourView, setTourView] = useState<TourView>("grid");
  const collectionStorageKey = `${collectionStoragePrefix}:${session.principal?.accountId ?? "local"}`;
  const [collections, setCollections] = useState<readonly TourCollection[]>(() => readCollections(collectionStorageKey));
  const [activeCollectionId, setActiveCollectionId] = useState("");
  const [collectionOpen, setCollectionOpen] = useState(false);
  const [collectionName, setCollectionName] = useState("");
  const [tourMenuId, setTourMenuId] = useState("");
  const [controlOpen, setControlOpen] = useState<StudioControlId | null>(null);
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
  const [pendingCollectionName, setPendingCollectionName] = useState("");
  const [pendingCollectionUpdate, setPendingCollectionUpdate] = useState<TourCollection | null>(null);
  const [deleteTour, setDeleteTour] = useState<TourRecord | null>(null);
  const [busyTourId, setBusyTourId] = useState("");

  const load = () => {
    const controller = new AbortController();
    setLoadState("loading");
    void Promise.all([
      listTours(controller.signal, true),
      getStudioAnalytics(controller.signal).catch(() => ({ totalViews: 0, viewsThisMonth: 0, byTour: {} })),
      listTourCollections(controller.signal).catch(() => null),
    ]).then(([items, nextAnalytics, nextCollections]) => {
      setTours(items);
      setAnalytics(nextAnalytics);
      if (nextCollections) setCollections(nextCollections);
      setLoadState("ready");
    }, () => setLoadState("failed"));
    return () => controller.abort();
  };

  useEffect(load, []);

  useEffect(() => {
    window.localStorage.setItem(collectionStorageKey, JSON.stringify(collections));
  }, [collectionStorageKey, collections]);

  const filteredTours = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matchesFilter = (tour: TourRecord) => {
      if (tourFilter === "all") return !tour.archivedAt;
      if (tourFilter === "google") return !tour.archivedAt && Boolean(tour.googlePublication);
      if (tourFilter === "recycle") return Boolean(tour.archivedAt);
      return false;
    };
    const collection = collections.find((item) => item.id === activeCollectionId);
    const result = tours
      .filter((tour) => matchesFilter(tour) && (!collection || collection.tourIds.includes(tour.id)) && (!needle || `${tour.title} ${tour.stockNumber}`.toLowerCase().includes(needle)))
      .slice()
      .sort((a, b) => tourSort === "title"
        ? a.title.localeCompare(b.title)
        : new Date(tourSort === "created" ? b.createdAt : b.updatedAt).getTime() - new Date(tourSort === "created" ? a.createdAt : a.updatedAt).getTime());
    return sortAscending ? result.reverse() : result;
  }, [activeCollectionId, collections, query, sortAscending, tourFilter, tourSort, tours]);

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
      } else if (action.kind === "archive") {
        await archiveTour(action.tour.id, key);
        const archivedAt = new Date().toISOString();
        setTours((current) => current.map((tour) => tour.id === action.tour.id ? { ...tour, archivedAt, updatedAt: archivedAt } : tour));
      } else {
        const restored = await restoreTour(action.tour.id, key);
        setTours((current) => current.map((tour) => tour.id === restored.id ? restored : tour));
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
    const collectionToCreate = pendingCollectionName;
    const collectionToUpdate = pendingCollectionUpdate;
    setPendingAction(null);
    setPendingCollectionName("");
    setPendingCollectionUpdate(null);
    if (action) void executeProtected(action, accessKey);
    else if (collectionToCreate) void persistNewCollection(collectionToCreate, accessKey);
    else if (collectionToUpdate) void persistCollectionUpdate(collectionToUpdate, accessKey);
  };

  const signOut = async () => {
    try {
      await logoutStudioSession();
    } finally {
      window.location.reload();
    }
  };

  const persistNewCollection = async (name: string, key: string) => {
    setPageError("");
    try {
      const collection = await createTourCollection(name, key);
      setCollections((current) => [...current, collection]);
      setActiveCollectionId(collection.id);
      setTourFilter("all");
      setCollectionName("");
      setCollectionOpen(false);
    } catch (error) {
      setPageError(error instanceof MediaApiError ? error.message : "The collection could not be created.");
    }
  };

  const persistCollectionUpdate = async (collection: TourCollection, key: string) => {
    setPageError("");
    try {
      const updated = await updateTourCollection(collection, key);
      setCollections((current) => current.map((candidate) => candidate.id === updated.id ? updated : candidate));
    } catch (error) {
      setPageError(error instanceof MediaApiError ? error.message : "The collection could not be updated.");
    }
  };

  const createCollection = () => {
    const name = collectionName.trim();
    if (!name) return;
    const key = usesSso ? "" : window.sessionStorage.getItem(accessStorageKey) ?? "";
    if (!usesSso && key.length < 24) {
      setPendingCollectionName(name);
      setAccessOpen(true);
      return;
    }
    void persistNewCollection(name, key);
  };

  const toggleTourCollection = (collectionId: string, tourId: string) => {
    setTourMenuId("");
    const collection = collections.find((candidate) => candidate.id === collectionId);
    if (!collection) return;
    const updated: TourCollection = { ...collection, tourIds: collection.tourIds.includes(tourId) ? collection.tourIds.filter((id) => id !== tourId) : [...collection.tourIds, tourId] };
    const key = usesSso ? "" : window.sessionStorage.getItem(accessStorageKey) ?? "";
    if (!usesSso && key.length < 24) {
      setPendingCollectionUpdate(updated);
      setAccessOpen(true);
      return;
    }
    void persistCollectionUpdate(updated, key);
  };

  const selectTourFilter = (filter: TourFilter) => {
    setTourFilter(filter);
    setActiveCollectionId("");
  };

  const gettingStartedProgress = 1
    + Number(tours.some((tour) => !tour.archivedAt))
    + Number(tours.some((tour) => !tour.archivedAt && tour.scenes.length > 0))
    + Number(tours.some((tour) => !tour.archivedAt && tour.status === "published"))
    + Number(tours.some((tour) => !tour.archivedAt && Boolean(tour.googlePublication)));
  const activeTours = tours.filter((tour) => !tour.archivedAt);
  const activeCollection = collections.find((collection) => collection.id === activeCollectionId);
  const emptyCopy: Record<TourFilter, readonly [string, string]> = {
    all: [activeCollection ? `No tours in ${activeCollection.name}` : "Create your first immersive experience", activeCollection ? "Use a tour card menu to add work to this collection." : "Start with a 360° tour, video, slideshow, or interactive spin."],
    shared: ["No tours have been shared with you", "Tours shared by another Studio team will appear here."],
    google: ["No tours published to GSV", "Publish an eligible panorama from the editor's Publish menu."],
    demos: ["No demo tours in this workspace", "Client accounts stay clean until a demo is intentionally added."],
    clients: ["No client-winning templates yet", "Create and publish a tour, then use its share controls to win the next project."],
    recycle: ["Recycle Bin is empty", "Tours moved out of the active library stay recoverable here."],
  };

  return (
    <main className="tour-dashboard tour-dashboard--workspace">
      <StudioSidebar session={session} usesSso={usesSso} gettingStartedProgress={gettingStartedProgress} onOpenControl={setControlOpen} onOpenAccess={() => setAccessOpen(true)} />

      <section className="studio-workspace">
        <header className="dashboard-nav studio-topbar">
          <div className="studio-topbar__title"><small>Your Studio</small><strong>{usesSso ? session.principal?.name || "Business Center" : `${studioBrand.brandName} workspace`}</strong></div>
          <button type="button" className="studio-topbar__feature" onClick={() => setControlOpen("tour-flash")}>New <span>⚡</span></button>
          <div className="studio-topbar__search"><Icon name="search" /><input value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Search tours, tags, addresses, etc." aria-label="Search tours" />{query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><Icon name="close" /></button>}</div>
          <div className="dashboard-nav__actions">
            <button type="button" className="topbar-start" onClick={() => setControlOpen("getting-started")}><Icon name="video" /> Getting started</button>
            <button type="button" className="topbar-icon" aria-label="Notifications" title="Notifications" onClick={() => setControlOpen("notifications")}><Icon name="info" /></button>
            <button type="button" className="primary-action" onClick={() => openCreate()}><Icon name="plus" /> Create</button>
            <button type="button" className="avatar avatar--button" aria-label={usesSso ? "Open account and billing" : "Open Studio access"} onClick={usesSso ? () => setControlOpen("billing") : () => setAccessOpen(true)}>{usesSso ? initials(session.principal?.name || "") : "A"}</button>
          </div>
        </header>

        <div className="dashboard-content">
          {usesSso && <p className="business-center-context"><Icon name="shield" /> Secure Business Center workspace <span>{session.principal?.accountId}</span></p>}
          <StudioOverview tours={activeTours} analytics={analytics} onCreate={openCreate} onOpenControl={setControlOpen} />

          <section className="tour-library" id="tours" aria-labelledby="tour-library-title">
            <header className="tour-library__header">
              <h2 id="tour-library-title">Your Tours</h2>
            </header>

            <div className="tour-library__tabs" role="tablist" aria-label="Filter tours">
              {([['all', 'My Tours'], ['shared', 'Shared with me'], ['google', 'Published to GSV'], ['demos', 'Demos'], ['clients', 'WIN CLIENTS'], ['recycle', 'Recycle Bin']] as const).map(([value, label]) => <button type="button" role="tab" aria-selected={!activeCollectionId && tourFilter === value} key={value} onClick={() => selectTourFilter(value)}>{value === "clients" ? <em>{label}</em> : label}{value === "all" && <span>{activeTours.length}</span>}</button>)}
            </div>

            {collections.length > 0 && <div className="tour-library__collections" aria-label="Tour collections">{collections.map((collection) => <button type="button" key={collection.id} aria-pressed={activeCollectionId === collection.id} onClick={() => { setActiveCollectionId(collection.id); setTourFilter("all"); }}>{collection.name}<span>{collection.tourIds.length}</span></button>)}</div>}

            <div className="tour-library__toolbar">
              <span />
              <div>
                <label><span className="sr-only">Sort tours</span><select aria-label="Sort tours" value={tourSort} onChange={(event) => setTourSort(event.currentTarget.value as TourSort)}><option value="updated">By date</option><option value="created">Date created</option><option value="title">By name</option></select></label>
                <button type="button" className="library-control" aria-label={sortAscending ? "Sort descending" : "Sort ascending"} aria-pressed={sortAscending} onClick={() => setSortAscending((ascending) => !ascending)}><Icon name="refresh" /></button>
                <button type="button" className="library-control" aria-label={tourView === "grid" ? "Switch to list view" : "Switch to grid view"} aria-pressed={tourView === "list"} onClick={() => setTourView((view) => view === "grid" ? "list" : "grid")}><Icon name={tourView === "grid" ? "grid" : "menu"} /></button>
                <button type="button" className="collection-create" onClick={() => setCollectionOpen(true)}><Icon name="plus" /> Create New Collection</button>
              </div>
            </div>

            {pageError && <p className="dashboard-alert" role="alert">{pageError}</p>}
            {loadState === "loading" && <div className="dashboard-state" role="status"><span className="spinner" /><h2>Loading your tours</h2></div>}
            {loadState === "failed" && <div className="dashboard-state"><Icon name="warning" /><h2>Tour library unavailable</h2><p>The Studio could not load the tour library.</p><button type="button" className="secondary-action" onClick={load}>Try again</button></div>}
            {loadState === "ready" && filteredTours.length === 0 && <div className="dashboard-state dashboard-state--empty"><span><Icon name="panorama" /></span><h2>{query ? "No tours match your search" : emptyCopy[tourFilter][0]}</h2><p>{query ? "Try another title, stock number, tag, or address." : emptyCopy[tourFilter][1]}</p>{!query && tourFilter === "all" && !activeCollectionId && <button type="button" className="primary-action" onClick={() => openCreate()}><Icon name="plus" /> Create</button>}</div>}

            {loadState === "ready" && filteredTours.length > 0 && (
              <div className={`tour-grid${tourView === "list" ? " tour-grid--list" : ""}`} aria-label="Tour library">
                {filteredTours.map((tour) => (
                  <article className="tour-card" key={tour.id}>
                    <button type="button" className="tour-card__cover" disabled={Boolean(tour.archivedAt)} onClick={() => onView(tour.id, tour.status === "draft")} aria-label={`${tour.archivedAt ? "Archived" : "View"} ${tour.title}`}>
                      {tour.coverUrl ? <img src={tour.coverUrl} alt="" loading="lazy" /> : <span><Icon name="panorama" /></span>}
                      <i data-status={tour.archivedAt ? "archived" : tour.status}>{tour.archivedAt ? "Recycle Bin" : tour.status === "published" ? "Published" : "Draft"}</i>
                      <b><Icon name="eye" /></b>
                    </button>
                    <div className="tour-card__body">
                      <div><h3>{tour.title}</h3><p>{tour.stockNumber || "No inventory ID"} · {tour.scenes.length} {tour.scenes.length === 1 ? "scene" : "scenes"}</p></div>
                      <small>{tour.hasUnpublishedChanges && tour.status === "published" ? "Unpublished changes · " : ""}Updated {formatDate(tour.updatedAt)}</small>
                    </div>
                    {tour.archivedAt ? <footer className="tour-card__restore">
                      <button type="button" disabled={busyTourId === tour.id} onClick={() => requestProtected({ kind: "restore", tour })}><Icon name="refresh" /> {busyTourId === tour.id ? "Restoring…" : "Restore tour"}</button>
                    </footer> : <footer>
                      <button type="button" disabled={tour.status !== "published"} onClick={() => setShareTour(tour)}><Icon name="share" /> Share</button>
                      <button type="button" disabled={tour.legacy} onClick={() => onEdit(tour.id)}><Icon name="settings" /> Edit</button>
                      <div className="tour-card__menu" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTourMenuId(""); }}>
                        <button type="button" aria-label={`More actions for ${tour.title}`} aria-expanded={tourMenuId === tour.id} onClick={() => setTourMenuId((current) => current === tour.id ? "" : tour.id)}><Icon name="more" /></button>
                        {tourMenuId === tour.id && <div role="menu">
                          <button type="button" role="menuitem" onClick={() => onView(tour.id, tour.status === "draft")}><Icon name="eye" /> View tour</button>
                          <button type="button" role="menuitem" disabled={tour.legacy || busyTourId === tour.id} onClick={() => requestProtected({ kind: "clone", tour })}><Icon name="copy" /> Clone tour</button>
                          {collections.map((collection) => <button type="button" role="menuitemcheckbox" aria-checked={collection.tourIds.includes(tour.id)} key={collection.id} onClick={() => toggleTourCollection(collection.id, tour.id)}><Icon name={collection.tourIds.includes(tour.id) ? "check" : "plus"} /> {collection.tourIds.includes(tour.id) ? `Remove from ${collection.name}` : `Add to ${collection.name}`}</button>)}
                          <button type="button" role="menuitem" disabled={tour.legacy || busyTourId === tour.id} className="danger-link" onClick={() => { setTourMenuId(""); setDeleteTour(tour); }}><Icon name="trash" /> Move to Recycle Bin</button>
                        </div>}
                      </div>
                    </footer>}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="studio-growth" aria-labelledby="studio-growth-title"><header><span>Built for your business</span><h2 id="studio-growth-title">Turn immersive media into measurable attention.</h2></header><MarketingShowcase /></section>
        </div>
      </section>

      {createPickerOpen && <CreateExperienceDialog onChoose={openWizard} onClose={() => setCreatePickerOpen(false)} />}
      {controlOpen && <StudioControlDialog control={controlOpen} session={session} tours={activeTours} analytics={analytics} onClose={() => setControlOpen(null)} onCreate={() => openCreate()} onSignOut={() => void signOut()} />}

      {collectionOpen && <div className="dialog-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setCollectionOpen(false)}><section className="collection-dialog" role="dialog" aria-modal="true" aria-labelledby="collection-title">
        <header><div><span><Icon name="grid" /></span><div><small>Your Tours</small><h2 id="collection-title">Create New Collection</h2></div></div><button type="button" className="round-button" aria-label="Close collection dialog" onClick={() => setCollectionOpen(false)}><Icon name="close" /></button></header>
        <div><label>Collection name<input autoFocus value={collectionName} maxLength={60} placeholder="Featured properties" onChange={(event) => setCollectionName(event.currentTarget.value)} onKeyDown={(event) => event.key === "Enter" && createCollection()} /></label><p>Collections are saved for this account in the current browser. Use a tour card menu to add or remove projects.</p></div>
        <footer><button type="button" className="secondary-action" onClick={() => setCollectionOpen(false)}>Cancel</button><button type="button" className="primary-action" disabled={!collectionName.trim()} onClick={createCollection}>Create collection</button></footer>
      </section></div>}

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
        <div className="dialog-scrim" role="presentation"><section className="access-dialog" role="dialog" aria-modal="true" aria-labelledby="access-title"><button type="button" className="round-button" aria-label="Close Studio access" onClick={() => { setAccessOpen(false); setPendingAction(null); setPendingCollectionName(""); setPendingCollectionUpdate(null); }}><Icon name="close" /></button><span><Icon name="lock" /></span><h2 id="access-title">Studio access</h2><p>Enter the server access password to create, organize, clone, edit, publish, archive, or restore tours.</p><label>Password<input autoFocus type="password" value={accessKey} onChange={(event) => setAccessKey(event.currentTarget.value)} /></label><button type="button" className="primary-action" disabled={accessKey.length < 24} onClick={saveAccess}>Continue</button></section></div>
      )}

      {deleteTour && (
        <div className="dialog-scrim" role="presentation"><section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-title"><span><Icon name="trash" /></span><h2 id="delete-title">Move “{deleteTour.title}” to Recycle Bin?</h2><p>The tour leaves the active dashboard, while source panoramas and published revision history remain preserved on the VPS.</p><div><button type="button" className="secondary-action" onClick={() => setDeleteTour(null)}>Cancel</button><button type="button" className="danger-action" onClick={() => requestProtected({ kind: "archive", tour: deleteTour })}>Move tour</button></div></section></div>
      )}
      {shareTour && <TourShareDialog tour={shareTour} onClose={() => setShareTour(null)} />}
    </main>
  );
}
