import type { TourRecord } from "../data/mediaApi";
import { experienceOptions, type ExperienceOption } from "./CreateExperienceDialog";
import { Icon } from "./Icon";

interface StudioOverviewProps {
  readonly tours: readonly TourRecord[];
  readonly onCreate: (option?: ExperienceOption) => void;
}

export function StudioOverview({ tours, onCreate }: StudioOverviewProps) {
  const published = tours.filter((tour) => tour.status === "published").length;
  const scenes = tours.reduce((total, tour) => total + tour.scenes.length, 0);
  const onGoogle = tours.filter((tour) => Boolean(tour.googlePublication)).length;
  const metrics = [
    { label: "Total projects", value: tours.length, detail: "Across your Studio", icon: "grid" as const },
    { label: "Published", value: published, detail: `${tours.length - published} still in draft`, icon: "release" as const },
    { label: "Media scenes", value: scenes, detail: "360°, spin, and still", icon: "panorama" as const },
    { label: "On Google", value: onGoogle, detail: "Street View projects", icon: "compass" as const },
  ];

  return (
    <>
      <section className="studio-overview" id="overview" aria-labelledby="overview-title">
        <header>
          <div><span>Studio overview</span><h1 id="overview-title">Bring every space and product to life.</h1><p>Build, manage, publish, and share immersive experiences from one workspace.</p></div>
          <button type="button" className="primary-action primary-action--large" onClick={() => onCreate()}><Icon name="plus" /> Create</button>
        </header>
        <div className="studio-metrics">
          {metrics.map((metric) => <article key={metric.label}><span><Icon name={metric.icon} /></span><div><small>{metric.label}</small><strong>{metric.value}</strong><p>{metric.detail}</p></div></article>)}
        </div>
      </section>

      <section className="studio-launchpad" id="create" aria-labelledby="create-title">
        <header><div><span>Start creating</span><h2 id="create-title">What do you want to make?</h2></div><button type="button" onClick={() => onCreate()}>View all formats <Icon name="arrow" /></button></header>
        <div>
          {experienceOptions.map((option) => (
            <button type="button" className="launch-card" data-format={option.id} key={option.id} onClick={() => onCreate(option)}>
              <span><Icon name={option.icon} /></span>
              <strong>{option.label}</strong>
              <small>{option.description}</small>
              <i><Icon name="arrow" /></i>
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
