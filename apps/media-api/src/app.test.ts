// @vitest-environment node

import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exportJWK, exportPKCS8, generateKeyPair, SignJWT } from "jose";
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
  it("signs CRM users in with OIDC and isolates each Business Center account", async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
    const marketplacePrivateKey = await exportPKCS8(privateKey);
    const publicJwk = await exportJWK(publicKey);
    publicJwk.kid = "crm-test-key";
    let loginNonce = "";
    let loginAccountId = "";
    let loginIdToken = "";
    const issuer = "https://identity.crm.avirasphere.test";
    const clientId = "avirasphere-studio";
    const productAppId = "MP-AVIRASPHERE-STUDIO";
    const accessCheckUrlTemplate = "https://developers.vendasta.test/api/v1/user/{userId}/permissions/{accountId}";
    const marketplaceTokenUrl = "https://developers.vendasta.test/api/v1/oauth/token";
    const checkedAccountIds: string[] = [];
    let marketplaceTokenRequests = 0;
    const outboundFetch: typeof fetch = async (input, init) => {
      const requestUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (requestUrl === `${issuer}/.well-known/openid-configuration`) {
        return Response.json({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/keys`,
          userinfo_endpoint: `${issuer}/user-info`,
        });
      }
      if (requestUrl === `${issuer}/token`) {
        return Response.json({ id_token: loginIdToken, access_token: "access-token", token_type: "Bearer" });
      }
      if (requestUrl === `${issuer}/keys`) return Response.json({ keys: [publicJwk] });
      if (requestUrl === marketplaceTokenUrl) {
        expect(init?.method).toBe("POST");
        const body = JSON.parse(String(init?.body)) as { grant_type?: string; assertion?: string };
        expect(body.grant_type).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
        expect(body.assertion?.split(".")).toHaveLength(3);
        marketplaceTokenRequests += 1;
        return Response.json({
          data: {
            access_token: "marketplace-access-token",
            expires: Math.floor(Date.now() / 1_000) + 60 * 60,
            token_type: "Bearer",
          },
        });
      }
      if (requestUrl === `${issuer}/user-info`) {
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer access-token");
        return Response.json({
          sub: `user-${loginAccountId}`,
          name: loginAccountId === "account-a" ? "Alice Dealer" : "Bob Dealer",
          email: `${loginAccountId}@example.test`,
          legacy_user_id: `legacy-${loginAccountId}`,
          product_navbar_data_url: `https://www.smblogin.com/api/user/user-${loginAccountId}/products-navigation-bar-data/`,
        });
      }
      if (requestUrl === `https://developers.vendasta.test/api/v1/user/legacy-${loginAccountId}/permissions/${loginAccountId}`) {
        expect(init?.method).toBe("HEAD");
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer marketplace-access-token");
        checkedAccountIds.push(loginAccountId);
        return new Response(null, { status: 200 });
      }
      throw new Error(`Unexpected OIDC request: ${requestUrl}`);
    };
    serverOptions = {
      ...serverOptions,
      uploadKey: "",
      publicOrigin: "http://placeholder",
      outboundFetch,
      oidc: {
        issuer,
        clientId,
        sessionSecret: "test-session-secret-that-is-longer-than-thirty-two-characters",
        productAppId,
        authorizationAccountParameter: "account_id",
        accessCheckUrlTemplate,
        marketplacePrivateKey,
        marketplaceTokenUrl,
      },
    };
    await startTestServer(serverOptions);

    const signIn = async (accountId: string): Promise<string> => {
      loginAccountId = accountId;
      const start = await fetch(`${origin}/api/v1/auth/login?accountId=${accountId}&returnTo=%2F`, { redirect: "manual" });
      expect(start.status).toBe(302);
      const transactionCookie = start.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
      const providerUrl = new URL(start.headers.get("location")!);
      expect(providerUrl.searchParams.get("account_id")).toBe(accountId);
      loginNonce = providerUrl.searchParams.get("nonce") ?? "";
      const now = Math.floor(Date.now() / 1_000);
      loginIdToken = await new SignJWT({
        nonce: loginNonce,
      })
        .setProtectedHeader({ alg: "RS256", kid: "crm-test-key" })
        .setIssuer(issuer)
        .setAudience(clientId)
        .setSubject(`user-${loginAccountId}`)
        .setIssuedAt(now)
        .setExpirationTime(now + 300)
        .sign(privateKey);
      const callback = new URL(`${origin}/api/v1/auth/callback`);
      callback.searchParams.set("state", providerUrl.searchParams.get("state")!);
      callback.searchParams.set("code", `code-${accountId}`);
      const completed = await fetch(callback, { headers: { cookie: transactionCookie }, redirect: "manual" });
      expect(completed.status, await completed.clone().text()).toBe(303);
      const setCookies = completed.headers.get("set-cookie") ?? "";
      const sessionCookie = setCookies.split(",").map((value) => value.trim()).find((value) => value.startsWith("avirasphere_studio_session="))?.split(";", 1)[0] ?? "";
      expect(sessionCookie).toContain("avirasphere_studio_session=");
      return sessionCookie;
    };

    const accountACookie = await signIn("account-a");
    const session = await fetch(`${origin}/api/v1/auth/session`, { headers: { cookie: accountACookie } });
    expect(await session.json()).toMatchObject({
      mode: "oidc",
      authenticated: true,
      principal: { accountId: "account-a", name: "Alice Dealer" },
      navigation: {
        accountId: "account-a",
        appId: productAppId,
        dataUrl: "https://www.smblogin.com/api/user/user-account-a/products-navigation-bar-data/",
      },
    });
    const created = await fetch(`${origin}/api/v1/media/tours`, {
      method: "POST",
      headers: { cookie: accountACookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ title: "Alice showroom" }),
    });
    expect(created.status).toBe(201);
    const aliceTour = await created.json() as TourRecord;
    const collectionCreated = await fetch(`${origin}/api/v1/media/collections`, {
      method: "POST",
      headers: { cookie: accountACookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ name: "Alice client work" }),
    });
    expect(collectionCreated.status).toBe(201);
    const aliceCollection = await collectionCreated.json() as { id: string; name: string; tourIds: string[] };
    const collectionUpdated = await fetch(`${origin}/api/v1/media/collections/${aliceCollection.id}`, {
      method: "PATCH",
      headers: { cookie: accountACookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ name: aliceCollection.name, tourIds: [aliceTour.id] }),
    });
    expect(collectionUpdated.status).toBe(200);

    const accountBCookie = await signIn("account-b");
    const accountBList = await fetch(`${origin}/api/v1/media/tours`, { headers: { cookie: accountBCookie } });
    expect((await accountBList.json() as { items: TourRecord[] }).items).toEqual([]);
    const accountBCollections = await fetch(`${origin}/api/v1/media/collections`, { headers: { cookie: accountBCookie } });
    expect((await accountBCollections.json() as { items: unknown[] }).items).toEqual([]);
    const crossAccountRead = await fetch(`${origin}/api/v1/media/tours/${aliceTour.id}`, { headers: { cookie: accountBCookie } });
    expect(crossAccountRead.status).toBe(404);
    const accountAList = await fetch(`${origin}/api/v1/media/tours`, { headers: { cookie: accountACookie } });
    expect((await accountAList.json() as { items: TourRecord[] }).items).toMatchObject([{ id: aliceTour.id, title: "Alice showroom" }]);
    const accountACollections = await fetch(`${origin}/api/v1/media/collections`, { headers: { cookie: accountACookie } });
    expect((await accountACollections.json() as { items: unknown[] }).items).toContainEqual(expect.objectContaining({ name: "Alice client work", tourIds: [aliceTour.id] }));
    expect(checkedAccountIds).toEqual(["account-a", "account-b"]);
    expect(marketplaceTokenRequests).toBe(1);
  });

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
    const recycleBin = await fetch(`${origin}/api/v1/media/tours?includeArchived=1`);
    expect((await recycleBin.json() as { items: TourRecord[] }).items).toContainEqual(expect.objectContaining({ id: tour.id, archivedAt: expect.any(String) }));

    const restoredResponse = await fetch(`${origin}/api/v1/media/tours/${tour.id}/restore`, { method: "POST", headers: { authorization: `Bearer ${uploadKey}` } });
    expect(restoredResponse.status, await restoredResponse.clone().text()).toBe(200);
    expect(await restoredResponse.json()).toMatchObject({ id: tour.id, archivedAt: null });
    expect((await (await fetch(`${origin}/api/v1/media/tours`)).json() as { items: TourRecord[] }).items.some((item) => item.id === tour.id)).toBe(true);
  });

  it("records public views and captures leads through the optional command-center webhook", async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const webhookRequests: Array<{ authorization: string; body: Record<string, unknown> }> = [];
    const outboundFetch: typeof fetch = async (_input, init) => {
      webhookRequests.push({
        authorization: new Headers(init?.headers).get("authorization") ?? "",
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return Response.json({ accepted: true });
    };
    serverOptions = {
      ...serverOptions,
      publicOrigin: "http://placeholder",
      leadWebhookUrl: "https://command-center.example/hooks/tour-leads",
      leadWebhookSecret: "webhook-secret",
      outboundFetch,
    };
    await startTestServer(serverOptions);

    const created = await fetch(`${origin}/api/v1/media/tours`, {
      method: "POST",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "application/json" },
      body: JSON.stringify({ title: "Lead-ready showroom", stockNumber: "LEAD-1" }),
    });
    let tour = await created.json() as TourRecord;
    const uploaded = await fetch(`${origin}/api/v1/media/tours/${tour.id}/scenes`, {
      method: "POST",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "image/jpeg", "x-original-filename": "showroom.jpg", "x-scene-kind": "panorama" },
      body: await jpeg(2048, 1024),
    });
    tour = await uploaded.json() as TourRecord;
    const configured = await fetch(`${origin}/api/v1/media/tours/${tour.id}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${uploadKey}`, "content-type": "application/json" },
      body: JSON.stringify({ leadCapture: { enabled: true, destinationEmail: "sales@example.com", message: "Ask us about this space.", buttonLabel: "Request a walkthrough" } }),
    });
    expect(configured.status).toBe(200);
    expect((await configured.json() as TourRecord).leadCapture).toMatchObject({ enabled: true, destinationEmail: "sales@example.com" });
    expect((await fetch(`${origin}/api/v1/media/tours/${tour.id}/publish`, { method: "POST", headers: { authorization: `Bearer ${uploadKey}` } })).status).toBe(201);

    expect((await fetch(`${origin}/api/v1/media/tours/${tour.id}/views`, { method: "POST" })).status).toBe(204);
    expect((await fetch(`${origin}/api/v1/media/tours/${tour.id}/views`, { method: "POST" })).status).toBe(204);
    expect(await (await fetch(`${origin}/api/v1/media/analytics`)).json()).toMatchObject({ totalViews: 2, viewsThisMonth: 2, byTour: { [tour.id]: { totalViews: 2, viewsThisMonth: 2 } } });

    const publicTour = await (await fetch(`${origin}/api/v1/media/tours/${tour.id}/public`)).json() as TourRecord;
    expect(publicTour.leadCapture).toEqual({ enabled: true, message: "Ask us about this space.", buttonLabel: "Request a walkthrough" });
    expect(publicTour.leadCapture.destinationEmail).toBeUndefined();
    const submitted = await fetch(`${origin}/api/v1/media/tours/${tour.id}/leads`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Taylor Client", email: "taylor@example.com", phone: "555-0101", message: "Please call tomorrow." }),
    });
    expect(submitted.status).toBe(201);
    expect(await submitted.json()).toMatchObject({ deliveryStatus: "delivered" });
    expect(webhookRequests).toHaveLength(1);
    expect(webhookRequests[0]).toMatchObject({ authorization: "Bearer webhook-secret", body: { event: "tour.lead.created", destinationEmail: "sales@example.com" } });
    const leads = await fetch(`${origin}/api/v1/media/tours/${tour.id}/leads`, { headers: { authorization: `Bearer ${uploadKey}` } });
    expect((await leads.json() as { items: unknown[] }).items).toContainEqual(expect.objectContaining({ name: "Taylor Client", email: "taylor@example.com", deliveryStatus: "delivered" }));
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
