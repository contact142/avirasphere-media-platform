import {
  countQueue,
  filterInventory,
  type InventoryItem,
  type MediaRevisionManifest,
  type QueueFilter,
  type SpinVariant,
} from "@avirasphere/contracts";
import type {
  IngestionRunErrorCode,
  IngestionRunEvent,
  IngestionRunOutcome,
  ReconciliationIssueCode,
  ReconciliationReport,
} from "@avirasphere/shadow-service";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { InventorySourceMode } from "../data/inventorySource";
import { Icon, type IconName } from "./Icon";
import { InventoryTable } from "./InventoryTable";
import { MediaLab } from "./MediaLab";
import { listPanoramas, type PanoramaRecord } from "../data/mediaApi";
import { ReviewPanel } from "./ReviewPanel";

export interface DealerStudioProps {
  readonly inventory: readonly InventoryItem[];
  readonly mediaManifests: readonly MediaRevisionManifest[];
  readonly sourceMode: InventorySourceMode;
  readonly reconciliation: ReconciliationReport;
  readonly latestIngestionRun: IngestionRunEvent | null;
  readonly refreshStatus: "idle" | "refreshing" | "succeeded" | "failed";
  readonly onRefresh: () => void;
  readonly onPreview: (item: InventoryItem) => void;
}

interface NavigationItem {
  readonly label: string;
  readonly filter: QueueFilter;
  readonly icon: IconName;
  readonly count?: number;
}

const filterLabels: ReadonlyArray<{ value: QueueFilter; label: string }> = [
  { value: "all", label: "All inventory" },
  { value: "capture", label: "Needs capture" },
  { value: "in_progress", label: "In progress" },
  { value: "review", label: "Review" },
  { value: "ready", label: "Ready" },
  { value: "live", label: "Live" },
  { value: "issues", label: "Issues" },
];

const reconciliationIssueLabels: Readonly<Record<ReconciliationIssueCode, string>> = {
  duplicate_stock: "Duplicate stock number",
  duplicate_vin: "Duplicate VIN",
  invalid_identity: "Invalid inventory identity",
  source_conflict: "Source identity conflict",
  stale_source: "Source observation delayed",
};

const ingestionOutcomeLabels: Readonly<Record<IngestionRunOutcome, string>> = {
  imported: "Imported",
  unchanged: "Verified unchanged",
  blocked: "Blocked by reconciliation",
  rejected: "Rejected at boundary",
  failed: "Attempt failed",
  cancelled: "Attempt cancelled",
};

const ingestionErrorLabels: Readonly<Record<IngestionRunErrorCode, string>> = {
  reconciliation_blocked: "Reconciliation policy blocked persistence",
  source_boundary_rejected: "Source or tenant provenance was rejected",
  source_read_failed: "The source read failed",
  snapshot_import_failed: "Verified snapshot persistence failed",
  cancelled: "The attempt was cancelled before persistence",
};

export function DealerStudio({
  inventory,
  mediaManifests,
  sourceMode,
  reconciliation,
  latestIngestionRun,
  refreshStatus,
  onRefresh,
  onPreview,
}: DealerStudioProps) {
  const initialItem = inventory.find((item) => item.state === "review_required") ?? inventory[0];
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(initialItem.id);
  const [frame, setFrame] = useState(0);
  const [variant, setVariant] = useState<SpinVariant>(initialItem.publicVariant);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showIntegrationHealth, setShowIntegrationHealth] = useState(false);
  const [showMediaLab, setShowMediaLab] = useState(false);
  const [publishedTours, setPublishedTours] = useState<readonly PanoramaRecord[]>([]);
  const [tourLibraryState, setTourLibraryState] = useState<"loading" | "ready" | "failed">("loading");
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const integrationHealthButtonRef = useRef<HTMLButtonElement>(null);
  const integrationCloseButtonRef = useRef<HTMLButtonElement>(null);
  const mediaLabButtonRef = useRef<HTMLButtonElement>(null);
  const reconciliationStatus = reconciliation.status;
  const latestRunTone = latestIngestionRun === null || ["imported", "unchanged"].includes(latestIngestionRun.outcome)
    ? "healthy"
    : latestIngestionRun.outcome === "cancelled"
      ? "degraded"
      : "blocked";
  const integrationAlertCount = reconciliation.issues.length + (
    latestIngestionRun !== null && !["imported", "unchanged"].includes(latestIngestionRun.outcome)
      ? 1
      : 0
  );
  const refreshLabel = refreshStatus === "refreshing"
    ? "Verifying read"
    : refreshStatus === "failed"
      ? "Refresh failed"
      : refreshStatus === "succeeded"
        ? "Snapshot verified"
        : "Refresh snapshot";

  useEffect(() => {
    if (!mobileNavOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMobileNavOpen(false);
      mobileMenuButtonRef.current?.focus();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileNavOpen]);

  useEffect(() => {
    if (!showIntegrationHealth) return;
    integrationCloseButtonRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setShowIntegrationHealth(false);
      integrationHealthButtonRef.current?.focus();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [showIntegrationHealth]);

  const refreshTourLibrary = useCallback(() => {
    const controller = new AbortController();
    setTourLibraryState("loading");
    void listPanoramas("", controller.signal).then((records) => {
      setPublishedTours(records ?? []);
      setTourLibraryState("ready");
    }, () => setTourLibraryState("failed"));
    return () => controller.abort();
  }, []);

  useEffect(() => refreshTourLibrary(), [refreshTourLibrary]);

  const filteredItems = useMemo(
    () => filterInventory(inventory, filter, query),
    [filter, inventory, query],
  );
  const selectedItem = inventory.find((item) => item.id === selectedId) ?? initialItem;
  const selectedManifest = mediaManifests.find(
    (manifest) => manifest.itemId === selectedItem.id,
  );
  if (!selectedManifest) {
    throw new Error("Verified media manifest is unavailable for the selected inventory item");
  }

  const navigation: readonly NavigationItem[] = [
    { label: "Inventory", filter: "all", icon: "grid", count: inventory.length },
    { label: "Capture queue", filter: "capture", icon: "camera", count: countQueue(inventory, "capture") },
    { label: "Processing", filter: "in_progress", icon: "pulse", count: countQueue(inventory, "in_progress") },
    { label: "Releases", filter: "ready", icon: "release", count: countQueue(inventory, "ready") },
  ];

  const selectItem = (item: InventoryItem) => {
    setSelectedId(item.id);
    setVariant(item.publicVariant);
    setFrame(0);
  };

  const clearFilters = () => {
    setFilter("all");
    setQuery("");
  };

  const setQueue = (nextFilter: QueueFilter) => {
    setFilter(nextFilter);
    setMobileNavOpen(false);
  };

  const closeIntegrationHealth = () => {
    setShowIntegrationHealth(false);
    integrationHealthButtonRef.current?.focus();
  };

  const closeMediaLab = useCallback(() => {
    setShowMediaLab(false);
    mediaLabButtonRef.current?.focus();
    refreshTourLibrary();
  }, [refreshTourLibrary]);

  return (
    <div className="studio-shell">
      <a className="skip-link" href="#main-content">Skip to tours</a>
      <aside id="dealer-navigation" className="sidebar" data-open={mobileNavOpen || undefined}>
        <div className="brand-lockup">
          <span className="brand-mark"><span /></span>
          <div><strong>AVIRASPHERE</strong><small>Dealer Studio</small></div>
        </div>

        <div className="tenant-switcher">
          <span className="tenant-monogram">DM</span>
          <span><strong>Dykes Motors</strong><small>Synthetic pilot</small></span>
          <span className="tenant-chevron" aria-hidden="true">⌄</span>
        </div>

        <nav aria-label="Dealer workspace">
          <p className="nav-heading">Workspace</p>
          <ul className="sidebar-nav">
            {navigation.map((item) => (
              <li key={item.label}>
                <button type="button" data-active={filter === item.filter || undefined} onClick={() => setQueue(item.filter)}>
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                  {item.count !== undefined && <small>{item.count}</small>}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <nav className="sidebar-secondary" aria-label="Platform information">
          <p className="nav-heading">System</p>
          <ul className="sidebar-nav">
            <li><button type="button" disabled={refreshStatus === "refreshing"} onClick={() => { setMobileNavOpen(false); onRefresh(); }}><Icon name="pulse" /><span>{refreshLabel}</span><small>{refreshStatus === "refreshing" ? "…" : refreshStatus === "failed" ? "!" : refreshStatus === "succeeded" ? "✓" : "↻"}</small></button></li>
            <li><button ref={integrationHealthButtonRef} type="button" onClick={() => setShowIntegrationHealth(true)}><Icon name="warning" /><span>Integration health</span><small>{integrationAlertCount}</small></button></li>
            <li><button type="button" onClick={() => setQueue("live")}><Icon name="external" /><span>Live experiences</span><small>{countQueue(inventory, "live")}</small></button></li>
          </ul>
        </nav>

        <div className="sidebar-footer">
          <span className="operator-avatar">AM</span>
          <span><strong>Pilot operator</strong><small>Approval required</small></span>
          <span className="online-dot" title="Local prototype online" />
        </div>
      </aside>

      {mobileNavOpen && <button type="button" className="sidebar-scrim" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}

      <div className="studio-main">
        <header className="studio-topbar">
          <button
            ref={mobileMenuButtonRef}
            type="button"
            className="mobile-menu icon-button"
            aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"}
            aria-controls="dealer-navigation"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((open) => !open)}
          ><Icon name="menu" /></button>
          <label className="global-search">
            <Icon name="search" />
            <span className="sr-only">Search inventory</span>
            <input value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Search stock, VIN, vehicle, or assignee" />
            <kbd>⌘ K</kbd>
          </label>
          <div className="topbar-status">
            <button
              type="button"
              className="shadow-refresh-button"
              data-status={refreshStatus}
              disabled={refreshStatus === "refreshing"}
              aria-label={`${refreshLabel}. Read-only operation.`}
              onClick={onRefresh}
            >
              <Icon name="pulse" /> {refreshLabel}
            </button>
            <span className="pipeline-status" data-status={reconciliationStatus}>
              <span /> {sourceMode === "shadow-api" ? "Shadow API" : "Fixture source"} · {reconciliationStatus}
            </span>
            <span className="synthetic-badge"><Icon name="spark" /> Synthetic only</span>
          </div>
        </header>

        <main id="main-content" className="studio-content">
          <section className="page-heading">
            <div>
              <p className="eyebrow">Dykes Motors · virtual tours</p>
              <h1>My Tours</h1>
              <p>Create, edit, view, and share immersive vehicle tours from one visual library.</p>
            </div>
            <button ref={mediaLabButtonRef} type="button" className="button button--primary" onClick={() => setShowMediaLab(true)}>
              <Icon name="plus" /> New Tour
            </button>
          </section>

          <section className="tour-library" aria-labelledby="tour-library-title">
            <header>
              <div><h2 id="tour-library-title">All tours</h2><span>{publishedTours.length} published</span></div>
              <label><Icon name="search" /><span className="sr-only">Search tours</span><input value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Search tours" /></label>
            </header>
            {tourLibraryState === "loading" && <div className="tour-library__state"><Icon name="pulse" /><strong>Loading your tours…</strong></div>}
            {tourLibraryState === "failed" && <div className="tour-library__state" data-tone="error"><Icon name="warning" /><strong>Tour library could not load</strong><button type="button" className="button button--quiet" onClick={() => { refreshTourLibrary(); }}>Retry</button></div>}
            {tourLibraryState === "ready" && publishedTours.length === 0 && <div className="tour-library__empty"><span><Icon name="panorama" /></span><h2>Create your first tour</h2><p>Start with a stitched 2:1 panorama exported from your Insta360 camera.</p><button type="button" className="button button--primary" onClick={() => setShowMediaLab(true)}><Icon name="plus" /> New Tour</button></div>}
            {tourLibraryState === "ready" && publishedTours.length > 0 && <div className="tour-library__grid">{publishedTours.filter((tour) => `${tour.title} ${tour.stockNumber}`.toLowerCase().includes(query.toLowerCase())).map((tour) => <article key={tour.id}>
              <a className="tour-library__image" href={tour.shareUrl} target="_blank" rel="noreferrer"><img src={tour.previewUrl} alt="" /><span>360°</span></a>
              <div className="tour-library__meta"><strong>{tour.title}</strong><small>{tour.stockNumber} · {new Date(tour.createdAt).toLocaleDateString()}</small></div>
              <div className="tour-library__actions"><a href={tour.shareUrl} target="_blank" rel="noreferrer"><Icon name="eye" /> View</a><button type="button" onClick={() => { const match = inventory.find((item) => item.id === tour.inventoryItemId); if (match) selectItem(match); setShowMediaLab(true); }}><Icon name="image" /> Edit</button><button type="button" onClick={() => void navigator.clipboard.writeText(tour.shareUrl)}><Icon name="external" /> Share</button></div>
            </article>)}</div>}
          </section>

          <section className="shadow-banner" aria-label="Pilot safety status">
            <span className="shadow-banner__icon"><Icon name="spark" /></span>
            <div aria-live="polite">
              <strong>Shadow workspace</strong>
              <span>
                All inventory, vehicle art, progress, and revisions are synthetic. The {sourceMode === "shadow-api" ? "local read API" : "fixture source"} reports reconciliation as {reconciliationStatus}; no production write path is connected.
                {refreshStatus === "refreshing" && " A new read-only snapshot is being verified."}
                {refreshStatus === "succeeded" && " The last safe refresh completed."}
                {refreshStatus === "failed" && " The last refresh failed, so the previous verified snapshot remains visible."}
              </span>
            </div>
            <span className="shadow-banner__status"><span /> Safe to explore</span>
          </section>

          <section className="summary-grid" aria-label="Inventory queue summary">
            <article><span>Active inventory</span><strong>{inventory.filter((item) => !["sold", "archived"].includes(item.state)).length}</strong><small>{inventory.length} synthetic fixtures total</small></article>
            <article><span>In motion</span><strong>{countQueue(inventory, "in_progress")}</strong><small>Upload or processing</small></article>
            <article><span>Needs review</span><strong>{countQueue(inventory, "review")}</strong><small>Operator decision</small></article>
            <article><span>Ready to release</span><strong>{countQueue(inventory, "ready")}</strong><small>Machine gates passed</small></article>
            <article data-tone="mint"><span>Live revisions</span><strong>{countQueue(inventory, "live")}</strong><small>Viewer available</small></article>
            <article data-tone="alert"><span>Blocked</span><strong>{countQueue(inventory, "issues")}</strong><small>Action required</small></article>
          </section>

          <section className="queue-toolbar" aria-label="Inventory filters">
            <div className="queue-tabs" role="group" aria-label="Workflow queue">
              {filterLabels.map((item) => (
                <button type="button" key={item.value} aria-pressed={filter === item.value} onClick={() => setQueue(item.value)}>
                  {item.label}
                  <span>{countQueue(inventory, item.value)}</span>
                </button>
              ))}
            </div>
            <p aria-live="polite">Showing <strong>{filteredItems.length}</strong> of {inventory.length}</p>
          </section>

          <div className="workspace-grid">
            <section className="inventory-card" aria-labelledby="inventory-heading">
              <header className="card-heading">
                <div><p className="eyebrow">Operational queue</p><h2 id="inventory-heading">Inventory workflow</h2></div>
                <span>Sorted by next action</span>
              </header>
              <InventoryTable items={filteredItems} selectedId={selectedId} onSelect={selectItem} onClearFilters={clearFilters} />
            </section>

            <ReviewPanel
              item={selectedItem}
              manifest={selectedManifest}
              frame={frame}
              variant={variant}
              onFrameChange={setFrame}
              onVariantChange={setVariant}
              onPreview={() => onPreview(selectedItem)}
            />
          </div>
        </main>
      </div>

      {showIntegrationHealth && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => event.target === event.currentTarget && closeIntegrationHealth()}
        >
          <section
            className="readiness-modal integration-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="integration-health-title"
            aria-describedby="integration-health-description"
          >
            <header>
              <div>
                <p className="eyebrow">Read-only source boundary</p>
                <h2 id="integration-health-title">Integration health</h2>
              </div>
              <button
                ref={integrationCloseButtonRef}
                type="button"
                className="icon-button"
                aria-label="Close integration health"
                onClick={closeIntegrationHealth}
              >
                <Icon name="close" />
              </button>
            </header>

            <div className="integration-modal__body">
              <div className="integration-status-row">
                <span className="pipeline-status" data-status={reconciliation.status}>
                  <span /> {reconciliation.status}
                </span>
                <span>{sourceMode === "shadow-api" ? "Local shadow API" : "Fixture source"}</span>
              </div>
              <p id="integration-health-description">
                This report explains imported source evidence. It cannot repair inventory, change workflow state, or write back to a dealer system.
              </p>

              <dl className="integration-overview">
                <div><dt>Records</dt><dd>{reconciliation.recordCount}</dd></div>
                <div><dt>Stale</dt><dd>{reconciliation.staleCount}</dd></div>
                <div><dt>Conflicts</dt><dd>{reconciliation.conflictCount}</dd></div>
                <div><dt>Blockers</dt><dd>{reconciliation.issues.filter((issue) => issue.severity === "blocker").length}</dd></div>
              </dl>

              <section className="integration-run" aria-labelledby="integration-run-title">
                <div className="integration-run__heading">
                  <div>
                    <span>Read-only adapter evidence</span>
                    <h3 id="integration-run-title">Latest ingestion attempt</h3>
                  </div>
                  <span className="pipeline-status" data-status={latestRunTone}>
                    <span /> {latestIngestionRun === null ? "not observed" : ingestionOutcomeLabels[latestIngestionRun.outcome]}
                  </span>
                </div>
                {latestIngestionRun === null ? (
                  <p className="quiet-message">No completed ingestion attempt has been recorded for this synthetic tenant.</p>
                ) : (
                  <>
                    <dl className="integration-run__facts">
                      <div><dt>Adapter</dt><dd>{latestIngestionRun.adapterId}</dd></div>
                      <div><dt>Records</dt><dd>{latestIngestionRun.recordCount ?? "Not retained"}</dd></div>
                      <div><dt>Issues</dt><dd>{latestIngestionRun.issueCount ?? "Not retained"}</dd></div>
                    </dl>
                    <p className="integration-run__meta">
                      <strong>{latestIngestionRun.sourceId}</strong>
                      <span>{latestIngestionRun.occurredAt}</span>
                      <code>{latestIngestionRun.sourceCursor ?? "Cursor not retained"}</code>
                    </p>
                    {latestIngestionRun.errorCode !== null && (
                      <p className="integration-run__classification">
                        <strong>Classification:</strong> {ingestionErrorLabels[latestIngestionRun.errorCode]}
                      </p>
                    )}
                    <small className="integration-run__privacy">
                      Categorical outcome only. Raw upstream exceptions and rejected payloads are not retained.
                    </small>
                  </>
                )}
              </section>

              <div className="integration-source">
                <span>Observed source</span>
                <strong>{reconciliation.sourceId}</strong>
                <small>{reconciliation.observedAt} · cursor {reconciliation.sourceCursor}</small>
              </div>

              <section className="integration-issues" aria-labelledby="integration-issues-title">
                <div className="section-heading-row">
                  <div>
                    <p className="eyebrow">Reconciliation evidence</p>
                    <h3 id="integration-issues-title">Observed issues</h3>
                  </div>
                  <span>{reconciliation.issues.length} total</span>
                </div>
                {reconciliation.issues.length > 0 ? (
                  <ul>
                    {reconciliation.issues.map((issue, index) => (
                      <li key={`${issue.code}-${issue.itemIds.join("-")}-${index}`} data-severity={issue.severity}>
                        <span className="finding-icon" data-severity={issue.severity === "blocker" ? "blocker" : "notice"}>
                          <Icon name="warning" />
                        </span>
                        <span>
                          <strong>{reconciliationIssueLabels[issue.code]}</strong>
                          <small>{issue.detail}</small>
                          <code>{issue.itemIds.join(", ")}</code>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="quiet-message">No source reconciliation issues were observed.</p>
                )}
              </section>
            </div>

            <footer>
              <span>Observation only · writes disabled</span>
              <button type="button" className="button button--secondary" onClick={closeIntegrationHealth}>Close report</button>
            </footer>
          </section>
        </div>
      )}
      {showMediaLab && <MediaLab item={selectedItem} onClose={closeMediaLab} />}
    </div>
  );
}
