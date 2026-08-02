import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { TourRecord, TourScene } from "./data/mediaApi";

const tourId = "11111111-1111-4111-8111-111111111111";
const sceneAId = "22222222-2222-4222-8222-222222222222";
const sceneBId = "33333333-3333-4333-8333-333333333333";
const uploadKey = "test-upload-key-with-32-characters";

function scene(id: string, title: string, order: number): TourScene {
  return {
    id,
    title,
    order,
    createdAt: "2026-07-17T18:00:00.000Z",
    width: 6080,
    height: 3040,
    byteSize: 2_000_000,
    previewUrl: `/media/tours/${tourId}/${id}/preview.jpg`,
    initialView: { yaw: 0, pitch: 0, fov: 72 },
    north: 0,
    hotspots: [],
  };
}

function tour(overrides: Partial<TourRecord> = {}): TourRecord {
  return {
    id: tourId,
    title: "Escalade interior",
    inventoryItemId: "SYN-26001",
    stockNumber: "SYN-26001",
    createdAt: "2026-07-17T18:00:00.000Z",
    updatedAt: "2026-07-17T19:00:00.000Z",
    publishedAt: null,
    status: "draft",
    hasUnpublishedChanges: true,
    accent: "#6757e7",
    autoRotate: false,
    sceneRibbon: true,
    initialSceneId: sceneAId,
    coverUrl: `/media/tours/${tourId}/${sceneAId}/preview.jpg`,
    shareUrl: `https://dealer-studio.example/tour/${tourId}`,
    embedUrl: `https://dealer-studio.example/tour/${tourId}?embed=1`,
    scenes: [scene(sceneAId, "Driver seat", 0), scene(sceneBId, "Rear cabin", 1)],
    archivedAt: null,
    leadCapture: { enabled: false, message: "To receive more information, enter your details below.", buttonLabel: "Request Information" },
    ...overrides,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("Avirasphere 360 Studio", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/");
    window.sessionStorage.clear();
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it("renders a focused tour library without the rejected dealer-operation extras", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ items: [tour()] }));
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Your Tours" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Escalade interior" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Shared with me" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Published to GSV" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Demos" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "WIN CLIENTS" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Recycle Bin" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create New Collection" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View Escalade interior" })).toBeInTheDocument();
    expect(screen.queryByText(/inventory workflow/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/capture queue/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/synthetic shadow/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("shows real analytics and restores a tour from the Recycle Bin", async () => {
    const user = userEvent.setup();
    const archivedId = "55555555-5555-4555-8555-555555555555";
    const archived = tour({ id: archivedId, title: "Archived lodge", archivedAt: "2026-07-18T12:00:00.000Z" });
    const restored = { ...archived, archivedAt: null, updatedAt: "2026-07-18T13:00:00.000Z" };
    window.sessionStorage.setItem("avirasphere-studio-access", uploadKey);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/v1/media/tours?includeArchived=1") return json({ items: [tour(), archived] });
      if (url === "/api/v1/media/analytics") return json({ totalViews: 27, viewsThisMonth: 9, byTour: { [tourId]: 27 } });
      if (url === `/api/v1/media/tours/${archivedId}/restore` && init?.method === "POST") return json(restored);
      return json({ code: "not_found", message: "Not found" }, 404);
    });
    render(<App />);

    const overview = await screen.findByRole("region", { name: "Studio overview" });
    expect(within(overview).getByText("27")).toBeInTheDocument();
    expect(within(overview).getByText("9")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Archived lodge" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Recycle Bin" }));
    expect(screen.getByRole("heading", { name: "Archived lodge" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Restore tour" }));
    expect(await screen.findByRole("heading", { name: "Recycle Bin is empty" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(`/api/v1/media/tours/${archivedId}/restore`, expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ authorization: `Bearer ${uploadKey}` }),
    }));
  });

  it("opens the five-format creation picker before starting a project", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ items: [] }));
    render(<App />);

    await user.click((await screen.findAllByRole("button", { name: "Create" }))[0]);
    const picker = screen.getByRole("dialog", { name: "What will you create today?" });
    expect(within(picker).getByText("Pick a format to get started — you can switch anytime.")).toBeInTheDocument();
    expect(within(picker).getByRole("button", { name: /Virtual Tour/ })).toBeInTheDocument();
    expect(within(picker).getByRole("button", { name: /Video Tour/ })).toBeInTheDocument();
    expect(within(picker).getByRole("button", { name: /Photo Slideshow/ })).toBeInTheDocument();
    expect(within(picker).getByRole("button", { name: /Vehicle Spin/ })).toBeInTheDocument();
    expect(within(picker).getByRole("button", { name: /Product Spin/ })).toBeInTheDocument();
    await user.click(within(picker).getByRole("button", { name: /Photo Slideshow/ }));
    const wizard = screen.getByRole("dialog", { name: "Name your tour" });
    expect(within(wizard).getByText("New Photo Slideshow")).toBeInTheDocument();
  });

  it("exposes the matching dashboard controls and creates an account-scoped collection", async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem("avirasphere-studio-access", uploadKey);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input) === "/api/v1/media/collections" && init?.method === "POST") {
        return json({ id: "66666666-6666-4666-8666-666666666666", name: "Featured properties", tourIds: [], createdAt: "2026-07-18T16:00:00.000Z", updatedAt: "2026-07-18T16:00:00.000Z" }, 201);
      }
      return json({ items: [] });
    });
    render(<App />);

    await screen.findByRole("heading", { name: "Your Tours" });
    expect(screen.getByPlaceholderText("Search tours, tags, addresses, etc.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Teams$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Marketplace/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Forum/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Account & billing" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Marketplace/ }));
    expect(screen.getByRole("dialog", { name: "Marketplace" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close Marketplace" }));

    await user.click(screen.getByRole("button", { name: "Create New Collection" }));
    const collection = screen.getByRole("dialog", { name: "Create New Collection" });
    await user.type(within(collection).getByLabelText("Collection name"), "Featured properties");
    await user.click(within(collection).getByRole("button", { name: "Create collection" }));
    expect(screen.getByRole("button", { name: /Featured properties/ })).toBePressed();
  });

  it("uses the CRM session as Studio access and shows the current Business Center project", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith("/api/v1/auth/session")) {
        return json({
          mode: "oidc",
          authenticated: true,
          principal: {
            subject: "crm-user-1",
            accountId: "dealer-account-42",
            name: "Jordan Dealer",
            email: "jordan@example.test",
          },
        });
      }
      if (url === "/api/v1/media/tours?includeArchived=1") return json({ items: [] });
      if (url === "/api/v1/media/analytics") return json({ totalViews: 0, viewsThisMonth: 0, byTour: {} });
      return json({ code: "not_found", message: "Not found" }, 404);
    });
    render(<App />);

    expect(await screen.findByText("Secure Business Center workspace")).toBeInTheDocument();
    expect(screen.getByText("dealer-account-42")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open account and billing" })).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Create" })[0]);
    await user.click(within(screen.getByRole("dialog", { name: "What will you create today?" })).getByRole("button", { name: /Virtual Tour/ }));
    const dialog = screen.getByRole("dialog", { name: "Name your tour" });
    expect(within(dialog).queryByLabelText("Studio access password")).not.toBeInTheDocument();
    expect(within(dialog).getByText(/belongs only to the current Business Center client account/)).toBeInTheDocument();
  });

  it("accepts the Business Center account_id launch parameter", async () => {
    window.history.replaceState({}, "", "/?account_id=dealer-account-42");
    let sessionRequest = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith("/api/v1/auth/session")) {
        sessionRequest = url;
        return json({
          mode: "oidc",
          authenticated: false,
          loginUrl: "/api/v1/auth/login?accountId=dealer-account-42&returnTo=%2F",
        });
      }
      if (url === "/api/v1/media/tours?includeArchived=1") return json({ items: [] });
      if (url === "/api/v1/media/analytics") return json({ totalViews: 0, viewsThisMonth: 0, byTour: {} });
      return json({ code: "not_found", message: "Not found" }, 404);
    });

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Open Studio from Business Center" })).toBeInTheDocument();
    const requestUrl = new URL(sessionRequest, "https://studio.avirasphere.test");
    expect(requestUrl.searchParams.get("accountId")).toBe("dealer-account-42");
    expect(requestUrl.searchParams.get("returnTo")).toBe("/?account_id=dealer-account-42");
  });

  it("uses the two-step New Tour flow to create a tour and upload a true 2:1 panorama", async () => {
    const user = userEvent.setup();
    const emptyTour = tour({ scenes: [], initialSceneId: null, coverUrl: null });
    const oneSceneTour = tour({ scenes: [scene(sceneAId, "showroom-pano", 0)] });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/v1/media/tours?includeArchived=1" && (!init?.method || init.method === "GET")) return json({ items: [] });
      if (url === "/api/v1/media/analytics") return json({ totalViews: 0, viewsThisMonth: 0, byTour: {} });
      if (url === "/api/v1/media/tours" && init?.method === "POST") return json(emptyTour, 201);
      if (url.endsWith("/scenes") && init?.method === "POST") return json(oneSceneTour, 201);
      if (url === `/api/v1/media/tours/${tourId}`) return json(oneSceneTour);
      return json({ code: "not_found", message: "Not found" }, 404);
    });
    render(<App />);

    await user.click((await screen.findAllByRole("button", { name: "Create" }))[0]);
    await user.click(within(screen.getByRole("dialog", { name: "What will you create today?" })).getByRole("button", { name: /Virtual Tour/ }));
    const dialog = screen.getByRole("dialog", { name: "Name your tour" });
    await user.type(within(dialog).getByLabelText("Tour name"), "Escalade interior");
    await user.type(within(dialog).getByLabelText("Stock number or VIN Optional"), "SYN-26001");
    await user.type(within(dialog).getByLabelText("Studio access password"), uploadKey);
    await user.click(within(dialog).getByRole("button", { name: /Next/ }));

    expect(screen.getByRole("dialog", { name: "Add your first scenes" })).toBeInTheDocument();
    await user.upload(screen.getByLabelText("Select tour media"), new File(["pano"], "showroom – pano.jpg", { type: "image/jpeg" }));
    expect(screen.getByText("showroom – pano.jpg")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Create Virtual Tour/ }));

    expect(await screen.findByLabelText("Tour title")).toHaveValue("Escalade interior");
    expect(window.location.pathname).toBe(`/studio/${tourId}`);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/media/tours", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ authorization: `Bearer ${uploadKey}` }),
    }));
    expect(fetchMock).toHaveBeenCalledWith(`/api/v1/media/tours/${tourId}/scenes`, expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ "content-type": "image/jpeg", "x-original-filename": encodeURIComponent("showroom – pano.jpg") }),
    }));
    expect(window.sessionStorage.getItem("avirasphere-studio-access")).toBe(uploadKey);
  });

  it("keeps a partially uploaded tour as a saved draft and retries only failed images", async () => {
    const user = userEvent.setup();
    const emptyTour = tour({ scenes: [], initialSceneId: null, coverUrl: null });
    const oneSceneTour = tour({ scenes: [scene(sceneAId, "driver", 0)] });
    const completeTour = tour();
    let uploadAttempt = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/v1/media/tours?includeArchived=1" && (!init?.method || init.method === "GET")) return json({ items: [] });
      if (url === "/api/v1/media/analytics") return json({ totalViews: 0, viewsThisMonth: 0, byTour: {} });
      if (url === "/api/v1/media/tours" && init?.method === "POST") return json(emptyTour, 201);
      if (url.endsWith("/scenes") && init?.method === "POST") {
        uploadAttempt += 1;
        if (uploadAttempt === 1) return json(oneSceneTour, 201);
        if (uploadAttempt === 2) return json({ code: "not_equirectangular", message: "The image is not a 2:1 equirectangular panorama." }, 422);
        return json(completeTour, 201);
      }
      if (url === `/api/v1/media/tours/${tourId}`) return json(completeTour);
      return json({ code: "not_found", message: "Not found" }, 404);
    });
    render(<App />);

    await user.click((await screen.findAllByRole("button", { name: "Create" }))[0]);
    await user.click(within(screen.getByRole("dialog", { name: "What will you create today?" })).getByRole("button", { name: /Virtual Tour/ }));
    const dialog = screen.getByRole("dialog", { name: "Name your tour" });
    await user.type(within(dialog).getByLabelText("Tour name"), "Escalade interior");
    await user.type(within(dialog).getByLabelText("Studio access password"), uploadKey);
    await user.click(within(dialog).getByRole("button", { name: /Next/ }));
    await user.upload(screen.getByLabelText("Select tour media"), [
      new File(["driver"], "driver.jpg", { type: "image/jpeg" }),
      new File(["rear"], "rear.jpg", { type: "image/jpeg" }),
    ]);
    await user.click(screen.getByRole("button", { name: /Create Virtual Tour/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("1 image needs attention");
    expect(screen.getByText("Uploaded to saved draft")).toBeInTheDocument();
    expect(screen.getByText("The image is not a 2:1 equirectangular panorama.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open saved draft" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Retry failed uploads/ }));

    expect(await screen.findByLabelText("Tour title")).toHaveValue("Escalade interior");
    expect(window.location.pathname).toBe(`/studio/${tourId}`);
    expect(uploadAttempt).toBe(3);
  });

  it("opens the Studio share modal with direct link and iframe embed code", async () => {
    const user = userEvent.setup();
    const published = tour({ status: "published", publishedAt: "2026-07-17T19:00:00.000Z", hasUnpublishedChanges: false });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ items: [published] }));
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Share" }));
    const dialog = screen.getByRole("dialog", { name: "Share" });
    expect(within(dialog).getByLabelText("Direct link")).toHaveValue(published.shareUrl);
    expect((within(dialog).getByLabelText("Embed code") as HTMLTextAreaElement).value).toContain(published.embedUrl);
    expect(within(dialog).getByRole("checkbox", { name: /Unbranded link/ })).not.toBeChecked();
    expect(within(dialog).getByRole("link", { name: "Facebook" })).toBeInTheDocument();
  });

  it("adds a scene-link hotspot and automatic linkback in the real multi-scene editor", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", `/studio/${tourId}`);
    window.sessionStorage.setItem("avirasphere-studio-access", uploadKey);
    let editorTour = tour();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input) === `/api/v1/media/tours/${tourId}` && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as TourRecord;
        editorTour = {
          ...editorTour,
          ...body,
          scenes: body.scenes.map((candidate) => ({ ...editorTour.scenes.find((sceneValue) => sceneValue.id === candidate.id)!, ...candidate })),
          hasUnpublishedChanges: true,
        };
        return json(editorTour);
      }
      return json(editorTour);
    });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Link Hotspot" }));
    const dialog = screen.getByRole("dialog", { name: "Link Hotspot" });
    expect(within(dialog).getByLabelText("Target scene")).toHaveValue(sceneBId);
    await user.click(within(dialog).getByRole("button", { name: "Add link" }));

    expect(await screen.findByText("Scene link and automatic linkback added.")).toBeInTheDocument();
    const patchCall = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(patchCall).toBeDefined();
    const update = JSON.parse(String(patchCall?.[1]?.body)) as TourRecord;
    expect(update.scenes[0].hotspots).toEqual([expect.objectContaining({ kind: "link", targetSceneId: sceneBId })]);
    expect(update.scenes[1].hotspots).toEqual([expect.objectContaining({ kind: "link", targetSceneId: sceneAId })]);
  });

  it("fast-renames vehicle scenes from the Studio scene manager", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", `/studio/${tourId}`);
    window.sessionStorage.setItem("avirasphere-studio-access", uploadKey);
    let editorTour = tour();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input) === `/api/v1/media/tours/${tourId}` && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as TourRecord;
        editorTour = {
          ...editorTour,
          ...body,
          scenes: body.scenes.map((candidate) => ({ ...editorTour.scenes.find((sceneValue) => sceneValue.id === candidate.id)!, ...candidate })),
          hasUnpublishedChanges: true,
        };
      }
      return json(editorTour);
    });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Fast Rename" }));
    const dialog = screen.getByRole("dialog", { name: "Fast Rename" });
    expect(within(dialog).getByText("Scene 1 of 2")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Exterior" }));
    await user.click(within(dialog).getByRole("button", { name: /Skip \/ Next/ }));
    await user.click(within(dialog).getByRole("button", { name: /Cargo Area/ }));
    await user.click(within(dialog).getByRole("button", { name: /Save all names/ }));

    expect(await screen.findByText("2 scene names saved.")).toBeInTheDocument();
    const patchCall = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    const update = JSON.parse(String(patchCall?.[1]?.body)) as TourRecord;
    expect(update.scenes.map((candidate) => candidate.title)).toEqual(["Exterior", "Cargo Area"]);
  });

  it("keeps every primary editor-rail control interactive", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", `/studio/${tourId}`);
    window.sessionStorage.setItem("avirasphere-studio-access", uploadKey);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json(tour()));
    render(<App />);

    expect(await screen.findByRole("button", { name: "Edit Tour" })).toBeInTheDocument();
    for (const name of ["Apps", "Brand Kit", "Lead Gen", "Settings", "Team", "AI Spin Centering"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Add Scenes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Infospot" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Apps" }));
    expect(screen.getByRole("searchbox", { name: "Search apps" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Floor Plans/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tour Flash/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Tour Flash/ }));
    expect(screen.getByRole("status")).toHaveTextContent(/not enabled for this account/);

    await user.click(screen.getByRole("button", { name: "AI Spin Centering" }));
    expect(screen.getByRole("region", { name: "AI Spin Centering panel" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit Tour" }));
    expect(screen.getByRole("button", { name: "Fast Rename" })).toBeInTheDocument();
  });

  it("configures Lead Gen and displays account-protected captured requests", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", `/studio/${tourId}`);
    window.sessionStorage.setItem("avirasphere-studio-access", uploadKey);
    let editorTour = tour();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === `/api/v1/media/tours/${tourId}/leads`) return json({ items: [{
        id: "lead-1",
        tourId,
        name: "Alex Client",
        email: "alex@example.test",
        phone: "",
        message: "Please call me.",
        createdAt: "2026-07-18T14:00:00.000Z",
        deliveryStatus: "delivered",
      }] });
      if (url === `/api/v1/media/tours/${tourId}` && init?.method === "PATCH") {
        editorTour = { ...editorTour, ...(JSON.parse(String(init.body)) as Partial<TourRecord>) };
        return json(editorTour);
      }
      return json(editorTour);
    });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Lead Gen" }));
    expect(await screen.findByText("Alex Client")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Enable Lead Capture/ }));
    await user.type(screen.getByLabelText("Where should lead notifications go?"), "leads@example.test");
    await user.clear(screen.getByLabelText("Viewer message"));
    await user.type(screen.getByLabelText("Viewer message"), "Ask us about this tour.");
    await user.clear(screen.getByLabelText("Request button label"));
    await user.type(screen.getByLabelText("Request button label"), "Request a callback");
    await user.click(screen.getByRole("button", { name: "Save Lead Capture" }));

    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true));
    const patchCall = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(JSON.parse(String(patchCall?.[1]?.body))).toEqual(expect.objectContaining({
      leadCapture: {
        enabled: true,
        destinationEmail: "leads@example.test",
        message: "Ask us about this tour.",
        buttonLabel: "Request a callback",
      },
    }));
  });

  it("opens the current unbranded website link from the Publish menu", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", `/studio/${tourId}`);
    window.sessionStorage.setItem("avirasphere-studio-access", uploadKey);
    const published = tour({ status: "published", publishedAt: "2026-07-17T20:00:00.000Z", hasUnpublishedChanges: false });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json(published));
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Publish options" }));
    await user.click(screen.getByRole("menuitem", { name: /MLS \/ unbranded link/ }));

    const dialog = screen.getByRole("dialog", { name: "Share" });
    expect(within(dialog).getByRole("checkbox", { name: /Unbranded link/ })).toBeChecked();
    expect(within(dialog).getByLabelText("Direct link")).toHaveValue(`${published.shareUrl}?clean=1`);
  });

  it("publishes an immutable revision and immediately exposes the share controls", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", `/studio/${tourId}`);
    window.sessionStorage.setItem("avirasphere-studio-access", uploadKey);
    const draft = tour();
    const published = tour({ status: "published", publishedAt: "2026-07-17T20:00:00.000Z", hasUnpublishedChanges: false, revisionId: "44444444-4444-4444-8444-444444444444" });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).endsWith("/publish") && init?.method === "POST") return json(published, 201);
      return json(draft);
    });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Publish" }));
    expect(await screen.findByRole("dialog", { name: "Share" })).toBeInTheDocument();
    expect(screen.getByText("Published revision is live and ready to share.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(`/api/v1/media/tours/${tourId}/publish`, expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ authorization: `Bearer ${uploadKey}` }),
    }));
  });

  it("waits for the latest serialized draft save before publishing", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", `/studio/${tourId}`);
    window.sessionStorage.setItem("avirasphere-studio-access", uploadKey);
    const draft = tour();
    const saved = tour({ title: "Updated Escalade interior" });
    const published = tour({ title: saved.title, status: "published", publishedAt: "2026-07-17T20:00:00.000Z", hasUnpublishedChanges: false, revisionId: "44444444-4444-4444-8444-444444444444" });
    const callOrder: string[] = [];
    let resolvePatch!: (response: Response) => void;
    const patchResponse = new Promise<Response>((resolve) => { resolvePatch = resolve; });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (init?.method === "PATCH") {
        callOrder.push("patch");
        return patchResponse;
      }
      if (String(input).endsWith("/publish") && init?.method === "POST") {
        callOrder.push("publish");
        return json(published, 201);
      }
      return json(draft);
    });
    render(<App />);

    const title = await screen.findByLabelText("Tour title");
    await user.clear(title);
    await user.type(title, saved.title);
    await user.tab();
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true));
    await user.click(screen.getByRole("button", { name: "Publish" }));
    expect(callOrder).toEqual(["patch"]);

    await act(async () => resolvePatch(json(saved)));
    expect(await screen.findByRole("dialog", { name: "Share" })).toBeInTheDocument();
    expect(callOrder).toEqual(["patch", "publish"]);
  });

  it("navigates between published scenes through spherical link hotspots", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", `/tour/${tourId}`);
    const driver = { ...scene(sceneAId, "Driver seat", 0), hotspots: [{ id: "to-rear", kind: "link" as const, label: "Rear cabin", yaw: 0, pitch: 0, targetSceneId: sceneBId }] };
    const published = tour({ status: "published", publishedAt: "2026-07-17T20:00:00.000Z", hasUnpublishedChanges: false, scenes: [driver, scene(sceneBId, "Rear cabin", 1)] });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json(published));
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Rear cabin" }));
    expect(screen.getByText("Rear cabin", { selector: ".viewer-title p" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Rear cabin/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("records a public view and saves a viewer lead request", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", `/tour/${tourId}`);
    const published = tour({
      status: "published",
      publishedAt: "2026-07-17T20:00:00.000Z",
      hasUnpublishedChanges: false,
      leadCapture: { enabled: true, message: "Ask us anything about this property.", buttonLabel: "Request a callback" },
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === `/api/v1/media/tours/${tourId}/public`) return json(published);
      if (url === `/api/v1/media/tours/${tourId}/views` && init?.method === "POST") return new Response(null, { status: 204 });
      if (url === `/api/v1/media/tours/${tourId}/leads` && init?.method === "POST") return json({ id: "lead-2", createdAt: "2026-07-18T15:00:00.000Z", deliveryStatus: "stored" }, 201);
      return json({ code: "not_found", message: "Not found" }, 404);
    });
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Request a callback" }));
    const dialog = screen.getByRole("dialog", { name: "Request a callback" });
    await user.type(within(dialog).getByLabelText("Name"), "Taylor Viewer");
    await user.type(within(dialog).getByLabelText("Email"), "taylor@example.test");
    await user.click(within(dialog).getByRole("button", { name: "Send request" }));

    expect(await within(dialog).findByText("Request received")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(`/api/v1/media/tours/${tourId}/views`, expect.objectContaining({ method: "POST" }));
    expect(fetchMock).toHaveBeenCalledWith(`/api/v1/media/tours/${tourId}/leads`, expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ name: "Taylor Viewer", email: "taylor@example.test", phone: "", message: "" }),
    }));
  });
});
