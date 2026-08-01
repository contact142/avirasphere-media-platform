import { studioBrand } from "../config/branding";
import type { StudioSession } from "../data/mediaApi";
import { Icon, type IconName } from "./Icon";
import type { StudioControlId } from "./StudioControlDialog";

interface StudioSidebarProps {
  readonly session: StudioSession;
  readonly usesSso: boolean;
  readonly gettingStartedProgress: number;
  readonly onOpenControl: (control: StudioControlId) => void;
  readonly onOpenAccess: () => void;
}

interface SidebarControl {
  readonly id: StudioControlId;
  readonly label: string;
  readonly icon: IconName;
  readonly badge?: "new";
}

const communityControls: readonly SidebarControl[] = [
  { id: "explore", label: "Explore", icon: "compass", badge: "new" },
  { id: "forum", label: "Forum", icon: "info", badge: "new" },
  { id: "jobs", label: "Jobs", icon: "camera", badge: "new" },
  { id: "profile", label: "My Public Profile", icon: "eye" },
] as const;

const settingsControls: readonly SidebarControl[] = [
  { id: "white-label", label: "Manage WhiteLabel URLs", icon: "link" },
  { id: "billing", label: "Account & billing", icon: "settings" },
] as const;

export function StudioSidebar({ session, usesSso, gettingStartedProgress, onOpenControl, onOpenAccess }: StudioSidebarProps) {
  const accountName = usesSso ? session.principal?.name || "Business Center" : `${studioBrand.brandName} account`;

  const controlButton = (item: SidebarControl) => (
    <button type="button" key={item.id} onClick={() => onOpenControl(item.id)}><Icon name={item.icon} /><span>{item.label}</span>{item.badge && <i>NEW</i>}</button>
  );

  return (
    <aside className="studio-sidebar" aria-label="Studio sidebar">
      <a className="studio-brand studio-sidebar__brand" href="/" aria-label={`${studioBrand.fullName} home`}>{studioBrand.logoUrl ? <img className="studio-brand__logo" src={studioBrand.logoUrl} alt="" /> : <span className="studio-brand__symbol"><span /></span>}<span><strong>{studioBrand.wordmark}</strong><small>{studioBrand.productName}</small></span></a>

      <nav className="studio-sidebar__nav" aria-label="Studio navigation">
        <small>Studio</small>
        <a href="#overview" aria-current="page"><Icon name="grid" /><span>Home</span></a>
        <button type="button" onClick={() => onOpenControl("teams")}><Icon name="share" /><span>Teams</span><Icon name="chevronDown" /></button>
      </nav>

      <section className="studio-sidebar__team" aria-label="Teams">
        <a href="#tours"><span>{accountName.slice(0, 1).toUpperCase()}</span><span><strong>{accountName}</strong><small>{usesSso ? "Business Center workspace" : "Private workspace"}</small></span></a>
        <button type="button" onClick={() => onOpenControl("teams")}>See all teams...</button>
      </section>

      <nav className="studio-sidebar__nav studio-sidebar__nav--features" aria-label="Studio tools">
        <button type="button" onClick={() => onOpenControl("marketplace")}><Icon name="spark" /><span>Marketplace</span><i>NEW</i></button>
        <button type="button" onClick={() => onOpenControl("getting-started")}><Icon name="video" /><span>Getting started</span><i>{Math.min(5, gettingStartedProgress)}/5</i></button>
      </nav>

      <nav className="studio-sidebar__nav studio-sidebar__nav--secondary" aria-label="Community">
        <small>Community</small>
        {communityControls.map(controlButton)}
      </nav>

      <nav className="studio-sidebar__nav studio-sidebar__nav--secondary" aria-label="Settings">
        <small>Settings</small>
        {settingsControls.map(controlButton)}
      </nav>

      <div className="studio-sidebar__footer">
        <button type="button" onClick={() => onOpenControl("refer")}><Icon name="share" /><span><strong>Refer & earn</strong><small>Share your link →</small></span></button>
        <button type="button" onClick={() => onOpenControl("language")}><Icon name="compass" /><span>English</span></button>
        <button type="button" onClick={() => onOpenControl("help")}><Icon name="info" /><span>Help and FAQs</span></button>
        <button type="button" onClick={() => onOpenControl("tips")}><Icon name="spark" /><span>Tips and Tricks</span></button>
        {!usesSso && <button type="button" onClick={onOpenAccess}><Icon name="lock" /><span>Studio access</span></button>}
      </div>
    </aside>
  );
}
