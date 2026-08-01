import type { InventoryItem } from "@avirasphere/contracts";

export interface TourView {
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number;
}

export type TourSceneKind = "panorama" | "spin" | "image";

export interface TourHotspot {
  readonly id: string;
  readonly kind: "link" | "info";
  readonly label: string;
  readonly yaw: number;
  readonly pitch: number;
  readonly targetSceneId?: string;
  readonly description?: string;
  readonly actionUrl?: string;
  readonly openInNewWindow?: boolean;
  readonly style?: "white" | "black" | "accent" | "glass";
}

export interface TourScene {
  readonly id: string;
  readonly title: string;
  readonly order: number;
  readonly createdAt: string;
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
  readonly previewUrl: string;
  readonly kind?: TourSceneKind;
  readonly frameUrls?: readonly string[];
  readonly frameCount?: number;
  readonly durationSeconds?: number;
  readonly initialView: TourView;
  readonly north: number;
  readonly hotspots: readonly TourHotspot[];
}

export interface GooglePublishedPhoto {
  readonly sceneId: string;
  readonly photoId: string;
  readonly shareLink: string;
  readonly mapsPublishStatus: string;
  readonly publishedAt: string;
}

export interface GooglePublication {
  readonly status: "publishing" | "partial" | "submitted";
  readonly placeId: string;
  readonly placeName: string;
  readonly formattedAddress: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly updatedAt: string;
  readonly photos: readonly GooglePublishedPhoto[];
  readonly errorCode?: string;
}

export interface TourLeadCapture {
  readonly enabled: boolean;
  readonly destinationEmail?: string;
  readonly message: string;
  readonly buttonLabel: string;
}

export interface TourLeadRecord {
  readonly id: string;
  readonly tourId: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string;
  readonly message: string;
  readonly createdAt: string;
  readonly deliveryStatus: "stored" | "delivered" | "delivery_failed";
}

export interface StudioAnalytics {
  readonly totalViews: number;
  readonly viewsThisMonth: number;
  readonly byTour: Readonly<Record<string, { readonly totalViews: number; readonly viewsThisMonth: number }>>;
}

export interface TourCollection {
  readonly id: string;
  readonly name: string;
  readonly tourIds: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TourRecord {
  readonly id: string;
  readonly title: string;
  readonly inventoryItemId: string;
  readonly stockNumber: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly publishedAt: string | null;
  readonly status: "draft" | "published";
  readonly hasUnpublishedChanges: boolean;
  readonly accent: string;
  readonly autoRotate: boolean;
  readonly sceneRibbon: boolean;
  readonly initialSceneId: string | null;
  readonly coverUrl: string | null;
  readonly shareUrl: string;
  readonly embedUrl: string;
  readonly scenes: readonly TourScene[];
  readonly archivedAt: string | null;
  readonly leadCapture: TourLeadCapture;
  readonly googlePublication?: GooglePublication;
  readonly legacy?: boolean;
  readonly revisionId?: string;
}

export interface TourUpdate {
  readonly title: string;
  readonly accent: string;
  readonly autoRotate: boolean;
  readonly sceneRibbon: boolean;
  readonly leadCapture: TourLeadCapture;
  readonly initialSceneId: string | null;
  readonly scenes: readonly Pick<TourScene, "id" | "title" | "order" | "initialView" | "north" | "hotspots">[];
}

interface TourListResponse {
  readonly items: readonly TourRecord[];
}

export interface PanoramaRecord {
  readonly id: string;
  readonly inventoryItemId: string;
  readonly stockNumber: string;
  readonly title: string;
  readonly createdAt: string;
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
  readonly previewUrl: string;
  readonly shareUrl: string;
  readonly embedUrl: string;
  readonly tour?: TourConfig;
}

export interface TourConfig {
  readonly accent: string;
  readonly autoRotate: boolean;
  readonly hotspots: readonly { readonly id: string; readonly label: string; readonly x: number; readonly y: number }[];
}

interface PanoramaListResponse {
  readonly items: readonly PanoramaRecord[];
}

interface ApiProblem {
  readonly code?: string;
  readonly message?: string;
}

export class MediaApiError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export interface StudioPrincipal {
  readonly subject: string;
  readonly accountId: string;
  readonly name: string;
  readonly email: string;
  readonly productNavbarDataUrl?: string;
}

export interface StudioNavigation {
  readonly dataUrl: string;
  readonly accountId: string;
  readonly appId: string;
}

export interface StudioSession {
  readonly mode: "oidc" | "access-key";
  readonly authenticated: boolean;
  readonly principal?: StudioPrincipal;
  readonly navigation?: StudioNavigation;
  readonly loginUrl?: string;
}

export const maximumPanoramaBytes = 200 * 1024 * 1024;
export const maximumSpinBytes = 500 * 1024 * 1024;

export function panoramaFileIssue(file: File): string | null {
  if (file.size <= 0) return "is empty";
  if (file.size > maximumPanoramaBytes) return "is larger than 200 MB";
  const hasJpegName = /\.jpe?g$/i.test(file.name);
  const hasJpegType = file.type === "image/jpeg" || file.type === "image/jpg";
  if (!hasJpegType && !(file.type === "" && hasJpegName)) return "is not a JPEG";
  return null;
}

export function sceneFileIssue(file: File, kind: TourSceneKind): string | null {
  if (kind === "panorama") return panoramaFileIssue(file);
  if (file.size <= 0) return "is empty";
  if (kind === "spin") {
    if (file.size > maximumSpinBytes) return "is larger than 500 MB";
    const videoName = /\.(mp4|mov)$/i.test(file.name);
    const videoType = file.type === "video/mp4" || file.type === "video/quicktime";
    if (!videoType && !(file.type === "" && videoName)) return "is not an MP4 or MOV video";
    return null;
  }
  if (file.size > maximumPanoramaBytes) return "is larger than 200 MB";
  const imageName = /\.(jpe?g|png)$/i.test(file.name);
  const imageType = file.type === "image/jpeg" || file.type === "image/jpg" || file.type === "image/png";
  if (!imageType && !(file.type === "" && imageName)) return "is not a JPEG or PNG image";
  return null;
}

export function sceneAccept(kind: TourSceneKind): string {
  if (kind === "spin") return "video/mp4,video/quicktime,.mp4,.mov";
  if (kind === "image") return "image/jpeg,image/png,.jpg,.jpeg,.png";
  return "image/jpeg,.jpg,.jpeg";
}

function sceneContentType(file: File, kind: TourSceneKind): string {
  if (kind === "spin") return file.type === "video/quicktime" || /\.mov$/i.test(file.name) ? "video/quicktime" : "video/mp4";
  if (kind === "image" && (file.type === "image/png" || /\.png$/i.test(file.name))) return "image/png";
  return "image/jpeg";
}

async function parseResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({})) as T & ApiProblem;
  if (!response.ok) {
    throw new MediaApiError(body.code ?? "media_api_error", body.message ?? "The tour request failed.");
  }
  return body;
}

function authorizationHeaders(uploadKey: string): Record<string, string> {
  return uploadKey ? { authorization: `Bearer ${uploadKey}` } : {};
}

function jsonHeaders(uploadKey: string): Record<string, string> {
  return {
    accept: "application/json",
    ...authorizationHeaders(uploadKey),
    "content-type": "application/json",
  };
}

export async function getStudioSession(accountId = "", returnTo = "/"): Promise<StudioSession> {
  const query = new URLSearchParams();
  if (accountId) query.set("accountId", accountId);
  if (returnTo) query.set("returnTo", returnTo);
  const suffix = query.size ? `?${query.toString()}` : "";
  try {
    const response = await fetch(`/api/v1/auth/session${suffix}`, {
      headers: { accept: "application/json" },
      credentials: "same-origin",
    });
    if (!response.ok) return { mode: "access-key", authenticated: false };
    const session = await response.clone().json().catch(() => null) as StudioSession | null;
    if (!session) return { mode: "access-key", authenticated: false };
    if ((session.mode !== "oidc" && session.mode !== "access-key") || typeof session.authenticated !== "boolean") {
      return { mode: "access-key", authenticated: false };
    }
    return session;
  } catch {
    return { mode: "access-key", authenticated: false };
  }
}

export async function logoutStudioSession(): Promise<void> {
  const response = await fetch("/api/v1/auth/logout", {
    method: "POST",
    headers: { accept: "application/json" },
    credentials: "same-origin",
  });
  if (!response.ok) await parseResponse<never>(response);
}

export async function listTours(signal?: AbortSignal, includeArchived = false): Promise<readonly TourRecord[]> {
  const response = await fetch(`/api/v1/media/tours${includeArchived ? "?includeArchived=1" : ""}`, { headers: { accept: "application/json" }, signal });
  return (await parseResponse<TourListResponse>(response)).items;
}

export async function getStudioAnalytics(signal?: AbortSignal): Promise<StudioAnalytics> {
  const response = await fetch("/api/v1/media/analytics", { headers: { accept: "application/json" }, signal });
  const analytics = await parseResponse<Partial<StudioAnalytics>>(response);
  return {
    totalViews: Number.isFinite(analytics.totalViews) ? Number(analytics.totalViews) : 0,
    viewsThisMonth: Number.isFinite(analytics.viewsThisMonth) ? Number(analytics.viewsThisMonth) : 0,
    byTour: analytics.byTour && typeof analytics.byTour === "object" ? analytics.byTour : {},
  };
}

export async function listTourCollections(signal?: AbortSignal): Promise<readonly TourCollection[]> {
  const response = await fetch("/api/v1/media/collections", { headers: { accept: "application/json" }, signal });
  const items = (await parseResponse<{ readonly items?: unknown }>(response)).items;
  if (!Array.isArray(items)) return [];
  return items.filter((item): item is TourCollection => Boolean(item && typeof item === "object" && "id" in item && "name" in item && "tourIds" in item && Array.isArray(item.tourIds)));
}

export async function createTourCollection(name: string, uploadKey: string): Promise<TourCollection> {
  const response = await fetch("/api/v1/media/collections", {
    method: "POST",
    headers: jsonHeaders(uploadKey),
    body: JSON.stringify({ name }),
  });
  return parseResponse<TourCollection>(response);
}

export async function updateTourCollection(collection: Pick<TourCollection, "id" | "name" | "tourIds">, uploadKey: string): Promise<TourCollection> {
  const response = await fetch(`/api/v1/media/collections/${encodeURIComponent(collection.id)}`, {
    method: "PATCH",
    headers: jsonHeaders(uploadKey),
    body: JSON.stringify({ name: collection.name, tourIds: collection.tourIds }),
  });
  return parseResponse<TourCollection>(response);
}

export async function deleteTourCollection(id: string, uploadKey: string): Promise<void> {
  const response = await fetch(`/api/v1/media/collections/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { accept: "application/json", ...authorizationHeaders(uploadKey) },
  });
  if (!response.ok) await parseResponse<never>(response);
}

export async function getTour(id: string, signal?: AbortSignal): Promise<TourRecord> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(id)}`, {
    headers: { accept: "application/json" },
    signal,
  });
  return parseResponse<TourRecord>(response);
}

export async function getPublicTour(id: string, signal?: AbortSignal): Promise<TourRecord> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(id)}/public`, {
    headers: { accept: "application/json" },
    signal,
  });
  return parseResponse<TourRecord>(response);
}

export async function recordTourView(id: string): Promise<void> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(id)}/views`, {
    method: "POST",
    headers: { accept: "application/json" },
  });
  if (!response.ok) await parseResponse<never>(response);
}

export async function submitTourLead(id: string, lead: { readonly name: string; readonly email: string; readonly phone: string; readonly message: string }): Promise<{ readonly id: string; readonly createdAt: string; readonly deliveryStatus: TourLeadRecord["deliveryStatus"] }> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(id)}/leads`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(lead),
  });
  return parseResponse<{ readonly id: string; readonly createdAt: string; readonly deliveryStatus: TourLeadRecord["deliveryStatus"] }>(response);
}

export async function listTourLeads(id: string, uploadKey: string, signal?: AbortSignal): Promise<readonly TourLeadRecord[]> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(id)}/leads`, {
    headers: { accept: "application/json", ...authorizationHeaders(uploadKey) },
    signal,
  });
  return (await parseResponse<{ readonly items: readonly TourLeadRecord[] }>(response)).items;
}

export async function createTour(title: string, stockNumber: string, uploadKey: string): Promise<TourRecord> {
  const inventoryItemId = stockNumber.trim().replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 80);
  const response = await fetch("/api/v1/media/tours", {
    method: "POST",
    headers: jsonHeaders(uploadKey),
    body: JSON.stringify({ title: title.trim(), stockNumber: stockNumber.trim(), inventoryItemId }),
  });
  return parseResponse<TourRecord>(response);
}

export async function uploadTourScene(
  tourId: string,
  file: File,
  uploadKey: string,
  title = file.name.replace(/\.[^.]+$/, ""),
  kind: TourSceneKind = "panorama",
): Promise<TourRecord> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(tourId)}/scenes`, {
    method: "POST",
    headers: {
      accept: "application/json",
      ...authorizationHeaders(uploadKey),
      "content-type": sceneContentType(file, kind),
      "x-original-filename": encodeURIComponent(file.name),
      "x-scene-title": encodeURIComponent(title),
      "x-scene-kind": kind,
    },
    body: file,
  });
  return parseResponse<TourRecord>(response);
}

export interface GoogleConnectionStatus {
  readonly configured: boolean;
  readonly connected: boolean;
  readonly missing: readonly string[];
  readonly redirectUri: string;
  readonly expiresAt: string | null;
  readonly scope: string;
}

export interface GooglePlace {
  readonly id: string;
  readonly displayName: string;
  readonly formattedAddress: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly googleMapsUri: string;
}

export async function getGoogleConnectionStatus(uploadKey: string, signal?: AbortSignal): Promise<GoogleConnectionStatus> {
  const response = await fetch("/api/v1/media/google/status", {
    headers: { accept: "application/json", ...authorizationHeaders(uploadKey) },
    signal,
  });
  return parseResponse<GoogleConnectionStatus>(response);
}

export async function beginGoogleConnection(uploadKey: string): Promise<string> {
  const response = await fetch("/api/v1/media/google/oauth/start", {
    method: "POST",
    headers: jsonHeaders(uploadKey),
    body: "{}",
  });
  return (await parseResponse<{ authorizationUrl: string }>(response)).authorizationUrl;
}

export async function disconnectGoogle(uploadKey: string): Promise<void> {
  const response = await fetch("/api/v1/media/google/oauth", {
    method: "DELETE",
    headers: { accept: "application/json", ...authorizationHeaders(uploadKey) },
  });
  if (!response.ok) await parseResponse<never>(response);
}

export async function searchGooglePlaces(query: string, uploadKey: string, signal?: AbortSignal): Promise<readonly GooglePlace[]> {
  const response = await fetch("/api/v1/media/google/places", {
    method: "POST",
    headers: jsonHeaders(uploadKey),
    body: JSON.stringify({ query }),
    signal,
  });
  return (await parseResponse<{ places: readonly GooglePlace[] }>(response)).places;
}

export async function publishTourToGoogle(tourId: string, place: GooglePlace, uploadKey: string): Promise<TourRecord> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(tourId)}/google/publish`, {
    method: "POST",
    headers: jsonHeaders(uploadKey),
    body: JSON.stringify({
      confirmed: true,
      placeId: place.id,
      placeName: place.displayName,
      formattedAddress: place.formattedAddress,
      latitude: place.latitude,
      longitude: place.longitude,
    }),
  });
  return parseResponse<TourRecord>(response);
}

export async function updateTour(id: string, update: TourUpdate, uploadKey: string): Promise<TourRecord> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: jsonHeaders(uploadKey),
    body: JSON.stringify(update),
  });
  return parseResponse<TourRecord>(response);
}

export async function publishTour(id: string, uploadKey: string): Promise<TourRecord> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(id)}/publish`, {
    method: "POST",
    headers: { accept: "application/json", ...authorizationHeaders(uploadKey) },
  });
  return parseResponse<TourRecord>(response);
}

export async function cloneTour(id: string, uploadKey: string): Promise<TourRecord> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(id)}/clone`, {
    method: "POST",
    headers: { accept: "application/json", ...authorizationHeaders(uploadKey) },
  });
  return parseResponse<TourRecord>(response);
}

export async function archiveTour(id: string, uploadKey: string): Promise<void> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { accept: "application/json", ...authorizationHeaders(uploadKey) },
  });
  if (!response.ok) await parseResponse<never>(response);
}

export async function restoreTour(id: string, uploadKey: string): Promise<TourRecord> {
  const response = await fetch(`/api/v1/media/tours/${encodeURIComponent(id)}/restore`, {
    method: "POST",
    headers: { accept: "application/json", ...authorizationHeaders(uploadKey) },
  });
  return parseResponse<TourRecord>(response);
}

export async function listPanoramas(inventoryItemId: string, signal?: AbortSignal): Promise<readonly PanoramaRecord[]> {
  const response = await fetch(`/api/v1/media/panoramas?inventoryItemId=${encodeURIComponent(inventoryItemId)}`, {
    headers: { accept: "application/json" },
    signal,
  });
  return (await parseResponse<PanoramaListResponse>(response)).items;
}

export async function getPanorama(id: string, signal?: AbortSignal): Promise<PanoramaRecord> {
  const response = await fetch(`/api/v1/media/panoramas/${encodeURIComponent(id)}`, {
    headers: { accept: "application/json" },
    signal,
  });
  return parseResponse<PanoramaRecord>(response);
}

export async function uploadPanorama(
  file: File,
  item: InventoryItem,
  uploadKey: string,
  title: string,
  tour: TourConfig,
): Promise<PanoramaRecord> {
  const response = await fetch("/api/v1/media/panoramas", {
    method: "POST",
    headers: {
      ...authorizationHeaders(uploadKey),
      "content-type": "image/jpeg",
      "x-inventory-item-id": item.id,
      "x-stock-number": item.stockNumber,
      "x-original-filename": encodeURIComponent(file.name),
      "x-panorama-title": encodeURIComponent(title.trim()),
      "x-tour-config": encodeURIComponent(JSON.stringify(tour)),
    },
    body: file,
  });
  return parseResponse<PanoramaRecord>(response);
}
