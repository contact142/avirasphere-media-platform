import { useEffect, useState } from "react";
import { AccountPartner } from "./components/AccountPartner";
import { SharedPanorama } from "./components/SharedPanorama";
import { TourDashboard } from "./components/TourDashboard";
import { TourEditor } from "./components/TourEditor";
import { TourViewer } from "./components/TourViewer";
import { VendastaProductNavbar } from "./components/VendastaProductNavbar";
import { brandInitials, studioBrand } from "./config/branding";
import { getStudioSession, type StudioSession } from "./data/mediaApi";

function currentPath(): string {
  return window.location.pathname;
}

export interface AppProps {
  readonly inventorySource?: unknown;
}

export function App(_props: AppProps = {}) {
  const [path, setPath] = useState(currentPath);
  const [session, setSession] = useState<StudioSession>({ mode: "access-key", authenticated: false });

  useEffect(() => {
    const onPopState = () => setPath(currentPath());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const viewerMatch = path.match(/^\/tour\/([a-f0-9-]{36})$/);
  const publicViewer = Boolean(viewerMatch) && new URLSearchParams(window.location.search).get("preview") !== "1";
  const legacyMatch = path.match(/^\/pano\/([a-f0-9-]{36})$/);

  useEffect(() => {
    if (publicViewer || legacyMatch) return;
    let active = true;
    const search = new URLSearchParams(window.location.search);
    const accountId = search.get("accountId") ?? search.get("account_id") ?? "";
    const returnTo = `${window.location.pathname}${window.location.search}`;
    void getStudioSession(accountId, returnTo).then((next) => {
      if (active) setSession(next);
    });
    return () => {
      active = false;
    };
  }, [path, publicViewer, Boolean(legacyMatch)]);

  const navigate = (nextPath: string) => {
    window.history.pushState({}, "", nextPath);
    setPath(nextPath.split("?", 1)[0]);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  if (legacyMatch) return <SharedPanorama panoramaId={legacyMatch[1]} onBack={() => navigate("/")} />;

  if (viewerMatch && publicViewer) {
    return <TourViewer tourId={viewerMatch[1]} preview={false} onBack={() => navigate("/")} />;
  }

  if (session.mode === "oidc" && !session.authenticated) {
    return (
      <main className="studio-boundary">
        <span aria-hidden="true">{brandInitials().slice(0, 1)}</span>
        <h1>Open Studio from Business Center</h1>
        <p>This {studioBrand.productName} workspace is linked to a client account in the <a href={studioBrand.commandCenterUrl}>configured command center</a>.</p>
        {session.loginUrl
          ? <a className="primary-action" href={session.loginUrl}>Continue with Business Center</a>
          : <p role="alert">Choose the client’s 360 Studio project in Business Center to continue.</p>}
      </main>
    );
  }

  const editorMatch = path.match(/^\/studio\/([a-f0-9-]{36})$/);
  const partnerMatch = path === "/partner" || path.startsWith("/partner/");
  let content;
  if (partnerMatch) {
    content = <AccountPartner session={session} onBack={() => navigate("/")} />;
  } else if (editorMatch) {
    content = <TourEditor session={session} tourId={editorMatch[1]} onBack={() => navigate("/")} onPreview={(id) => navigate(`/tour/${id}?preview=1`)} />;
  } else if (viewerMatch) {
    const preview = new URLSearchParams(window.location.search).get("preview") === "1";
    content = <TourViewer tourId={viewerMatch[1]} preview={preview} onBack={() => preview ? navigate(`/studio/${viewerMatch[1]}`) : navigate("/")} />;
  } else {
    content = <TourDashboard session={session} onEdit={(id) => navigate(`/studio/${id}`)} onView={(id, preview) => navigate(`/tour/${id}${preview ? "?preview=1" : ""}`)} />;
  }

  return (
    <>
      <VendastaProductNavbar navigation={session.navigation} />
      <div className="studio-product-root">{content}</div>
    </>
  );
}
