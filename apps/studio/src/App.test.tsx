import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import type { MediaAssetKind, MediaRevisionManifest } from "@avirasphere/contracts";
import { App } from "./App";
import { PublicViewer } from "./components/PublicViewer";
import { LocalFixtureInventorySource } from "./data/inventorySource";

function failManifestAssets(
  manifest: MediaRevisionManifest,
  kinds: readonly MediaAssetKind[],
): MediaRevisionManifest {
  return {
    ...manifest,
    assets: manifest.assets.map((asset) =>
      kinds.includes(asset.kind)
        ? { ...asset, status: "failed", assetCount: 0, width: null, height: null }
        : asset,
    ),
  };
}

describe("Dealer Studio vertical slice", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/");
  });

  it("renders an explicitly synthetic inventory-first workspace", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: /every vehicle, one media truth/i })).toBeInTheDocument();
    expect(screen.getAllByText(/synthetic/i).length).toBeGreaterThan(1);
    expect(screen.getByRole("heading", { name: /inventory workflow/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /2026 cadillac escalade platinum/i })).toBeInTheDocument();
    const manifestCard = screen.getByRole("heading", { name: "Revision evidence" }).closest("section")!;
    expect(within(manifestCard).getByText("Processed frames")).toBeInTheDocument();
    expect(within(manifestCard).getByText("Poster fallback")).toBeInTheDocument();
    expect(within(manifestCard).getByText(/no storage locator/i)).toBeInTheDocument();
    expect(within(manifestCard).getAllByText("64 assets")).toHaveLength(2);
  });

  it("filters the operational table by stock number", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByPlaceholderText(/search stock, vin/i), "SYN-26004");
    const table = screen.getByRole("table");
    expect(within(table).getByText(/2026 toyota camry xse/i)).toBeInTheDocument();
    expect(screen.getByText(/showing/i).parentElement).toHaveTextContent("Showing 1 of 9");
  });

  it("keeps failed and source-conflicted inventory in the issues queue", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /issues\s*2/i }));
    const table = screen.getByRole("table");
    expect(within(table).getByText(/2025 toyota rav4 limited/i)).toBeInTheDocument();
    expect(within(table).getByText(/2025 volkswagen atlas sel premium/i)).toBeInTheDocument();
    expect(screen.getByText(/showing/i).parentElement).toHaveTextContent("Showing 2 of 9");
  });

  it("opens publish readiness without creating a live revision", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Review readiness" }));
    expect(screen.getByRole("dialog", { name: /publish readiness/i })).toBeInTheDocument();
    expect(screen.getByText(/ready for operator approval/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /publish unavailable in synthetic mode/i })).toBeDisabled();
  });

  it("does not render pending variants or expose a preview without ready fallback evidence", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /^2025 ford f-150 lariat/i }));
    await user.click(screen.getByRole("button", { name: "Processed" }));
    expect(screen.getByRole("heading", { name: "Processed derivative is not ready" })).toBeInTheDocument();
    expect(screen.getByText(/manifest evidence reports pending/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Shopper preview" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /^2025 jeep wrangler rubicon/i }));
    expect(screen.getByRole("heading", { name: "Original frame set is not ready" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Shopper preview" })).toBeDisabled();
  });

  it("selects gallery, poster, and unavailable viewer fallbacks from manifest status", async () => {
    const fixture = new LocalFixtureInventorySource().initialData!;
    const item = fixture.items.find((candidate) => candidate.id === "fixture-escalade")!;
    const manifest = fixture.mediaManifests.find((candidate) => candidate.itemId === item.id)!;
    const withoutSpin = failManifestAssets(manifest, ["processed_frame_set"]);
    const galleryView = render(<PublicViewer item={item} manifest={withoutSpin} onBack={() => undefined} />);

    expect(screen.getByRole("tab", { name: /360° exterior/i })).toBeDisabled();
    expect(screen.getByRole("tab", { name: /photos 6/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Gallery fallback in pilot")).toBeInTheDocument();
    galleryView.unmount();

    const posterOnly = failManifestAssets(withoutSpin, ["still_gallery"]);
    const posterView = render(<PublicViewer item={item} manifest={posterOnly} onBack={() => undefined} />);
    expect(screen.getByRole("heading", { name: "Static fallback ready" })).toBeInTheDocument();
    expect(screen.getByText("Poster fallback in pilot")).toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: "Vehicle media" })).not.toBeInTheDocument();
    posterView.unmount();

    const unavailable = failManifestAssets(posterOnly, ["poster"]);
    render(<PublicViewer item={item} manifest={unavailable} onBack={() => undefined} />);
    expect(screen.getByRole("heading", { name: "Vehicle media unavailable" })).toBeInTheDocument();
    expect(screen.getByText("Media unavailable in pilot")).toBeInTheDocument();
    expect(screen.getByText(/will not synthesize a successful delivery state/i)).toBeInTheDocument();
  });

  it("previews the shopper viewer while preserving inventory context", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /shopper preview/i }));
    expect(screen.getByLabelText(/dykes motors synthetic pilot/i)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /360° exterior/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /photos 6/i })).toBeEnabled();
    expect(screen.getByText("Manifest-linked fixture")).toBeInTheDocument();
    expect(screen.getByText("Immutable source evidence")).toBeInTheDocument();
    expect(screen.getByText(/no media storage locator/i)).toBeInTheDocument();
    expect(screen.getAllByText(/SYN-26001/).length).toBeGreaterThanOrEqual(2);
  });

  it("keeps the synthetic lead demo product-bound and focuses the form", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /shopper preview/i }));
    await user.click(screen.getByRole("button", { name: /request details/i }));

    expect(screen.getByRole("dialog", { name: /ask about SYN-26001/i })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
    expect(screen.getByText(/does not contact a CRM or dealership/i)).toBeInTheDocument();
  });

  it("closes mobile navigation with Escape and returns focus to its toggle", async () => {
    const user = userEvent.setup();
    render(<App />);
    const menuButton = screen.getByRole("button", { name: "Open navigation" });

    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    await user.click(menuButton);
    expect(menuButton).toHaveAccessibleName("Close navigation");
    expect(menuButton).toHaveAttribute("aria-expanded", "true");

    await user.keyboard("{Escape}");
    expect(menuButton).toHaveAccessibleName("Open navigation");
    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    expect(menuButton).toHaveFocus();
  });

  it("explains blocked integration evidence without exposing repair controls", async () => {
    const user = userEvent.setup();
    render(<App />);
    const trigger = screen.getByRole("button", { name: /integration health/i });

    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Integration health" });
    expect(within(dialog).getByText("Source identity conflict")).toBeInTheDocument();
    expect(within(dialog).getByText("Source observation delayed")).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Latest ingestion attempt" })).toBeInTheDocument();
    expect(within(dialog).getByText("Imported")).toBeInTheDocument();
    expect(within(dialog).getByText(/raw upstream exceptions and rejected payloads are not retained/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/cannot repair inventory/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/writes disabled/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close integration health" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Integration health" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("surfaces a categorical ingestion failure without requiring raw failure detail", async () => {
    const user = userEvent.setup();
    const fixtureSource = new LocalFixtureInventorySource();
    const failedData = {
      ...fixtureSource.initialData,
      latestIngestionRun: {
        ...fixtureSource.initialData.latestIngestionRun!,
        sourceCursor: null,
        outcome: "failed" as const,
        reconciliationStatus: null,
        recordCount: null,
        issueCount: null,
        errorCode: "source_read_failed" as const,
      },
    };
    const failedSource = {
      mode: fixtureSource.mode,
      initialData: failedData,
      load: () => Promise.resolve(failedData),
      refresh: () => Promise.resolve(failedData),
    };
    render(<App inventorySource={failedSource} />);

    const trigger = screen.getByRole("button", { name: /integration health\s*3/i });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Integration health" });
    expect(within(dialog).getByText("Attempt failed")).toBeInTheDocument();
    expect(within(dialog).getByText("Classification:")).toBeInTheDocument();
    expect(within(dialog).getByText("The source read failed")).toBeInTheDocument();
    expect(within(dialog).getAllByText("Not retained")).toHaveLength(2);
    expect(within(dialog).queryByRole("button", { name: /repair|retry|resolve/i })).not.toBeInTheDocument();
  });

  it("keeps the last verified snapshot visible when a safe refresh fails", async () => {
    const user = userEvent.setup();
    const fixtureSource = new LocalFixtureInventorySource();
    const failingRefreshSource = {
      mode: fixtureSource.mode,
      initialData: fixtureSource.initialData,
      load: () => fixtureSource.load(),
      refresh: () => Promise.reject(new Error("synthetic refresh failure")),
    };
    render(<App inventorySource={failingRefreshSource} />);

    await user.click(screen.getByRole("button", { name: /refresh snapshot\. read-only operation/i }));
    expect(await screen.findByText(/previous verified snapshot remains visible/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /every vehicle, one media truth/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /refresh failed\. read-only operation/i })).toBeEnabled();
  });
});
