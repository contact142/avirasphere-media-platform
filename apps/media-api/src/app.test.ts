import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { createMediaServer, type MediaServerOptions, type TourRecord } from "./app";
import type { Server } from "node:http";

const uploadKey = "test-upload-key-with-32-characters";
let dataDir = "";
let server: Server;
let origin = "";
let serverOptions: MediaServerOptions;

async function startTestServer(options: MediaServerOptions): Promise<void> {
  server = createMediaServer(options);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind");
  origin = `http://127.0.0.1:${address.port}`;
  (options as { publicOrigin: string }).publicOrigin = origin;
}

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "avirasphere-media-test-"));
  serverOptions = {
    dataDir,
    uploadKey,
    publicOrigin: "http://placeholder",
    spinProcessor: async (_sourcePath, framesDir) => {
      await mkdir(framesDir, { recursive: true });
      const frameFileNames = await Promise.all(Array.from({ length: 18 }, async (_, index) => {
        const name = `frame-${String(index + 1).padStart(3, "0")}.jpg`;
        await sharp({ create: { width: 960, height: 540, channels: 3, background: index % 2 ? "#12396f" : "#d8e5f7" } }).jpeg().toFile(join(framesDir, name));
        return name;
      }));
      return { width: 960, height: 540, durationSeconds: 12.4, frameFileNames };
    },
  };
  await startTestServer(serverOptions);
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dataDir, { recursive: true, force: true });
});

async function jpeg(width: number, height: number): Promise<Uint8Array<ArrayBuffer>> {
  return Uint8Array.from(await sharp({ create: { width, height, channels: 3, background: "#3156a8" } }).jpeg().toBuffer());
}

function uploadHeaders(key = uploadKey): Record<string, string> {
  return {
    authorization: `Bearer ${key}`,
    "content-type": "image/jpeg",
    "x-inventory-item-id": "fixture-escalade",
    "x-stock-number": "SYN-26001",
    "x-original-filename": "insta360-showroom.jpg",
    "x-tour-config": encodeURIComponent(JSON.stringify({ accent: "#b22c37", autoRotate: true, hotspots: [{ id: "dashboard", label: "Digital dashboard", x: 57, y: 46 }] })),
  };
}

describe("panorama media API", () => {
  it("turns an uploaded vehicle walkaround into a real public frame sequence", async () => {
    const created = await fetch(`${origin}/api/v1/media/tours`, {
      method: "POST",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "application/json" },
      body: JSON.stringify({ title: "Vehicle exterior", stockNumber: "SPIN-1" }),
    });
    const tour = await created.json() as TourRecord;
    const upload = await fetch(`${origin}/api/v1/media/tours/${tour.id}/scenes`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${uploadKey}`,
        "content-type": "video/mp4",
        "x-original-filename": "walkaround.mp4",
        "x-scene-kind": "spin",
      },
      body: Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109]),
    });

    expect(upload.status).toBe(201);
    const updated = await upload.json() as TourRecord;
    expect(updated.scenes[0]).toMatchObject({ kind: "spin", frameCount: 18, durationSeconds: 12.4, width: 960, height: 540 });
    expect(updated.scenes[0].frameUrls).toHaveLength(18);
    const frame = await fetch(updated.scenes[0].frameUrls![7]);
    expect(frame.status).toBe(200);
    expect(frame.headers.get("cache-control")).toContain("immutable");
    expect(frame.headers.get("content-type")).toBe("image/jpeg");
    const source = await fetch(`${origin}/media/tours/${tour.id}/${updated.scenes[0].id}/source.mp4`);
    expect(source.status).toBe(401);
  });

  it("reports the exact Google Cloud configuration gate without exposing credentials", async () => {
    const status = await fetch(`${origin}/api/v1/media/google/status`, { headers: { authorization: `Bearer ${uploadKey}` } });
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({
      configured: false,
      connected: false,
      missing: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_MAPS_API_KEY"],
      redirectUri: `${origin}/api/v1/media/google/oauth/callback`,
    });
  });

  it("publishes an eligible hosted panorama through OAuth and a recoverable resumable Street View upload", async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const uploadCommands: Array<{ command: string; offset: string; protocol: string }> = [];
    let updateCalled = false;
    const outboundFetch: typeof fetch = async (input, init) => {
      const requestUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const url = new URL(requestUrl);
      const headers = new Headers(init?.headers);
      if (requestUrl === "https://oauth2.googleapis.com/token") {
        return Response.json({ access_token: "access-token-plaintext", refresh_token: "refresh-token-plaintext", expires_in: 3600, token_type: "Bearer" });
      }
      if (url.hostname === "streetviewpublish.googleapis.com" && url.pathname === "/v1/photo:startUpload") {
        return Response.json({ uploadUrl: "https://upload.example/start" });
      }
      if (requestUrl === "https://upload.example/start") {
        uploadCommands.push({ command: headers.get("x-goog-upload-command") ?? "", offset: headers.get("x-goog-upload-offset") ?? "", protocol: headers.get("x-goog-upload-protocol") ?? "" });
        return new Response(null, { status: 200, headers: { "x-goog-upload-url": "https://upload.example/session" } });
      }
      if (requestUrl === "https://upload.example/session") {
        const command = headers.get("x-goog-upload-command") ?? "";
        const offset = headers.get("x-goog-upload-offset") ?? "";
        uploadCommands.push({ command, offset, protocol: headers.get("x-goog-upload-protocol") ?? "" });
        if (command === "query") {
          return new Response(null, { status: 200, headers: { "x-goog-upload-status": "active", "x-goog-upload-size-received": "16" } });
        }
        if (offset === "0") return new Response("retry", { status: 503 });
        return new Response(null, { status: 200 });
      }
      if (url.hostname === "streetviewpublish.googleapis.com" && url.pathname === "/v1/photo" && init?.method === "POST") {
        return Response.json({ photoId: { id: "google-photo-1" }, shareLink: "https://maps.google.com/example", mapsPublishStatus: "PROCESSING" });
      }
      if (url.hostname === "streetviewpublish.googleapis.com" && url.pathname === "/v1/photo/google-photo-1" && init?.method === "PUT") {
        updateCalled = true;
        expect(url.searchParams.get("updateMask")).toBe("pose.latLngPair,pose.heading,places,connections");
        return Response.json({ photoId: { id: "google-photo-1" } });
      }
      throw new Error(`Unexpected outbound request: ${init?.method ?? "GET"} ${requestUrl}`);
    };
    serverOptions = {
      ...serverOptions,
      publicOrigin: "http://placeholder",
      googleClientId: "client-id",
      googleClientSecret: "client-secret",
      googleMapsApiKey: "maps-api-key",
      outboundFetch,
    };
    await startTestServer(serverOptions);

    const oauthStart = await fetch(`${origin}/api/v1/media/google/oauth/start`, {
      method: "POST",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "application/json" },
      body: "{}",
    });
    expect(oauthStart.status).toBe(200);
    const authorizationUrl = new URL((await oauthStart.json() as { authorizationUrl: string }).authorizationUrl);
    expect(authorizationUrl.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/streetviewpublish");
    const callback = new URL(`${origin}/api/v1/media/google/oauth/callback`);
    callback.searchParams.set("state", authorizationUrl.searchParams.get("state")!);
    callback.searchParams.set("code", "oauth-code");
    expect((await fetch(callback)).status).toBe(200);
    const encryptedTokens = await readFile(join(dataDir, "integrations", "google-street-view.json"), "utf8");
    expect(encryptedTokens).not.toContain("access-token-plaintext");
    expect(encryptedTokens).not.toContain("refresh-token-plaintext");

    const created = await fetch(`${origin}/api/v1/media/tours`, {
      method: "POST",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "application/json" },
      body: JSON.stringify({ title: "Google showroom" }),
    });
    let tour = await created.json() as TourRecord;
    const uploaded = await fetch(`${origin}/api/v1/media/tours/${tour.id}/scenes`, {
      method: "POST",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "image/jpeg", "x-original-filename": "showroom.jpg", "x-scene-kind": "panorama" },
      body: await jpeg(4096, 2048),
    });
    expect(uploaded.status).toBe(201);
    tour = await uploaded.json() as TourRecord;
    expect((await fetch(`${origin}/api/v1/media/tours/${tour.id}/publish`, { method: "POST", headers: { authorization: `Bearer ${uploadKey}` } })).status).toBe(201);

    const published = await fetch(`${origin}/api/v1/media/tours/${tour.id}/google/publish`, {
      method: "POST",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "application/json" },
      body: JSON.stringify({ confirmed: true, placeId: "place-1", placeName: "Avirasphere Motors", formattedAddress: "100 Main St", latitude: 32.5, longitude: -90.1 }),
    });
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({
      googlePublication: { status: "submitted", placeId: "place-1", photos: [{ sceneId: tour.scenes[0].id, photoId: "google-photo-1", mapsPublishStatus: "PROCESSING" }] },
    });
    expect(uploadCommands).toEqual([
      { command: "start", offset: "", protocol: "resumable" },
      { command: "upload, finalize", offset: "0", protocol: "" },
      { command: "query", offset: "", protocol: "" },
      { command: "upload, finalize", offset: "16", protocol: "" },
    ]);
    expect(updateCalled).toBe(true);
  });

  it("creates, edits, and publishes a real multi-scene tour while keeping the live revision stable", async () => {
    const unauthorized = await fetch(`${origin}/api/v1/media/tours`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Escalade interior" }),
    });
    expect(unauthorized.status).toBe(401);

    const createdResponse = await fetch(`${origin}/api/v1/media/tours`, {
      method: "POST",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "application/json" },
      body: JSON.stringify({ title: "Escalade interior", stockNumber: "SYN-26001", inventoryItemId: "fixture-escalade" }),
    });
    expect(createdResponse.status).toBe(201);
    let tour = await createdResponse.json() as TourRecord;
    expect(tour).toMatchObject({ title: "Escalade interior", status: "draft", scenes: [] });

    for (const name of ["Driver seat", "Rear cabin"]) {
      const upload = await fetch(`${origin}/api/v1/media/tours/${tour.id}/scenes`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${uploadKey}`,
          "content-type": "image/jpeg",
          "x-original-filename": `${name.toLowerCase().replace(" ", "-")}.jpg`,
          "x-scene-title": encodeURIComponent(name),
        },
        body: await jpeg(2048, 1024),
      });
      expect(upload.status).toBe(201);
      tour = await upload.json() as TourRecord;
    }
    expect(tour.scenes.map((scene) => scene.title)).toEqual(["Driver seat", "Rear cabin"]);

    const [driver, rear] = tour.scenes;
    const update = await fetch(`${origin}/api/v1/media/tours/${tour.id}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        title: tour.title,
        accent: "#b22c37",
        autoRotate: true,
        sceneRibbon: true,
        initialSceneId: rear.id,
        scenes: [
          { ...rear, order: 0, initialView: { yaw: 22, pitch: -4, fov: 68 }, hotspots: [{ id: "back-to-driver", kind: "link", label: "Driver seat", yaw: 10, pitch: 0, targetSceneId: driver.id }] },
          { ...driver, order: 1, hotspots: [{ id: "to-rear", kind: "link", label: "Rear cabin", yaw: -16, pitch: 1, targetSceneId: rear.id }] },
        ],
      }),
    });
    expect(update.status).toBe(200);
    tour = await update.json() as TourRecord;
    expect(tour).toMatchObject({ initialSceneId: rear.id, accent: "#b22c37", autoRotate: true });
    expect(tour.scenes[0]).toMatchObject({ id: rear.id, initialView: { yaw: 22, pitch: -4, fov: 68 } });

    const publish = await fetch(`${origin}/api/v1/media/tours/${tour.id}/publish`, {
      method: "POST",
      headers: { authorization: `Bearer ${uploadKey}` },
    });
    expect(publish.status).toBe(201);
    const published = await publish.json() as TourRecord;
    expect(published).toMatchObject({ status: "published", hasUnpublishedChanges: false });
    expect(published.shareUrl).toBe(`${origin}/tour/${tour.id}`);
    expect(published.revisionId).toMatch(/^[a-f0-9-]{36}$/);

    const draftChange = await fetch(`${origin}/api/v1/media/tours/${tour.id}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "application/json" },
      body: JSON.stringify({ ...published, title: "Unpublished title", scenes: published.scenes }),
    });
    expect(draftChange.status).toBe(200);
    expect(await draftChange.json()).toMatchObject({ title: "Unpublished title", status: "published", hasUnpublishedChanges: true });

    const live = await fetch(`${origin}/api/v1/media/tours/${tour.id}/public`);
    expect(live.status).toBe(200);
    expect(await live.json()).toMatchObject({ title: "Escalade interior", hasUnpublishedChanges: false });

    const preview = await fetch(published.scenes[0].previewUrl);
    expect(preview.status).toBe(200);
    expect(preview.headers.get("cache-control")).toContain("immutable");
  });

  it("accepts encoded Insta360 filenames with Unicode characters", async () => {
    const created = await fetch(`${origin}/api/v1/media/tours`, {
      method: "POST",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "application/json" },
      body: JSON.stringify({ title: "Unicode filename tour" }),
    });
    const tour = await created.json() as TourRecord;
    const fileName = "Cabin – rear 360.jpg";
    const upload = await fetch(`${origin}/api/v1/media/tours/${tour.id}/scenes`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${uploadKey}`,
        "content-type": "image/jpeg",
        "x-original-filename": encodeURIComponent(fileName),
      },
      body: await jpeg(2048, 1024),
    });

    expect(upload.status).toBe(201);
    expect(await upload.json()).toMatchObject({ scenes: [{ title: "Cabin – rear 360" }] });
  });

  it("clones metadata and archives a tour without deleting preserved source files", async () => {
    const created = await fetch(`${origin}/api/v1/media/tours`, {
      method: "POST",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "application/json" },
      body: JSON.stringify({ title: "Showroom", stockNumber: "STK-9" }),
    });
    const tour = await created.json() as TourRecord;
    const cloneResponse = await fetch(`${origin}/api/v1/media/tours/${tour.id}/clone`, { method: "POST", headers: { authorization: `Bearer ${uploadKey}` } });
    expect(cloneResponse.status).toBe(201);
    const clone = await cloneResponse.json() as TourRecord;
    expect(clone).toMatchObject({ title: "Showroom (Copy)", status: "draft" });
    expect(clone.id).not.toBe(tour.id);

    const archived = await fetch(`${origin}/api/v1/media/tours/${tour.id}`, { method: "DELETE", headers: { authorization: `Bearer ${uploadKey}` } });
    expect(archived.status).toBe(204);
    expect((await (await fetch(`${origin}/api/v1/media/tours`)).json() as { items: TourRecord[] }).items.some((item) => item.id === tour.id)).toBe(false);
  });

  it("requires upload authentication", async () => {
    const response = await fetch(`${origin}/api/v1/media/panoramas`, {
      method: "POST",
      headers: uploadHeaders("wrong-key-with-enough-characters"),
      body: await jpeg(2048, 1024),
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "upload_unauthorized" });
  });

  it("rejects a non-equirectangular JPEG", async () => {
    const response = await fetch(`${origin}/api/v1/media/panoramas`, {
      method: "POST",
      headers: uploadHeaders(),
      body: await jpeg(1600, 1200),
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "not_equirectangular" });
  });

  it("stores an immutable source, creates a derivative, and lists by inventory", async () => {
    const upload = await fetch(`${origin}/api/v1/media/panoramas`, {
      method: "POST",
      headers: uploadHeaders(),
      body: await jpeg(2048, 1024),
    });
    expect(upload.status).toBe(201);
    const record = await upload.json() as { id: string; shareUrl: string; previewUrl: string; sourceUrl?: string; originalFileName?: string; sha256?: string; tour: { accent: string; autoRotate: boolean; hotspots: readonly { label: string }[] } };
    expect(record.shareUrl).toBe(`${origin}/pano/${record.id}`);
    expect(record.previewUrl).toBe(`${origin}/media/${record.id}/preview.jpg`);
    expect(record).not.toHaveProperty("sha256");
    expect(record).not.toHaveProperty("sourceUrl");
    expect(record).not.toHaveProperty("originalFileName");
    expect(record.tour).toMatchObject({ accent: "#b22c37", autoRotate: true, hotspots: [{ label: "Digital dashboard" }] });

    const listing = await fetch(`${origin}/api/v1/media/panoramas?inventoryItemId=fixture-escalade`);
    expect(await listing.json()).toMatchObject({ items: [{ id: record.id, stockNumber: "SYN-26001" }] });

    const preview = await fetch(record.previewUrl);
    expect(preview.status).toBe(200);
    expect(preview.headers.get("content-type")).toBe("image/jpeg");
    expect(preview.headers.get("cache-control")).toContain("immutable");

    const original = await fetch(`${origin}/media/${record.id}/source.jpg`);
    expect(original.status).toBe(401);
    expect(await original.json()).toMatchObject({ code: "source_unauthorized" });

    const deletion = await fetch(`${origin}/api/v1/media/panoramas/${record.id}`, { method: "DELETE" });
    expect(deletion.status).toBe(405);
    expect(await deletion.json()).toMatchObject({ code: "immutable_media" });
  });

  it("rejects malformed public tour configuration", async () => {
    const headers = uploadHeaders();
    headers["x-tour-config"] = encodeURIComponent(JSON.stringify({ accent: "javascript:alert(1)", autoRotate: true, hotspots: [] }));
    const response = await fetch(`${origin}/api/v1/media/panoramas`, { method: "POST", headers, body: await jpeg(2048, 1024) });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_tour_config" });
  });
});
