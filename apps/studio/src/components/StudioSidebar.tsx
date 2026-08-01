import type { StudioSession } from "../data/mediaApi";
import { Icon, type IconName } from "./Icon";

interface StudioSidebarProps {
  readonly session: StudioSession;
  readonly usesSso: boolean;
  readonly onCreate: () => void;
  readonly onOpenAccess: () => void;
  readonly onSignOut: () => void;
}

const workspaceLinks: readonly { readonly href: string; readonly label: string; readonly icon: IconName }[] = [
  { href: "#overview", label: "Home", icon: "grid" },
  { href: "#tours", label: "My Tours", icon: "panorama" },
  { href: "#create", label: "Create", icon: "plus" },
] as const;

const discoveryLinks: readonly { readonly label: string; readonly icon: IconName }[] = [
  { label: "Marketplace", icon: "spark" },
  { label: "Getting Started", icon: "check" },
  { label: "Explore", icon: "compass" },
  { label: "Community", icon: "share" },
  { label: "Jobs", icon: "camera" },
  { label: "Public Profile", icon: "eye" },
  { label: "White-label URLs", icon: "link" },
] as const;

export function StudioSidebar({ session, usesSso, onCreate, onOpenAccess, onSignOut }: StudioSidebarProps) {
  const accountName = usesSso ? session.principal?.name || "Business Center" : "Avirasphere account";

  return (
    <aside className="studio-sidebar" aria-label="Studio sidebar">
      <a className="studio-brand studio-sidebar__brand" href="/" aria-label="Avirasphere Studio home"><span className="studio-brand__symbol"><span /></span><span><strong>AVIRASPHERE</strong><small>360 Studio</small></span></a>

      <button type="button" className="studio-sidebar__create" onClick={onCreate}><Icon name="plus" /> Create new</button>

      <nav className="studio-sidebar__nav" aria-label="Workspace navigation">
        <small>Workspace</small>
        {workspaceLinks.map((item) => <a href={item.href} key={item.label} aria-current={item.href === "#overview" ? "page" : undefined}><Icon name={item.icon} /><span>{item.label}</span></a>)}
      </nav>

      <section className="studio-sidebar__team" aria-labelledby="studio-team-title">
        <header><small id="studio-team-title">Your Studio</small><span>1</span></header>
        <a href="#tours"><span>{accountName.slice(0, 1).toUpperCase()}</span><span><strong>{accountName}</strong><small>{usesSso ? "Business Center workspace" : "Private workspace"}</small></span></a>
      </section>

      <nav className="studio-sidebar__nav studio-sidebar__nav--secondary" aria-label="Studio resources">
        {discoveryLinks.map((item) => <button type="button" key={item.label} title={`${item.label} is mapped for the next parity milestone`}><Icon name={item.icon} /><span>{item.label}</span>{item.label === "Getting Started" && <i>Soon</i>}</button>)}
      </nav>

      <div className="studio-sidebar__footer">
        <button type="button"><Icon name="info" /> Help & support</button>
        <button type="button" onClick={usesSso ? onSignOut : onOpenAccess}><Icon name="settings" /><span><strong>{accountName}</strong><small>{usesSso ? "Sign out" : "Studio access"}</small></span></button>
      </div>
    </aside>
  );
}
