import { useEffect } from "react";
import { studioBrand } from "../config/branding";
import type { TourSceneKind } from "../data/mediaApi";
import { Icon, type IconName } from "./Icon";

export type ExperienceFormat = "virtual-tour" | "video-tour" | "photo-slideshow" | "vehicle-spin" | "product-spin";

export interface ExperienceOption {
  readonly id: ExperienceFormat;
  readonly label: string;
  readonly description: string;
  readonly icon: IconName;
  readonly sceneKind: TourSceneKind;
}

export const experienceOptions: readonly ExperienceOption[] = [
  {
    id: "virtual-tour",
    label: "Virtual Tour",
    description: "Build an immersive, connected 360° walkthrough.",
    icon: "panorama",
    sceneKind: "panorama",
  },
  {
    id: "video-tour",
    label: "Video Tour",
    description: "Turn a guided video into a polished experience.",
    icon: "video",
    sceneKind: "spin",
  },
  {
    id: "photo-slideshow",
    label: "Photo Slideshow",
    description: "Present still photography in a focused story.",
    icon: "image",
    sceneKind: "image",
  },
  {
    id: "vehicle-spin",
    label: "Vehicle Spin",
    description: "Create an interactive exterior walkaround.",
    icon: "car",
    sceneKind: "spin",
  },
  {
    id: "product-spin",
    label: "Product Spin",
    description: "Show every angle of a product in motion.",
    icon: "refresh",
    sceneKind: "spin",
  },
] as const;

interface CreateExperienceDialogProps {
  readonly onChoose: (option: ExperienceOption) => void;
  readonly onClose: () => void;
}

function FormatArtwork({ option }: { readonly option: ExperienceOption }) {
  return (
    <span className="experience-card__art" data-format={option.id} aria-hidden="true">
      <span className="experience-card__glow" />
      <span className="experience-card__frame"><Icon name={option.icon} /></span>
      <span className="experience-card__orbit"><i /><i /><i /></span>
      {option.id === "photo-slideshow" && <span className="experience-card__stack"><i /><i /><i /></span>}
      {(option.id === "vehicle-spin" || option.id === "product-spin") && <span className="experience-card__turntable" />}
      {option.id === "video-tour" && <span className="experience-card__play"><Icon name="video" /></span>}
    </span>
  );
}

export function CreateExperienceDialog({ onChoose, onClose }: CreateExperienceDialogProps) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div className="dialog-scrim create-experience-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="create-experience-dialog" role="dialog" aria-modal="true" aria-labelledby="create-experience-title" aria-describedby="create-experience-description">
        <button type="button" className="round-button create-experience-dialog__close" aria-label="Close creation menu" onClick={onClose}><Icon name="close" /></button>
        <header>
          <span className="create-experience-dialog__eyebrow"><Icon name="spark" /> {studioBrand.fullName}</span>
          <h2 id="create-experience-title">What will you create today?</h2>
          <p id="create-experience-description">Pick a format to get started — you can switch anytime.</p>
        </header>
        <div className="experience-grid">
          {experienceOptions.map((option) => (
            <button type="button" className="experience-card" data-format={option.id} key={option.id} onClick={() => onChoose(option)}>
              <FormatArtwork option={option} />
              <span className="experience-card__copy">
                <strong>{option.label}</strong>
                <small>{option.description}</small>
              </span>
              <span className="experience-card__arrow"><Icon name="arrow" /></span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
