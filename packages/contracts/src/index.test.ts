import { describe, expect, it } from "vitest";
import {
  canPublish,
  countQueue,
  filterInventory,
  isInventoryItem,
  isMediaRevisionManifest,
  mediaAssetForVariant,
  selectMediaPreviewMode,
  type InventoryItem,
  type MediaRevisionManifest,
} from "./index";

const baseItem: InventoryItem = {
  id: "fixture-one",
  stockNumber: "SYN-26001",
  vin: "TEST0000000000001",
  year: 2026,
  make: "Cadillac",
  model: "Escalade",
  trim: "Platinum",
  color: "Midnight",
  state: "review_required",
  syncHealth: "healthy",
  assignee: "Casey",
  updatedLabel: "12m ago",
  progress: 100,
  frameCount: 64,
  qualityScore: 96,
  currentRevision: 2,
  publicVariant: "processed",
  findings: [],
  publishChecks: [
    { id: "frames", label: "Frames verified", passed: true, detail: "64 of 64" },
  ],
};

const mediaManifest: MediaRevisionManifest = {
  schemaVersion: 1,
  id: "fixture-one-r2",
  tenantId: "dykes-synthetic",
  itemId: baseItem.id,
  revision: 2,
  status: "validating",
  publicVariant: "processed",
  sourceImmutable: true,
  assets: [
    { id: "original", kind: "original_frame_set", status: "ready", assetCount: 64, width: 1280, height: 720, deliveryClass: "procedural_fixture" },
    { id: "processed", kind: "processed_frame_set", status: "ready", assetCount: 64, width: 1280, height: 720, deliveryClass: "procedural_fixture" },
    { id: "poster", kind: "poster", status: "ready", assetCount: 1, width: 1280, height: 720, deliveryClass: "procedural_fixture" },
    { id: "stills", kind: "still_gallery", status: "ready", assetCount: 6, width: 1280, height: 720, deliveryClass: "procedural_fixture" },
  ],
  observedAt: "2026-07-14T08:00:00.000Z",
};

describe("inventory contracts", () => {
  it("filters by queue and searches stock, VIN, or vehicle fields", () => {
    const liveItem = { ...baseItem, id: "fixture-two", state: "live" as const, model: "Tahoe" };
    const items = [baseItem, liveItem];

    expect(filterInventory(items, "review", "SYN-26001")).toEqual([baseItem]);
    expect(filterInventory(items, "all", "tahoe")).toEqual([liveItem]);
    expect(filterInventory(items, "live", "TEST0000000000001")).toEqual([liveItem]);
    expect(countQueue(items, "live")).toBe(1);
  });

  it("includes failed, conflicted, and quality-blocked records in the issues queue once", () => {
    const failed = { ...baseItem, id: "fixture-failed", state: "failed" as const };
    const conflicted = {
      ...baseItem,
      id: "fixture-conflict",
      syncHealth: "conflict" as const,
    };
    const qualityBlocked = {
      ...baseItem,
      id: "fixture-quality",
      findings: [
        { code: "coverage", label: "Coverage", severity: "blocker" as const, detail: "Gap" },
      ],
    };
    const staleOnly = {
      ...baseItem,
      id: "fixture-stale",
      syncHealth: "stale" as const,
    };
    const issues = filterInventory(
      [baseItem, failed, conflicted, qualityBlocked, staleOnly],
      "issues",
      "",
    );

    expect(issues.map((item) => item.id)).toEqual([
      "fixture-failed",
      "fixture-conflict",
      "fixture-quality",
    ]);
    expect(countQueue(issues, "issues")).toBe(3);
  });

  it("requires every readiness check and no blocker before publishing", () => {
    expect(canPublish(baseItem)).toBe(true);
    expect(
      canPublish({
        ...baseItem,
        findings: [
          { code: "asset_missing", label: "Asset missing", severity: "blocker", detail: "Poster absent" },
        ],
      }),
    ).toBe(false);
    expect(
      canPublish({
        ...baseItem,
        publishChecks: [
          { id: "frames", label: "Frames verified", passed: false, detail: "63 of 64" },
        ],
      }),
    ).toBe(false);
  });

  it("validates inventory records at an external data boundary", () => {
    expect(isInventoryItem(baseItem)).toBe(true);
    expect(isInventoryItem({ ...baseItem, state: "unknown" })).toBe(false);
    expect(isInventoryItem({ ...baseItem, publishChecks: [{ passed: true }] })).toBe(false);
    expect(isInventoryItem({ ...baseItem, progress: 101 })).toBe(false);
    expect(isInventoryItem({ ...baseItem, frameCount: -1 })).toBe(false);
    expect(isInventoryItem({ ...baseItem, qualityScore: 101 })).toBe(false);
    expect(isInventoryItem({ ...baseItem, currentRevision: 0 })).toBe(false);
    expect(isInventoryItem({ ...baseItem, id: "unsafe id" })).toBe(false);
    expect(isInventoryItem({
      ...baseItem,
      findings: [
        { code: "same", label: "One", severity: "pass", detail: "One" },
        { code: "same", label: "Two", severity: "notice", detail: "Two" },
      ],
    })).toBe(false);
  });

  it("strictly validates synthetic media manifest evidence without storage locators", () => {
    expect(isMediaRevisionManifest(mediaManifest)).toBe(true);
    expect(isMediaRevisionManifest({ ...mediaManifest, privateObjectKey: "must-not-cross" })).toBe(false);
    expect(isMediaRevisionManifest({ ...mediaManifest, sourceImmutable: false })).toBe(false);
    expect(isMediaRevisionManifest({ ...mediaManifest, status: "published", revision: null })).toBe(false);
    expect(isMediaRevisionManifest({
      ...mediaManifest,
      assets: mediaManifest.assets.map((asset, index) =>
        index === 0 ? { ...asset, status: "missing", assetCount: 64 } : asset,
      ),
    })).toBe(false);
    expect(isMediaRevisionManifest({
      ...mediaManifest,
      assets: [mediaManifest.assets[0], mediaManifest.assets[0], ...mediaManifest.assets.slice(2)],
    })).toBe(false);
  });

  it("selects only ready public media and falls back gallery, poster, then unavailable", () => {
    expect(selectMediaPreviewMode(mediaManifest)).toBe("spin");
    expect(mediaAssetForVariant(mediaManifest, "processed")).toMatchObject({
      kind: "processed_frame_set",
      status: "ready",
    });

    const processedFailed: MediaRevisionManifest = {
      ...mediaManifest,
      assets: mediaManifest.assets.map((asset) =>
        asset.kind === "processed_frame_set"
          ? { ...asset, status: "failed", assetCount: 0, width: null, height: null }
          : asset,
      ),
    };
    expect(selectMediaPreviewMode(processedFailed)).toBe("gallery");

    const galleryFailed: MediaRevisionManifest = {
      ...processedFailed,
      assets: processedFailed.assets.map((asset) =>
        asset.kind === "still_gallery"
          ? { ...asset, status: "failed", assetCount: 0, width: null, height: null }
          : asset,
      ),
    };
    expect(selectMediaPreviewMode(galleryFailed)).toBe("poster");

    const posterFailed: MediaRevisionManifest = {
      ...galleryFailed,
      assets: galleryFailed.assets.map((asset) =>
        asset.kind === "poster"
          ? { ...asset, status: "failed", assetCount: 0, width: null, height: null }
          : asset,
      ),
    };
    expect(selectMediaPreviewMode(posterFailed)).toBe("unavailable");
  });
});
