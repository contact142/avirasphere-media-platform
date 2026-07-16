import { useEffect, useState } from "react";
import { DealerStudio } from "./components/DealerStudio";
import { PublicViewer } from "./components/PublicViewer";
import {
  createInventorySource,
  type InventoryData,
  type InventorySource,
} from "./data/inventorySource";

function currentPath() {
  return window.location.pathname;
}

const defaultInventorySource = createInventorySource();

export interface AppProps {
  readonly inventorySource?: InventorySource;
}

export function App({ inventorySource = defaultInventorySource }: AppProps) {
  const [path, setPath] = useState(currentPath);
  const [inventoryData, setInventoryData] = useState<InventoryData | null>(inventorySource.initialData);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshStatus, setRefreshStatus] = useState<"idle" | "refreshing" | "succeeded" | "failed">("idle");
  const [previewItemId, setPreviewItemId] = useState(inventorySource.initialData?.items[0]?.id ?? "");

  useEffect(() => {
    const onPopState = () => setPath(currentPath());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    let active = true;
    setLoadFailed(false);
    setRefreshStatus("idle");
    inventorySource.load().then(
      (nextData) => {
        if (!active) return;
        setInventoryData(nextData);
        setPreviewItemId((current) =>
          nextData.items.some((item) => item.id === current) ? current : (nextData.items[0]?.id ?? ""),
        );
      },
      () => {
        if (active) setLoadFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [inventorySource, reloadToken]);

  const refreshInventory = () => {
    if (refreshStatus === "refreshing") return;
    setRefreshStatus("refreshing");
    void inventorySource.refresh().then(
      (nextData) => {
        setInventoryData(nextData);
        setPreviewItemId((current) =>
          nextData.items.some((item) => item.id === current) ? current : (nextData.items[0]?.id ?? ""),
        );
        setRefreshStatus("succeeded");
      },
      () => {
        setRefreshStatus("failed");
      },
    );
  };

  const navigate = (nextPath: string) => {
    window.history.pushState({}, "", nextPath);
    setPath(nextPath);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  if (!inventoryData || inventoryData.items.length === 0) {
    return (
      <main className="data-boundary" aria-live="polite">
        <span className="brand-mark"><span /></span>
        <p className="eyebrow">Synthetic shadow boundary</p>
        <h1>{loadFailed ? "Shadow inventory is unavailable." : "Loading the read-only inventory snapshot."}</h1>
        <p>
          {loadFailed
            ? "No inventory was rendered because the response could not be verified. Production writes remain disabled."
            : "Dealer Studio will open after inventory, reconciliation, ingestion, and media-manifest evidence pass the read boundary."}
        </p>
        {loadFailed && (
          <button type="button" className="button button--primary" onClick={() => setReloadToken((value) => value + 1)}>
            Retry safe read
          </button>
        )}
      </main>
    );
  }

  if (path.startsWith("/viewer")) {
    const item = inventoryData.items.find((candidate) => candidate.id === previewItemId) ?? inventoryData.items[0];
    const manifest = inventoryData.mediaManifests.find(
      (candidate) => candidate.itemId === item.id,
    );
    if (!manifest) throw new Error("Verified media manifest is unavailable for the preview item");
    return <PublicViewer item={item} manifest={manifest} onBack={() => navigate("/")} />;
  }

  return (
    <DealerStudio
      inventory={inventoryData.items}
      mediaManifests={inventoryData.mediaManifests}
      sourceMode={inventoryData.mode}
      reconciliation={inventoryData.reconciliation}
      latestIngestionRun={inventoryData.latestIngestionRun}
      refreshStatus={refreshStatus}
      onRefresh={refreshInventory}
      onPreview={(item) => {
        setPreviewItemId(item.id);
        navigate("/viewer/synthetic");
      }}
    />
  );
}
