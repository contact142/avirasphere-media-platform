import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HttpShadowInventorySource,
  LocalFixtureInventorySource,
  type InventoryData,
} from "./inventorySource";

function ingestionEnvelope(data: InventoryData, sourceCursor = data.sourceCursor) {
  return {
    tenantId: data.tenantId,
    mode: "shadow",
    writesEnabled: false,
    runs: data.latestIngestionRun
      ? [{ ...data.latestIngestionRun, sourceCursor }]
      : [],
    nextCursor: null,
  };
}

function mediaEnvelope(
  data: InventoryData,
  manifests = data.mediaManifests,
) {
  return {
    tenantId: data.tenantId,
    mode: "shadow",
    writesEnabled: false,
    manifests,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("inventory data sources", () => {
  it("provides an immediate synthetic fixture snapshot with writes disabled", async () => {
    const source = new LocalFixtureInventorySource();

    expect(source.initialData?.items).toHaveLength(9);
    expect(source.initialData?.mediaManifests).toHaveLength(9);
    await expect(source.load()).resolves.toMatchObject({
      mode: "local-fixture",
      writesEnabled: false,
      tenantId: "dykes-synthetic",
      latestIngestionRun: { outcome: "imported", errorCode: null },
    });
  });

  it("reads matching inventory and reconciliation cursors from the shadow API", async () => {
    const source = new LocalFixtureInventorySource();
    const data = await source.load();
    const inventoryEnvelope = {
      tenantId: data.tenantId,
      sourceId: data.sourceId,
      sourceCursor: data.sourceCursor,
      observedAt: data.observedAt,
      mode: "shadow",
      writesEnabled: false,
      total: data.items.length,
      matched: data.items.length,
      items: data.items,
    };
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(inventoryEnvelope), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(data.reconciliation), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(ingestionEnvelope(data)), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(mediaEnvelope(data)), { status: 200 }));

    const httpSource = new HttpShadowInventorySource("http://127.0.0.1:5174/");
    const [result, duplicateRead] = await Promise.all([httpSource.load(), httpSource.load()]);

    expect(result).toMatchObject({ mode: "shadow-api", writesEnabled: false });
    expect(duplicateRead).toBe(result);
    expect(result.latestIngestionRun).toMatchObject({ outcome: "imported" });
    expect(result.mediaManifests).toHaveLength(9);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[0][1]).toBeUndefined();
  });

  it("rejects malformed external inventory instead of rendering it", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ writesEnabled: true, items: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ writesEnabled: false, issues: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ writesEnabled: false, runs: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ writesEnabled: false, manifests: [] }), { status: 200 }));

    await expect(new HttpShadowInventorySource().load()).rejects.toThrow(/runtime contract/i);
  });

  it("rejects contradictory or malformed reconciliation evidence", async () => {
    const data = await new LocalFixtureInventorySource().load();
    const inventoryEnvelope = {
      tenantId: data.tenantId,
      sourceId: data.sourceId,
      sourceCursor: data.sourceCursor,
      observedAt: data.observedAt,
      mode: "shadow",
      writesEnabled: false,
      total: data.items.length,
      matched: data.items.length,
      items: data.items,
    };
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(inventoryEnvelope), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ...data.reconciliation,
        status: "healthy",
        issues: [{ code: "unknown", severity: "critical", itemIds: [], detail: "" }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(ingestionEnvelope(data)), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(mediaEnvelope(data)), { status: 200 }));

    await expect(new HttpShadowInventorySource().load()).rejects.toThrow(/runtime contract/i);
  });

  it("re-reads and revalidates all four envelopes on an explicit refresh", async () => {
    const data = await new LocalFixtureInventorySource().load();
    const inventoryEnvelope = {
      tenantId: data.tenantId,
      sourceId: data.sourceId,
      sourceCursor: data.sourceCursor,
      observedAt: data.observedAt,
      mode: "shadow",
      writesEnabled: false,
      total: data.items.length,
      matched: data.items.length,
      items: data.items,
    };
    const nextCursor = "synthetic-refresh-r2";
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(inventoryEnvelope), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(data.reconciliation), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(ingestionEnvelope(data)), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(mediaEnvelope(data)), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ...inventoryEnvelope,
        sourceCursor: nextCursor,
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ...data.reconciliation,
        sourceCursor: nextCursor,
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(
        ingestionEnvelope(data, nextCursor),
      ), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(mediaEnvelope(data)), { status: 200 }));
    const source = new HttpShadowInventorySource();

    await expect(source.load()).resolves.toMatchObject({ sourceCursor: data.sourceCursor });
    await expect(source.refresh()).resolves.toMatchObject({ sourceCursor: nextCursor });
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it("rejects raw ingestion detail fields and successful-run cursor mismatch", async () => {
    const data = await new LocalFixtureInventorySource().load();
    const inventoryEnvelope = {
      tenantId: data.tenantId,
      sourceId: data.sourceId,
      sourceCursor: data.sourceCursor,
      observedAt: data.observedAt,
      mode: "shadow",
      writesEnabled: false,
      total: data.items.length,
      matched: data.items.length,
      items: data.items,
    };
    const withRawDetail = ingestionEnvelope(data);
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(inventoryEnvelope), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(data.reconciliation), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ...withRawDetail,
        runs: [{ ...withRawDetail.runs[0], detail: "must not cross the boundary" }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(mediaEnvelope(data)), { status: 200 }));

    await expect(new HttpShadowInventorySource().load()).rejects.toThrow(/runtime contract/i);

    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(inventoryEnvelope), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(data.reconciliation), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(
        ingestionEnvelope(data, "different-success-cursor"),
      ), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(mediaEnvelope(data)), { status: 200 }));

    await expect(new HttpShadowInventorySource().load()).rejects.toThrow(/current inventory cursor/i);
  });

  it("rejects extra media fields and revision evidence that contradicts inventory", async () => {
    const data = await new LocalFixtureInventorySource().load();
    const inventoryEnvelope = {
      tenantId: data.tenantId,
      sourceId: data.sourceId,
      sourceCursor: data.sourceCursor,
      observedAt: data.observedAt,
      mode: "shadow",
      writesEnabled: false,
      total: data.items.length,
      matched: data.items.length,
      items: data.items,
    };
    const manifestsWithLocator = [
      { ...data.mediaManifests[0], objectKey: "must-not-cross" },
      ...data.mediaManifests.slice(1),
    ];
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(inventoryEnvelope), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(data.reconciliation), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(ingestionEnvelope(data)), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(
        mediaEnvelope(data, manifestsWithLocator),
      ), { status: 200 }));

    await expect(new HttpShadowInventorySource().load()).rejects.toThrow(/runtime contract/i);

    vi.restoreAllMocks();
    const mismatchedManifests = [
      {
        ...data.mediaManifests[0],
        revision: (data.mediaManifests[0].revision ?? 0) + 1,
      },
      ...data.mediaManifests.slice(1),
    ];
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(inventoryEnvelope), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(data.reconciliation), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(ingestionEnvelope(data)), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(
        mediaEnvelope(data, mismatchedManifests),
      ), { status: 200 }));

    await expect(new HttpShadowInventorySource().load()).rejects.toThrow(/current inventory revisions/i);
  });
});
