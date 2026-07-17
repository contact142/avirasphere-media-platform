import { useEffect, useState } from "react";
import { SharedPanorama } from "./components/SharedPanorama";
import { TourDashboard } from "./components/TourDashboard";
import { TourEditor } from "./components/TourEditor";
import { TourViewer } from "./components/TourViewer";

function currentPath(): string {
  return window.location.pathname;
}

export interface AppProps {
  readonly inventorySource?: unknown;
}

export function App(_props: AppProps = {}) {
  const [path, setPath] = useState(currentPath);

  useEffect(() => {
    const onPopState = () => setPath(currentPath());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = (nextPath: string) => {
    window.history.pushState({}, "", nextPath);
    setPath(nextPath.split("?", 1)[0]);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const legacyMatch = path.match(/^\/pano\/([a-f0-9-]{36})$/);
  if (legacyMatch) return <SharedPanorama panoramaId={legacyMatch[1]} onBack={() => navigate("/")} />;

  const editorMatch = path.match(/^\/studio\/([a-f0-9-]{36})$/);
  if (editorMatch) return <TourEditor tourId={editorMatch[1]} onBack={() => navigate("/")} onPreview={(id) => navigate(`/tour/${id}?preview=1`)} />;

  const viewerMatch = path.match(/^\/tour\/([a-f0-9-]{36})$/);
  if (viewerMatch) {
    const preview = new URLSearchParams(window.location.search).get("preview") === "1";
    return <TourViewer tourId={viewerMatch[1]} preview={preview} onBack={() => preview ? navigate(`/studio/${viewerMatch[1]}`) : navigate("/")} />;
  }

  return <TourDashboard onEdit={(id) => navigate(`/studio/${id}`)} onView={(id, preview) => navigate(`/tour/${id}${preview ? "?preview=1" : ""}`)} />;
}
