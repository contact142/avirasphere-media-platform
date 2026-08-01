import { useEffect } from "react";
import { studioBrand } from "../config/branding";
import type { StudioAnalytics, StudioSession, TourRecord } from "../data/mediaApi";
import { Icon, type IconName } from "./Icon";

export type StudioControlId =
  | "teams"
  | "marketplace"
  | "getting-started"
  | "explore"
  | "forum"
  | "jobs"
  | "profile"
  | "white-label"
  | "billing"
  | "refer"
  | "language"
  | "help"
  | "tips"
  | "notifications"
  | "tour-flash"
  | "reports"
  | "ai-skybox"
  | "floorplan"
  | "demo";

interface StudioControlDialogProps {
  readonly control: StudioControlId;
  readonly session: StudioSession;
  readonly tours: readonly TourRecord[];
  readonly analytics: StudioAnalytics;
  readonly onClose: () => void;
  readonly onCreate: () => void;
  readonly onSignOut: () => void;
}

interface ControlCopy {
  readonly eyebrow: string;
  readonly title: string;
  readonly description: string;
  readonly icon: IconName;
  readonly points: readonly string[];
  readonly action?: "create" | "sign-out";
  readonly actionLabel?: string;
}

const copy: Record<StudioControlId, ControlCopy> = {
  teams: {
    eyebrow: "Studio",
    title: "Teams",
    description: "Switch workspaces without mixing client media or permissions.",
    icon: "share",
    points: ["The current Business Center account is the active team.", "Tour data stays isolated to that account.", "Additional teams will appear here when they are connected."],
  },
  marketplace: {
    eyebrow: "Studio apps",
    title: "Marketplace",
    description: "Extend a tour with publishing, presentation, and lead-generation tools.",
    icon: "spark",
    points: ["Google Street View publishing is connected.", "Hosted, MLS-safe sharing, analytics, and lead capture are connected.", "Floorplans and AI media show account readiness before activation."],
    action: "create",
    actionLabel: "Create an experience",
  },
  "getting-started": {
    eyebrow: "Onboarding",
    title: "Getting started",
    description: "A practical checklist built from the work that actually exists in this Studio.",
    icon: "check",
    points: ["Open your Studio workspace", "Create your first tour", "Add a scene", "Publish a hosted revision", "Publish an eligible tour to Google Street View"],
    action: "create",
    actionLabel: "Start creating",
  },
  explore: {
    eyebrow: "Community",
    title: "Explore",
    description: "Discover public immersive work while keeping private client media out of community views.",
    icon: "compass",
    points: ["Only intentionally public tours can appear here.", "Private and draft tours are never included.", "Community discovery is ready for a future public catalog."],
  },
  forum: {
    eyebrow: "Community",
    title: "Forum",
    description: "A place for capture advice, publishing help, and production workflows.",
    icon: "info",
    points: ["Capture and stitching guidance", "Studio workflow questions", "Google Street View publishing help"],
  },
  jobs: {
    eyebrow: "Community",
    title: "Jobs",
    description: "Match immersive-media projects with trained operators and production teams.",
    icon: "camera",
    points: ["No public job posts are connected to this account yet.", "Team access remains managed through Business Center."],
  },
  profile: {
    eyebrow: "Community",
    title: "My Public Profile",
    description: "Control what customers can see without exposing private Studio projects.",
    icon: "eye",
    points: ["Public profile publishing is not enabled for this account.", "Published tour share links continue to work independently."],
  },
  "white-label": {
    eyebrow: "Settings",
    title: "Manage WhiteLabel URLs",
    description: "Use branded hosted and embed links for published experiences.",
    icon: "link",
    points: ["Hosted share URLs are generated on publish.", "MLS-safe unbranded links are available from Share.", "Custom domains require a verified DNS connection."],
  },
  billing: {
    eyebrow: "Settings",
    title: "Account & billing",
    description: "Review how this Studio workspace is provisioned and managed.",
    icon: "settings",
    points: ["Business Center controls the active account and subscription.", "Studio does not collect payment details in this view.", "Client billing features remain off until an account owner enables them."],
    action: "sign-out",
    actionLabel: "Sign out of Studio",
  },
  refer: {
    eyebrow: "Referrals",
    title: "Refer & earn",
    description: "Referral rewards are not active for this account yet.",
    icon: "share",
    points: ["No referral code has been issued.", "A public program can be connected here without changing tour access."],
  },
  language: {
    eyebrow: "Preferences",
    title: "Language",
    description: "English is the active Studio language.",
    icon: "compass",
    points: ["English", "Tour titles and customer-facing copy remain exactly as entered."],
  },
  help: {
    eyebrow: "Support",
    title: "Help and FAQs",
    description: "Quick answers for the controls used most often in Studio.",
    icon: "info",
    points: ["Add Scenes accepts 360 panoramas, vehicle video, and supporting images.", "Publish creates an immutable hosted revision.", "Share provides direct, embed, and MLS-safe links."],
  },
  tips: {
    eyebrow: "Support",
    title: "Tips and Tricks",
    description: "Small production habits that improve every immersive experience.",
    icon: "spark",
    points: ["Keep the camera level and near eye height.", "Use Fast Rename before adding scene links.", "Set the initial view, preview, and then publish."],
  },
  notifications: {
    eyebrow: "Updates",
    title: "Notifications",
    description: "There are no unread Studio notifications.",
    icon: "info",
    points: ["Upload, save, and publishing feedback appears in context.", "Account-wide notifications will appear here when available."],
  },
  "tour-flash": {
    eyebrow: "New feature",
    title: "Tour Flash",
    description: "Start from a video-tour format and turn a guided capture into a polished interactive experience.",
    icon: "video",
    points: ["Upload MP4 or MOV capture.", "Studio preserves the source media.", "Preview the interactive result before publishing."],
    action: "create",
    actionLabel: "Create a video tour",
  },
  reports: {
    eyebrow: "Analytics",
    title: "Reports",
    description: "Review real public-view activity recorded by the hosted tour viewer.",
    icon: "pulse",
    points: ["Total reach counts public tour-view sessions.", "Monthly views reset by UTC calendar month.", "Per-tour analytics are retained in account-scoped server storage."],
  },
  "ai-skybox": {
    eyebrow: "Create",
    title: "AI Skybox",
    description: "Prompt-based skybox generation is visible but not enabled for this account.",
    icon: "spark",
    points: ["No generation credits will be consumed.", "You can create a standard 360° tour now."],
    action: "create",
    actionLabel: "Create a virtual tour",
  },
  floorplan: {
    eyebrow: "Create",
    title: "Floorplan",
    description: "Floorplan import and scene pinning are mapped for the next connected app milestone.",
    icon: "grid",
    points: ["Existing tour scenes remain unchanged.", "No unsupported file will be accepted or silently discarded."],
  },
  demo: {
    eyebrow: "Create",
    title: "Play with a Demo Tour",
    description: "This workspace has no seeded demo data, so Studio will not place fake projects in the client account.",
    icon: "eye",
    points: ["Create a private tour to try every live editor control.", "Nothing is public until you publish."],
    action: "create",
    actionLabel: "Create a private tour",
  },
};

export function StudioControlDialog({ control, session, tours, analytics, onClose, onCreate, onSignOut }: StudioControlDialogProps) {
  const content = copy[control];
  const published = tours.filter((tour) => tour.status === "published").length;
  const scenes = tours.reduce((total, tour) => total + tour.scenes.length, 0);
  const onGoogle = tours.filter((tour) => Boolean(tour.googlePublication)).length;
  const accountName = session.authenticated ? session.principal?.name || "Business Center" : `${studioBrand.brandName} account`;

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const runAction = () => {
    onClose();
    if (content.action === "create") onCreate();
    if (content.action === "sign-out") onSignOut();
  };

  return (
    <div className="dialog-scrim studio-control-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="studio-control-dialog" data-control={control} role="dialog" aria-modal="true" aria-labelledby="studio-control-title">
        <header>
          <span><Icon name={content.icon} /></span>
          <div><small>{content.eyebrow}</small><h2 id="studio-control-title">{content.title}</h2></div>
          <button type="button" className="round-button" aria-label={`Close ${content.title}`} onClick={onClose}><Icon name="close" /></button>
        </header>
        <div className="studio-control-dialog__body">
          <p>{content.description}</p>
          {(control === "teams" || control === "billing") && <article className="studio-control-account"><span>{accountName.slice(0, 1).toUpperCase()}</span><div><strong>{accountName}</strong><small>{session.authenticated ? "Business Center workspace" : "Private Studio workspace"}</small></div><i>Active</i></article>}
          {control === "reports" ? <>
            <dl className="studio-report-summary"><div><dt>Total reach</dt><dd>{analytics.totalViews.toLocaleString()}</dd></div><div><dt>Views this month</dt><dd>{analytics.viewsThisMonth.toLocaleString()}</dd></div><div><dt>Published tours</dt><dd>{published}</dd></div></dl>
            <ul>{content.points.map((point) => <li key={point}><Icon name="check" /><span>{point}</span></li>)}</ul>
          </> : control === "getting-started" ? (
            <ol className="studio-checklist">
              {content.points.map((point, index) => {
                const complete = [true, tours.length > 0, scenes > 0, published > 0, onGoogle > 0][index];
                return <li key={point} data-complete={complete || undefined}><span><Icon name={complete ? "check" : "plus"} /></span><strong>{point}</strong></li>;
              })}
            </ol>
          ) : <ul>{content.points.map((point) => <li key={point}><Icon name="check" /><span>{point}</span></li>)}</ul>}
        </div>
        <footer><button type="button" className="secondary-action" onClick={onClose}>Close</button>{content.action && <button type="button" className={content.action === "sign-out" ? "danger-action" : "primary-action"} onClick={runAction}>{content.actionLabel}</button>}</footer>
      </section>
    </div>
  );
}
