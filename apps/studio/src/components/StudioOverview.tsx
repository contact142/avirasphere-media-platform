import type { StudioAnalytics, TourRecord } from "../data/mediaApi";
import { experienceOptions, type ExperienceOption } from "./CreateExperienceDialog";
import { Icon, type IconName } from "./Icon";
import type { StudioControlId } from "./StudioControlDialog";

interface StudioOverviewProps {
  readonly tours: readonly TourRecord[];
  readonly analytics: StudioAnalytics;
  readonly onCreate: (option?: ExperienceOption) => void;
  readonly onOpenControl: (control: StudioControlId) => void;
}

interface LaunchControl {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly actionLabel: string;
  readonly icon: IconName;
  readonly badge?: string;
  readonly option?: ExperienceOption;
  readonly control?: StudioControlId;
}

const virtualTour = experienceOptions.find((option) => option.id === "virtual-tour")!;
const productSpin = experienceOptions.find((option) => option.id === "product-spin")!;
const vehicleSpin = experienceOptions.find((option) => option.id === "vehicle-spin")!;

const launchControls: readonly LaunchControl[] = [
  { id: "post-360", label: "Post a 360 Photo", description: "Publish and share a single 360° scene.", actionLabel: "Start free →", icon: "panorama", badge: "FREE", option: { ...virtualTour, label: "360 Photo", description: "Publish a focused single-scene 360° experience." } },
  { id: "virtual-tour", label: "Virtual Tour", description: "Build a connected, multi-scene 360° walkthrough.", actionLabel: "Create tour →", icon: "compass", badge: "POPULAR", option: virtualTour },
  { id: "ai-skybox", label: "AI Skybox", description: "Generate a 360° environment from a prompt.", actionLabel: "Open studio →", icon: "spark", control: "ai-skybox" },
  { id: "product-spin", label: "Product Spin", description: "Create a 360° spin of any object.", actionLabel: "Create spin →", icon: "grid", option: productSpin },
  { id: "vehicle-spin", label: "Vehicle Spin", description: "Create an AI-centered auto spin.", actionLabel: "Create spin →", icon: "car", option: vehicleSpin },
  { id: "floorplan", label: "Floorplan", description: "Connect a schematic or 3D dollhouse.", actionLabel: "View readiness →", icon: "image", control: "floorplan" },
  { id: "demo-tour", label: "Play with a Demo Tour", description: "Explore the editor with a private project.", actionLabel: "Get started →", icon: "video", control: "demo" },
] as const;

export function StudioOverview({ analytics, onCreate, onOpenControl }: StudioOverviewProps) {

  return (
    <>
      <section className="studio-overview" id="overview" aria-label="Studio overview">
        <button type="button" className="overview-card overview-card--reach" onClick={() => onOpenControl("reports")}>
          <small>Total reach</small><strong>{analytics.totalViews.toLocaleString()}</strong><span>{analytics.totalViews === 1 ? "view" : "views"}</span><i aria-hidden="true"><b /><b /><b /></i>
        </button>
        <button type="button" className="overview-card" onClick={() => onOpenControl("reports")}>
          <small>Views this month</small><strong>{analytics.viewsThisMonth.toLocaleString()}</strong><span>from public tour viewers</span>
        </button>
        <button type="button" className="overview-card overview-card--explore" onClick={() => onOpenControl("explore")}>
          <span><Icon name="compass" /></span><strong>Explore Community</strong><small>Public immersive work →</small>
        </button>
        <button type="button" className="overview-card overview-card--billing" onClick={() => onOpenControl("billing")}>
          <small>Client billing</small><strong>Manage recurring revenue</strong><span>Review account readiness →</span>
        </button>
      </section>

      <section className="studio-launchpad" id="create" aria-labelledby="create-title">
        <header><h2 id="create-title">What will you create today?</h2></header>
        <div>
          {launchControls.map((item) => (
            <button type="button" className="launch-card" data-format={item.id} key={item.id} onClick={() => item.option ? onCreate(item.option) : item.control && onOpenControl(item.control)}>
              {item.badge && <em>{item.badge}</em>}
              <span><Icon name={item.icon} /></span>
              <strong>{item.label}</strong>
              <small>{item.description}</small>
              <i>{item.actionLabel}</i>
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
