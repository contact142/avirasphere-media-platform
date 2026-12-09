import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { execFile } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { basename, join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import sharp from "sharp";
import {
  handleStudioAuthRoute,
  readStudioSession,
  StudioAuthError,
  type StudioOidcOptions,
  type StudioPrincipal,
} from "./studioAuth.js";
import { handleAccountPartnerRoute } from "./accountPartner.js";

const MAX_SOURCE_BYTES = 200 * 1024 * 1024;
const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
const MAX_JSON_BYTES = 96 * 1024;
const MIN_PANORAMA_WIDTH = 2048;
const MIN_ASPECT = 1.9;
const MAX_ASPECT = 2.1;
const GOOGLE_MIN_WIDTH = 3840;
const GOOGLE_MIN_HEIGHT = 1920;
const GOOGLE_MAX_BYTES = 75 * 1024 * 1024;
const GOOGLE_SCOPE = "https://www.googleapis.com/auth/streetviewpublish";
const UUID_PATTERN = /^[a-f0-9-]{36}$/;
const execFileAsync = promisify(execFile);

export type TourSceneKind = "panorama" | "spin" | "image";

export interface TourView {
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number;
}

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
  readonly kind: TourSceneKind;
  readonly frameUrls?: readonly string[];
  readonly frameCount?: number;
  readonly durationSeconds?: number;
  readonly initialView: TourView;
  readonly north: number;
  readonly hotspots: readonly TourHotspot[];
}

interface StoredTourScene extends TourScene {
  readonly originalFileName: string;
  readonly sha256: string;
  readonly sourceUrl: string;
  readonly sourceFileName?: string;
  readonly sourceMimeType?: string;
  readonly assetTourId?: string;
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

interface StoredTour extends Omit<TourRecord, "status" | "coverUrl" | "scenes" | "legacy" | "revisionId" | "archivedAt"> {
  readonly accountId?: string;
  readonly activeRevisionId: string | null;
  readonly archivedAt?: string;
  readonly scenes: readonly StoredTourScene[];
}

export interface TourConfig {
  readonly accent: string;
  readonly autoRotate: boolean;
  readonly hotspots: readonly { readonly id: string; readonly label: string; readonly x: number; readonly y: number }[];
}

const DEFAULT_TOUR_CONFIG: TourConfig = { accent: "#1769ff", autoRotate: false, hotspots: [] };
const DEFAULT_LEAD_CAPTURE: TourLeadCapture = {
  enabled: false,
  message: "To receive more information, enter your details below.",
  buttonLabel: "Request Information",
};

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
  readonly tour: TourConfig;
}

interface StoredPanorama extends Omit<PanoramaRecord, "tour"> {
  readonly tour?: TourConfig;
  readonly originalFileName: string;
  readonly sha256: string;
  readonly sourceUrl: string;
}

export interface MediaServerOptions {
  readonly dataDir: string;
  readonly uploadKey: string;
  readonly publicOrigin: string;
  readonly oidc?: StudioOidcOptions;
  readonly legacyAccountId?: string;
  readonly googleClientId?: string;
  readonly googleClientSecret?: string;
  readonly googleMapsApiKey?: string;
  readonly googleRedirectUri?: string;
  readonly leadWebhookUrl?: string;
  readonly leadWebhookSecret?: string;
  readonly outboundFetch?: typeof fetch;
  readonly spinProcessor?: SpinProcessor;
}

export interface SpinProcessingResult {
  readonly width: number;
  readonly height: number;
  readonly durationSeconds: number;
  readonly frameFileNames: readonly string[];
}

export type SpinProcessor = (sourcePath: string, framesDir: string) => Promise<SpinProcessingResult>;

interface GoogleTokenSet {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAt: number;
  readonly scope: string;
  readonly tokenType: string;
}

interface GoogleOauthState {
  readonly expiresAt: number;
  readonly accountId: string | null;
}

const googleOauthStates = new Map<string, GoogleOauthState>();

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

function secureHeaders(contentType: string): Record<string, string> {
  return {
    "cache-control": "no-store",
    "content-type": contentType,
    "cross-origin-resource-policy": "same-site",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  };
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, secureHeaders("application/json; charset=utf-8"));
  response.end(JSON.stringify(body));
}

function sendError(response: ServerResponse, error: unknown): void {
  const problem = error instanceof HttpError || error instanceof StudioAuthError
    ? error
    : new HttpError(500, "internal_error", "The media service could not complete the request.");
  sendJson(response, problem.status, { code: problem.code, message: problem.message });
}

function header(request: IncomingMessage, name: string): string {
  const value = request.headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function requireHeader(request: IncomingMessage, name: string, pattern: RegExp, maxLength: number): string {
  const value = header(request, name).trim();
  if (!value || value.length > maxLength || !pattern.test(value)) {
    throw new HttpError(400, "invalid_metadata", `${name} is missing or invalid.`);
  }
  return value;
}

function requireFileName(request: IncomingMessage): string {
  const encoded = header(request, "x-original-filename").trim();
  if (!encoded || encoded.length > 4096) {
    throw new HttpError(400, "invalid_metadata", "x-original-filename is missing or invalid.");
  }
  let value = "";
  try {
    value = decodeURIComponent(encoded).normalize("NFC").trim();
  } catch {
    throw new HttpError(400, "invalid_metadata", "x-original-filename is missing or invalid.");
  }
  if (!value || value.length > 180 || /[/\\\u0000-\u001f\u007f]/.test(value)) {
    throw new HttpError(400, "invalid_metadata", "x-original-filename is missing or invalid.");
  }
  return basename(value);
}

function isAuthorized(request: IncomingMessage, expectedKey: string): boolean {
  if (expectedKey.length < 24) return false;
  const prefix = "Bearer ";
  const authorization = header(request, "authorization");
  if (!authorization.startsWith(prefix)) return false;
  const supplied = Buffer.from(authorization.slice(prefix.length));
  const expected = Buffer.from(expectedKey);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

type StudioAuthorization =
  | { readonly kind: "access-key"; readonly principal: null }
  | { readonly kind: "session"; readonly principal: StudioPrincipal };

function requireAuthorization(request: IncomingMessage, options: MediaServerOptions): StudioAuthorization {
  if (isAuthorized(request, options.uploadKey)) return { kind: "access-key", principal: null };
  const principal = readStudioSession(request, options.oidc);
  if (principal) {
    const requestOrigin = header(request, "origin");
    const mutating = request.method !== "GET" && request.method !== "HEAD";
    if ((mutating && !requestOrigin) || (requestOrigin && requestOrigin !== new URL(options.publicOrigin).origin)) {
      throw new HttpError(403, "invalid_origin", "The Studio request origin is invalid.");
    }
    return { kind: "session", principal };
  }
  throw new HttpError(
    401,
    options.oidc ? "studio_session_required" : "upload_unauthorized",
    options.oidc ? "Sign in through Avirasphere Business Center to access this Studio project." : "A valid Studio access password is required.",
  );
}

function tourAccountId(tour: StoredTour, options: MediaServerOptions): string | null {
  return tour.accountId ?? options.legacyAccountId ?? null;
}

function requireTourAccess(tour: StoredTour, authorization: StudioAuthorization, options: MediaServerOptions): void {
  if (authorization.kind === "access-key") return;
  if (tourAccountId(tour, options) !== authorization.principal.accountId) {
    throw new HttpError(404, "not_found", "Tour not found.");
  }
}

function authorizationAccountId(authorization: StudioAuthorization): string | null {
  return authorization.kind === "session" ? authorization.principal.accountId : null;
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  if (header(request, "content-type").split(";", 1)[0] !== "application/json") {
    throw new HttpError(415, "unsupported_media", "This route accepts application/json.");
  }
  const declared = Number(header(request, "content-length"));
  if (!Number.isSafeInteger(declared) || declared <= 0 || declared > MAX_JSON_BYTES) {
    throw new HttpError(413, "invalid_size", "The request body is missing or too large.");
  }
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request) {
    const value = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += value.length;
    if (bytes > MAX_JSON_BYTES) throw new HttpError(413, "invalid_size", "The request body is too large.");
    chunks.push(value);
  }
  if (bytes !== declared) throw new HttpError(400, "length_mismatch", "Request length did not match the body.");
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new HttpError(400, "invalid_json", "The request body is not valid JSON.");
  }
}

function objectValue(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "invalid_tour", "Tour data is invalid.");
  }
  return value as Record<string, unknown>;
}

function cleanText(value: unknown, label: string, maxLength: number, required = true): string {
  if (typeof value !== "string") {
    if (!required && (value === undefined || value === null)) return "";
    throw new HttpError(400, "invalid_tour", `${label} is invalid.`);
  }
  const cleaned = value.trim();
  if ((required && !cleaned) || cleaned.length > maxLength || /[\u0000-\u001f]/.test(cleaned)) {
    throw new HttpError(400, "invalid_tour", `${label} is invalid.`);
  }
  return cleaned;
}

function boundedNumber(value: unknown, label: string, minimum: number, maximum: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
    throw new HttpError(400, "invalid_tour", `${label} is invalid.`);
  }
  return value;
}

function cleanHttpUrl(value: unknown, label: string, maxLength: number, required = false): string {
  const cleaned = cleanText(value, label, maxLength, required);
  if (!cleaned) return "";
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("protocol");
    return parsed.toString();
  } catch {
    throw new HttpError(400, "invalid_tour", `${label} must be a valid HTTP or HTTPS URL.`);
  }
}

function parseView(value: unknown): TourView {
  const input = objectValue(value);
  return {
    yaw: boundedNumber(input.yaw, "View yaw", -180, 180),
    pitch: boundedNumber(input.pitch, "View pitch", -89, 89),
    fov: boundedNumber(input.fov, "View field of view", 38, 90),
  };
}

function parseHotspot(value: unknown, sceneIds: ReadonlySet<string>): TourHotspot {
  const input = objectValue(value);
  const id = cleanText(input.id, "Hotspot ID", 80);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new HttpError(400, "invalid_tour", "Hotspot ID is invalid.");
  if (input.kind !== "link" && input.kind !== "info") throw new HttpError(400, "invalid_tour", "Hotspot kind is invalid.");
  const hotspot: TourHotspot = {
    id,
    kind: input.kind,
    label: cleanText(input.label, "Hotspot label", 80),
    yaw: boundedNumber(input.yaw, "Hotspot yaw", -180, 180),
    pitch: boundedNumber(input.pitch, "Hotspot pitch", -89, 89),
  };
  if (input.kind === "link") {
    const targetSceneId = cleanText(input.targetSceneId, "Target scene", 80);
    if (!sceneIds.has(targetSceneId)) throw new HttpError(400, "broken_scene_link", "A hotspot target is not in this tour.");
    return { ...hotspot, targetSceneId };
  }
  const description = cleanText(input.description, "Infospot description", 500, false);
  const actionUrl = cleanHttpUrl(input.actionUrl, "Infospot link", 1_000, false);
  const style = input.style === undefined ? "white" : input.style;
  if (style !== "white" && style !== "black" && style !== "accent" && style !== "glass") {
    throw new HttpError(400, "invalid_tour", "Infospot style is invalid.");
  }
  if (input.openInNewWindow !== undefined && typeof input.openInNewWindow !== "boolean") {
    throw new HttpError(400, "invalid_tour", "Infospot link behavior is invalid.");
  }
  return {
    ...hotspot,
    ...(description ? { description } : {}),
    ...(actionUrl ? { actionUrl, openInNewWindow: input.openInNewWindow !== false } : {}),
    style,
  };
}

function publicRecord(record: StoredPanorama): PanoramaRecord {
  const { originalFileName: _originalFileName, sha256: _sha256, sourceUrl: _sourceUrl, ...safe } = record;
  return { ...safe, tour: record.tour ?? DEFAULT_TOUR_CONFIG };
}

function publicScene(record: StoredTourScene): TourScene {
  const {
    originalFileName: _originalFileName,
    sha256: _sha256,
    sourceUrl: _sourceUrl,
    sourceFileName: _sourceFileName,
    sourceMimeType: _sourceMimeType,
    assetTourId: _assetTourId,
    ...safe
  } = record;
  return { ...safe, kind: record.kind ?? "panorama" };
}

function parseTourConfig(request: IncomingMessage): TourConfig {
  const raw = header(request, "x-tour-config");
  if (!raw) return DEFAULT_TOUR_CONFIG;
  if (raw.length > 8_192) throw new HttpError(400, "invalid_tour_config", "Tour configuration is too large.");
  try {
    const value = JSON.parse(decodeURIComponent(raw)) as { accent?: unknown; autoRotate?: unknown; hotspots?: unknown };
    if (typeof value.accent !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value.accent) || typeof value.autoRotate !== "boolean" || !Array.isArray(value.hotspots) || value.hotspots.length > 12) throw new Error("invalid");
    const hotspots = value.hotspots.map((candidate, index) => {
      const hotspot = candidate as { id?: unknown; label?: unknown; x?: unknown; y?: unknown };
      if (typeof hotspot.label !== "string" || hotspot.label.trim().length === 0 || hotspot.label.length > 80 || typeof hotspot.x !== "number" || hotspot.x < 0 || hotspot.x > 100 || typeof hotspot.y !== "number" || hotspot.y < 0 || hotspot.y > 100) throw new Error("invalid");
      return { id: typeof hotspot.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(hotspot.id) ? hotspot.id : `hotspot-${index + 1}`, label: hotspot.label.trim(), x: hotspot.x, y: hotspot.y };
    });
    return { accent: value.accent.toLowerCase(), autoRotate: value.autoRotate, hotspots };
  } catch {
    throw new HttpError(400, "invalid_tour_config", "Tour configuration is invalid.");
  }
}

async function readRecord(dataDir: string, id: string): Promise<StoredPanorama> {
  if (!UUID_PATTERN.test(id)) throw new HttpError(404, "not_found", "Panorama not found.");
  try {
    return JSON.parse(await readFile(join(dataDir, "records", `${id}.json`), "utf8")) as StoredPanorama;
  } catch {
    throw new HttpError(404, "not_found", "Panorama not found.");
  }
}

async function listRecords(dataDir: string, inventoryItemId: string | null): Promise<PanoramaRecord[]> {
  const recordsDir = join(dataDir, "records");
  await mkdir(recordsDir, { recursive: true, mode: 0o700 });
  const names = (await readdir(recordsDir)).filter((name) => name.endsWith(".json"));
  const records = await Promise.all(names.map(async (name) => {
    try {
      return JSON.parse(await readFile(join(recordsDir, name), "utf8")) as StoredPanorama;
    } catch {
      return null;
    }
  }));
  return records
    .filter((record): record is StoredPanorama => record !== null && (!inventoryItemId || record.inventoryItemId === inventoryItemId))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .map(publicRecord);
}

function publicTour(record: StoredTour, includePrivateSettings = true): TourRecord {
  const leadCapture = record.leadCapture ?? DEFAULT_LEAD_CAPTURE;
  return {
    id: record.id,
    title: record.title,
    inventoryItemId: record.inventoryItemId,
    stockNumber: record.stockNumber,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    publishedAt: record.publishedAt,
    status: record.activeRevisionId ? "published" : "draft",
    hasUnpublishedChanges: record.hasUnpublishedChanges,
    accent: record.accent,
    autoRotate: record.autoRotate,
    sceneRibbon: record.sceneRibbon,
    initialSceneId: record.initialSceneId,
    coverUrl: record.scenes[0]?.previewUrl ?? null,
    shareUrl: record.shareUrl,
    embedUrl: record.embedUrl,
    scenes: record.scenes.map(publicScene),
    archivedAt: record.archivedAt ?? null,
    leadCapture: includePrivateSettings
      ? leadCapture
      : { enabled: leadCapture.enabled, message: leadCapture.message, buttonLabel: leadCapture.buttonLabel },
    ...(record.googlePublication ? { googlePublication: record.googlePublication } : {}),
  };
}

function legacyTour(record: StoredPanorama, origin: string): TourRecord {
  const tour = record.tour ?? DEFAULT_TOUR_CONFIG;
  const scene: TourScene = {
    id: record.id,
    title: record.title,
    order: 0,
    createdAt: record.createdAt,
    width: record.width,
    height: record.height,
    byteSize: record.byteSize,
    previewUrl: record.previewUrl,
    kind: "panorama",
    initialView: { yaw: 0, pitch: 0, fov: 72 },
    north: 0,
    hotspots: tour.hotspots.map((hotspot) => ({
      id: hotspot.id,
      kind: "info",
      label: hotspot.label,
      yaw: Math.max(-180, Math.min(180, (hotspot.x - 50) * 3.6)),
      pitch: Math.max(-89, Math.min(89, (50 - hotspot.y) * 1.78)),
    })),
  };
  return {
    id: record.id,
    title: record.title,
    inventoryItemId: record.inventoryItemId,
    stockNumber: record.stockNumber,
    createdAt: record.createdAt,
    updatedAt: record.createdAt,
    publishedAt: record.createdAt,
    status: "published",
    hasUnpublishedChanges: false,
    accent: tour.accent,
    autoRotate: tour.autoRotate,
    sceneRibbon: true,
    initialSceneId: scene.id,
    coverUrl: scene.previewUrl,
    shareUrl: `${origin}/tour/${record.id}`,
    embedUrl: `${origin}/tour/${record.id}?embed=1`,
    scenes: [scene],
    archivedAt: null,
    leadCapture: DEFAULT_LEAD_CAPTURE,
    legacy: true,
  };
}

async function readTour(dataDir: string, id: string, includeArchived = false): Promise<StoredTour> {
  if (!UUID_PATTERN.test(id)) throw new HttpError(404, "not_found", "Tour not found.");
  try {
    const tour = JSON.parse(await readFile(join(dataDir, "tours", `${id}.json`), "utf8")) as StoredTour;
    if (tour.archivedAt && !includeArchived) throw new Error("archived");
    return tour;
  } catch {
    throw new HttpError(404, "not_found", "Tour not found.");
  }
}

async function writeTour(dataDir: string, tour: StoredTour): Promise<void> {
  const toursDir = join(dataDir, "tours");
  await mkdir(toursDir, { recursive: true, mode: 0o700 });
  const temporary = join(toursDir, `${tour.id}.${randomUUID()}.tmp`);
  await writeFile(temporary, JSON.stringify(tour, null, 2), { mode: 0o600, flag: "wx" });
  await rename(temporary, join(toursDir, `${tour.id}.json`));
}

async function listStoredTours(dataDir: string, includeArchived = false): Promise<StoredTour[]> {
  const toursDir = join(dataDir, "tours");
  await mkdir(toursDir, { recursive: true, mode: 0o700 });
  const names = (await readdir(toursDir)).filter((name) => name.endsWith(".json"));
  const tours = await Promise.all(names.map(async (name) => {
    try {
      return JSON.parse(await readFile(join(toursDir, name), "utf8")) as StoredTour;
    } catch {
      return null;
    }
  }));
  return tours.filter((tour): tour is StoredTour => tour !== null && (includeArchived || !tour.archivedAt));
}

async function listTours(options: MediaServerOptions, authorization?: StudioAuthorization, includeArchived = false): Promise<TourRecord[]> {
  const origin = options.publicOrigin.replace(/\/$/, "");
  const [storedTours, legacyRecords] = await Promise.all([
    listStoredTours(options.dataDir, includeArchived),
    listRecords(options.dataDir, null),
  ]);
  const accountId = authorization?.kind === "session" ? authorization.principal.accountId : null;
  return [
    ...storedTours
      .filter((tour) => !accountId || tourAccountId(tour, options) === accountId)
      .map((tour) => publicTour(tour)),
    ...legacyRecords
      .filter(() => !accountId || options.legacyAccountId === accountId)
      .map((record) => legacyTour(record as StoredPanorama, origin)),
  ].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

const collectionQueues = new Map<string, Promise<unknown>>();

function collectionScope(authorization?: StudioAuthorization): string {
  if (!authorization || authorization.kind === "access-key") return "local";
  return createHash("sha256").update(authorization.principal.accountId).digest("hex").slice(0, 32);
}

function collectionPath(options: MediaServerOptions, authorization?: StudioAuthorization): string {
  return join(options.dataDir, "collections", `${collectionScope(authorization)}.json`);
}

async function readCollections(options: MediaServerOptions, authorization?: StudioAuthorization): Promise<TourCollection[]> {
  try {
    const parsed = JSON.parse(await readFile(collectionPath(options, authorization), "utf8")) as unknown;
    if (!Array.isArray(parsed)) throw new Error("invalid collection store");
    return parsed.filter((value): value is TourCollection => Boolean(
      value
      && typeof value === "object"
      && "id" in value
      && typeof value.id === "string"
      && UUID_PATTERN.test(value.id)
      && "name" in value
      && typeof value.name === "string"
      && "tourIds" in value
      && Array.isArray(value.tourIds)
      && value.tourIds.every((id: unknown) => typeof id === "string" && UUID_PATTERN.test(id))
      && "createdAt" in value
      && typeof value.createdAt === "string"
      && "updatedAt" in value
      && typeof value.updatedAt === "string",
    ));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new HttpError(500, "collections_unavailable", "Tour collections could not be read.");
  }
}

async function writeCollections(options: MediaServerOptions, authorization: StudioAuthorization | undefined, collections: readonly TourCollection[]): Promise<void> {
  const directory = join(options.dataDir, "collections");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = collectionPath(options, authorization);
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(collections, null, 2), { mode: 0o600, flag: "wx" });
  await rename(temporary, path);
}

async function withCollectionLock<T>(options: MediaServerOptions, authorization: StudioAuthorization | undefined, task: () => Promise<T>): Promise<T> {
  const key = `${options.dataDir}:${collectionScope(authorization)}`;
  const previous = collectionQueues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  collectionQueues.set(key, next);
  try {
    return await next;
  } finally {
    if (collectionQueues.get(key) === next) collectionQueues.delete(key);
  }
}

async function createCollection(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions): Promise<void> {
  const authorization = requireAuthorization(request, options);
  const body = objectValue(await readJson(request));
  const name = cleanText(body.name, "Collection name", 80);
  const created = await withCollectionLock(options, authorization, async () => {
    const collections = await readCollections(options, authorization);
    if (collections.some((collection) => collection.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      throw new HttpError(409, "collection_exists", "A collection with that name already exists.");
    }
    const now = new Date().toISOString();
    const collection: TourCollection = { id: randomUUID(), name, tourIds: [], createdAt: now, updatedAt: now };
    await writeCollections(options, authorization, [...collections, collection]);
    return collection;
  });
  sendJson(response, 201, created);
}

async function updateCollection(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions, collectionId: string): Promise<void> {
  const authorization = requireAuthorization(request, options);
  const body = objectValue(await readJson(request));
  const tourIds = body.tourIds;
  if (!Array.isArray(tourIds) || tourIds.length > 500 || tourIds.some((id) => typeof id !== "string" || !UUID_PATTERN.test(id))) {
    throw new HttpError(400, "invalid_collection", "Collection tour IDs are invalid.");
  }
  const uniqueTourIds = [...new Set(tourIds as string[])];
  for (const tourId of uniqueTourIds) {
    const tour = await readTour(options.dataDir, tourId);
    requireTourAccess(tour, authorization, options);
  }
  const updated = await withCollectionLock(options, authorization, async () => {
    const collections = await readCollections(options, authorization);
    const existing = collections.find((collection) => collection.id === collectionId);
    if (!existing) throw new HttpError(404, "not_found", "Collection not found.");
    const name = body.name === undefined ? existing.name : cleanText(body.name, "Collection name", 80);
    if (collections.some((collection) => collection.id !== collectionId && collection.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      throw new HttpError(409, "collection_exists", "A collection with that name already exists.");
    }
    const collection: TourCollection = { ...existing, name, tourIds: uniqueTourIds, updatedAt: new Date().toISOString() };
    await writeCollections(options, authorization, collections.map((candidate) => candidate.id === collectionId ? collection : candidate));
    return collection;
  });
  sendJson(response, 200, updated);
}

async function deleteCollection(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions, collectionId: string): Promise<void> {
  const authorization = requireAuthorization(request, options);
  await withCollectionLock(options, authorization, async () => {
    const collections = await readCollections(options, authorization);
    if (!collections.some((collection) => collection.id === collectionId)) throw new HttpError(404, "not_found", "Collection not found.");
    await writeCollections(options, authorization, collections.filter((collection) => collection.id !== collectionId));
  });
  response.writeHead(204, secureHeaders("application/json; charset=utf-8"));
  response.end();
}

async function createTour(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions): Promise<void> {
  const authorization = requireAuthorization(request, options);
  const body = objectValue(await readJson(request));
  const title = cleanText(body.title, "Tour title", 120);
  const stockNumber = cleanText(body.stockNumber, "Stock number", 50, false);
  let inventoryItemId = cleanText(body.inventoryItemId, "Inventory item ID", 80, false);
  if (inventoryItemId && !/^[A-Za-z0-9_-]+$/.test(inventoryItemId)) {
    throw new HttpError(400, "invalid_tour", "Inventory item ID is invalid.");
  }
  if (!inventoryItemId) inventoryItemId = stockNumber.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 80) || `tour-${Date.now()}`;
  const now = new Date().toISOString();
  const id = randomUUID();
  const origin = options.publicOrigin.replace(/\/$/, "");
  const tour: StoredTour = {
    id,
    ...(authorizationAccountId(authorization) ? { accountId: authorizationAccountId(authorization)! } : {}),
    title,
    inventoryItemId,
    stockNumber,
    createdAt: now,
    updatedAt: now,
    publishedAt: null,
    activeRevisionId: null,
    hasUnpublishedChanges: true,
    accent: "#6757e7",
    autoRotate: false,
    sceneRibbon: true,
    initialSceneId: null,
    shareUrl: `${origin}/tour/${id}`,
    embedUrl: `${origin}/tour/${id}?embed=1`,
    leadCapture: DEFAULT_LEAD_CAPTURE,
    scenes: [],
  };
  await writeTour(options.dataDir, tour);
  sendJson(response, 201, publicTour(tour));
}

async function writeSource(request: IncomingMessage, temporaryPath: string, maximumBytes = MAX_SOURCE_BYTES, label = "Media"): Promise<{ bytes: number; sha256: string }> {
  const declaredLength = Number(header(request, "content-length"));
  if (!Number.isSafeInteger(declaredLength) || declaredLength <= 0 || declaredLength > maximumBytes) {
    throw new HttpError(413, "invalid_size", `${label} must be between 1 byte and ${Math.floor(maximumBytes / 1024 / 1024)} MB.`);
  }
  let bytes = 0;
  const digest = createHash("sha256");
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > maximumBytes) {
        callback(new HttpError(413, "invalid_size", `${label} exceeds ${Math.floor(maximumBytes / 1024 / 1024)} MB.`));
        return;
      }
      digest.update(chunk);
      callback(null, chunk);
    },
  });
  await pipeline(request, limiter, createWriteStream(temporaryPath, { flags: "wx", mode: 0o600 }));
  if (bytes !== declaredLength) throw new HttpError(400, "length_mismatch", "Upload length did not match the request.");
  return { bytes, sha256: digest.digest("hex") };
}

async function validatePanorama(temporaryPath: string): Promise<{ width: number; height: number }> {
  const metadata = await sharp(temporaryPath, { failOn: "warning", limitInputPixels: 268_402_689 }).metadata();
  if (metadata.format !== "jpeg" || !metadata.width || !metadata.height) {
    throw new HttpError(415, "invalid_jpeg", "The uploaded file is not a readable JPEG panorama.");
  }
  const aspect = metadata.width / metadata.height;
  if (metadata.width < MIN_PANORAMA_WIDTH || aspect < MIN_ASPECT || aspect > MAX_ASPECT) {
    throw new HttpError(422, "not_equirectangular", "A stitched panorama must be at least 2048px wide with an approximately 2:1 aspect ratio.");
  }
  return { width: metadata.width, height: metadata.height };
}

async function validateStillImage(temporaryPath: string): Promise<{ width: number; height: number }> {
  const metadata = await sharp(temporaryPath, { failOn: "warning", limitInputPixels: 268_402_689 }).metadata();
  if ((metadata.format !== "jpeg" && metadata.format !== "png") || !metadata.width || !metadata.height) {
    throw new HttpError(415, "invalid_image", "The uploaded file is not a readable JPEG or PNG image.");
  }
  if (metadata.width < 640 || metadata.height < 360) {
    throw new HttpError(422, "image_too_small", "A 2D scene image must be at least 640 by 360 pixels.");
  }
  return { width: metadata.width, height: metadata.height };
}

async function processSpinVideo(sourcePath: string, framesDir: string): Promise<SpinProcessingResult> {
  let probe: { streams?: Array<{ codec_type?: string; width?: number; height?: number; duration?: string }>; format?: { duration?: string } };
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v", "error",
      "-select_streams", "v:0",
      "-show_entries", "stream=codec_type,width,height,duration:format=duration",
      "-of", "json",
      sourcePath,
    ], { timeout: 30_000, maxBuffer: 1024 * 1024 });
    probe = JSON.parse(stdout) as typeof probe;
  } catch {
    throw new HttpError(415, "invalid_video", "The vehicle walkaround is not a readable MP4 or MOV video.");
  }
  const stream = probe.streams?.find((candidate) => candidate.codec_type === "video") ?? probe.streams?.[0];
  const durationSeconds = Number(stream?.duration ?? probe.format?.duration);
  if (!stream?.width || !stream.height || !Number.isFinite(durationSeconds) || durationSeconds < 2 || durationSeconds > 180) {
    throw new HttpError(422, "invalid_spin_video", "A vehicle spin video must be between 2 seconds and 3 minutes long.");
  }
  await mkdir(framesDir, { recursive: true, mode: 0o700 });
  const framesPerSecond = Math.min(15, Math.max(0.5, 72 / durationSeconds));
  try {
    await execFileAsync("ffmpeg", [
      "-nostdin", "-hide_banner", "-loglevel", "error",
      "-i", sourcePath,
      "-vf", `fps=${framesPerSecond.toFixed(5)},scale=1600:1600:force_original_aspect_ratio=decrease`,
      "-frames:v", "72",
      "-q:v", "3",
      join(framesDir, "frame-%03d.jpg"),
    ], { timeout: 5 * 60_000, maxBuffer: 2 * 1024 * 1024 });
  } catch {
    throw new HttpError(422, "spin_processing_failed", "The walkaround video could not be converted into an interactive spin.");
  }
  const frameFileNames = (await readdir(framesDir)).filter((name) => /^frame-\d{3}\.jpg$/.test(name)).sort();
  if (frameFileNames.length < 12) {
    throw new HttpError(422, "spin_too_short", "The walkaround did not contain enough usable frames for an interactive spin.");
  }
  const first = await sharp(join(framesDir, frameFileNames[0])).metadata();
  return {
    width: first.width ?? stream.width,
    height: first.height ?? stream.height,
    durationSeconds: Math.round(durationSeconds * 10) / 10,
    frameFileNames,
  };
}

function sceneKindFromRequest(request: IncomingMessage): TourSceneKind {
  const value = header(request, "x-scene-kind").trim() || "panorama";
  if (value !== "panorama" && value !== "spin" && value !== "image") {
    throw new HttpError(400, "invalid_scene_kind", "Scene type must be panorama, spin, or image.");
  }
  return value;
}

function sourceExtension(kind: TourSceneKind, contentType: string): string {
  if (kind === "spin") return contentType === "video/quicktime" ? ".mov" : ".mp4";
  if (contentType === "image/png") return ".png";
  return ".jpg";
}

async function uploadTourScene(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions, tourId: string): Promise<void> {
  const authorization = requireAuthorization(request, options);
  const kind = sceneKindFromRequest(request);
  const contentType = header(request, "content-type").split(";", 1)[0].toLowerCase();
  const accepted = kind === "panorama"
    ? contentType === "image/jpeg"
    : kind === "image"
      ? contentType === "image/jpeg" || contentType === "image/png"
      : contentType === "video/mp4" || contentType === "video/quicktime";
  if (!accepted) {
    const message = kind === "spin"
      ? "Upload a vehicle walkaround as an MP4 or MOV video."
      : kind === "image"
        ? "Upload a 2D scene as a JPEG or PNG image."
        : "Export the stitched Insta360 panorama as a JPEG before uploading.";
    throw new HttpError(415, "unsupported_media", message);
  }
  const tour = await readTour(options.dataDir, tourId);
  requireTourAccess(tour, authorization, options);
  const originalFileName = requireFileName(request);
  let title = originalFileName.replace(/\.[^.]+$/, "").slice(0, 100) || `Scene ${tour.scenes.length + 1}`;
  const encodedTitle = header(request, "x-scene-title");
  if (encodedTitle) {
    try {
      title = decodeURIComponent(encodedTitle).trim().slice(0, 100) || title;
    } catch {
      throw new HttpError(400, "invalid_metadata", "Scene title is invalid.");
    }
  }
  const sceneId = randomUUID();
  const temporaryDir = join(options.dataDir, "tmp");
  const mediaDir = join(options.dataDir, "tour-media", tour.id, sceneId);
  await Promise.all([
    mkdir(temporaryDir, { recursive: true, mode: 0o700 }),
    mkdir(mediaDir, { recursive: true, mode: 0o700 }),
  ]);
  const temporaryPath = join(temporaryDir, `${sceneId}.upload`);

  try {
    const source = await writeSource(request, temporaryPath, kind === "spin" ? MAX_VIDEO_BYTES : MAX_SOURCE_BYTES, kind === "spin" ? "Vehicle spin video" : "Scene media");
    const extension = sourceExtension(kind, contentType);
    const sourceFileName = `source${extension}`;
    const sourcePath = join(mediaDir, sourceFileName);
    const previewPath = join(mediaDir, "preview.jpg");
    let metadata: { width: number; height: number };
    let frameFileNames: readonly string[] | undefined;
    let durationSeconds: number | undefined;

    if (kind === "panorama") {
      metadata = await validatePanorama(temporaryPath);
      await rename(temporaryPath, sourcePath);
      await sharp(sourcePath, { failOn: "warning" })
        .resize({ width: 4096, withoutEnlargement: true })
        .jpeg({ quality: 86, mozjpeg: true })
        .toFile(previewPath);
    } else if (kind === "image") {
      metadata = await validateStillImage(temporaryPath);
      await rename(temporaryPath, sourcePath);
      await sharp(sourcePath, { failOn: "warning" })
        .resize({ width: 2400, height: 1600, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 88, mozjpeg: true })
        .toFile(previewPath);
    } else {
      const framesDir = join(mediaDir, "frames");
      const result = await (options.spinProcessor ?? processSpinVideo)(temporaryPath, framesDir);
      metadata = { width: result.width, height: result.height };
      frameFileNames = result.frameFileNames;
      durationSeconds = result.durationSeconds;
      await rename(temporaryPath, sourcePath);
      await copyFile(join(framesDir, frameFileNames[0]), previewPath);
    }

    const now = new Date().toISOString();
    const origin = options.publicOrigin.replace(/\/$/, "");
    const frameUrls = frameFileNames?.map((name) => `${origin}/media/tours/${tour.id}/${sceneId}/frames/${name}`);
    const scene: StoredTourScene = {
      id: sceneId,
      title,
      order: tour.scenes.length,
      createdAt: now,
      width: metadata.width,
      height: metadata.height,
      byteSize: source.bytes,
      previewUrl: `${origin}/media/tours/${tour.id}/${sceneId}/preview.jpg`,
      kind,
      ...(frameUrls ? { frameUrls, frameCount: frameUrls.length } : {}),
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
      sourceUrl: `${origin}/media/tours/${tour.id}/${sceneId}/${sourceFileName}`,
      sourceFileName,
      sourceMimeType: contentType,
      assetTourId: tour.id,
      originalFileName,
      sha256: source.sha256,
      initialView: { yaw: 0, pitch: 0, fov: 72 },
      north: 0,
      hotspots: [],
    };
    const updated: StoredTour = {
      ...tour,
      updatedAt: now,
      hasUnpublishedChanges: true,
      initialSceneId: tour.initialSceneId ?? scene.id,
      scenes: [...tour.scenes, scene],
    };
    await writeTour(options.dataDir, updated);
    sendJson(response, 201, publicTour(updated));
  } catch (error) {
    await Promise.all([rm(temporaryPath, { force: true }), rm(mediaDir, { recursive: true, force: true })]);
    throw error;
  }
}

async function updateTour(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions, tourId: string): Promise<void> {
  const authorization = requireAuthorization(request, options);
  const current = await readTour(options.dataDir, tourId);
  requireTourAccess(current, authorization, options);
  const body = objectValue(await readJson(request));
  let scenes = current.scenes;
  if (body.scenes !== undefined) {
    if (!Array.isArray(body.scenes) || body.scenes.length > current.scenes.length) {
      throw new HttpError(400, "invalid_tour", "Scene configuration is invalid.");
    }
    const existing = new Map(current.scenes.map((scene) => [scene.id, scene]));
    const configuredIds = new Set<string>();
    const pending = body.scenes.map((value, index) => {
      const input = objectValue(value);
      const id = cleanText(input.id, "Scene ID", 80);
      const scene = existing.get(id);
      if (!scene || configuredIds.has(id)) throw new HttpError(400, "invalid_tour", "Scene configuration is invalid.");
      configuredIds.add(id);
      return { scene, input, order: typeof input.order === "number" ? input.order : index };
    }).sort((left, right) => left.order - right.order);
    const sceneIds = new Set(pending.map(({ scene }) => scene.id));
    scenes = pending.map(({ scene, input }, order) => {
      if (input.hotspots !== undefined && (!Array.isArray(input.hotspots) || input.hotspots.length > 48)) {
        throw new HttpError(400, "invalid_tour", "A scene can contain up to 48 hotspots.");
      }
      return {
        ...scene,
        title: input.title === undefined ? scene.title : cleanText(input.title, "Scene title", 100),
        order,
        initialView: input.initialView === undefined ? scene.initialView : parseView(input.initialView),
        north: input.north === undefined ? scene.north : boundedNumber(input.north, "North point", -180, 180),
        hotspots: input.hotspots === undefined ? scene.hotspots : input.hotspots.map((hotspot) => parseHotspot(hotspot, sceneIds)),
      };
    });
  }
  const title = body.title === undefined ? current.title : cleanText(body.title, "Tour title", 120);
  const accent = body.accent === undefined ? current.accent : cleanText(body.accent, "Accent color", 7);
  if (!/^#[0-9a-fA-F]{6}$/.test(accent)) throw new HttpError(400, "invalid_tour", "Accent color is invalid.");
  const autoRotate = body.autoRotate === undefined ? current.autoRotate : body.autoRotate;
  const sceneRibbon = body.sceneRibbon === undefined ? current.sceneRibbon : body.sceneRibbon;
  if (typeof autoRotate !== "boolean" || typeof sceneRibbon !== "boolean") {
    throw new HttpError(400, "invalid_tour", "Tour settings are invalid.");
  }
  const currentLeadCapture = current.leadCapture ?? DEFAULT_LEAD_CAPTURE;
  let leadCapture = currentLeadCapture;
  if (body.leadCapture !== undefined) {
    const input = objectValue(body.leadCapture);
    const enabled = input.enabled === undefined ? currentLeadCapture.enabled : input.enabled;
    if (typeof enabled !== "boolean") throw new HttpError(400, "invalid_tour", "Lead capture settings are invalid.");
    const destinationEmail = input.destinationEmail === undefined
      ? currentLeadCapture.destinationEmail ?? ""
      : cleanText(input.destinationEmail, "Lead destination email", 160, false).toLowerCase();
    if (destinationEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destinationEmail)) {
      throw new HttpError(400, "invalid_tour", "Lead destination email is invalid.");
    }
    if (enabled && !destinationEmail) throw new HttpError(400, "invalid_tour", "A lead destination email is required when lead capture is enabled.");
    const message = input.message === undefined
      ? currentLeadCapture.message
      : cleanText(input.message, "Lead capture message", 240);
    const buttonLabel = input.buttonLabel === undefined
      ? currentLeadCapture.buttonLabel
      : cleanText(input.buttonLabel, "Lead capture button label", 60);
    leadCapture = {
      enabled,
      ...(destinationEmail ? { destinationEmail } : {}),
      message,
      buttonLabel,
    };
  }
  let initialSceneId: string | null;
  if (body.initialSceneId === undefined) initialSceneId = current.initialSceneId;
  else if (body.initialSceneId === null || typeof body.initialSceneId === "string") initialSceneId = body.initialSceneId;
  else throw new HttpError(400, "invalid_tour", "Initial scene is invalid.");
  if (initialSceneId && !scenes.some((scene) => scene.id === initialSceneId)) initialSceneId = scenes[0]?.id ?? null;
  const updated: StoredTour = {
    ...current,
    title,
    accent: accent.toLowerCase(),
    autoRotate,
    sceneRibbon,
    leadCapture,
    initialSceneId,
    scenes,
    updatedAt: new Date().toISOString(),
    hasUnpublishedChanges: true,
  };
  await writeTour(options.dataDir, updated);
  sendJson(response, 200, publicTour(updated));
}

async function publishTour(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions, tourId: string): Promise<void> {
  const authorization = requireAuthorization(request, options);
  const tour = await readTour(options.dataDir, tourId);
  requireTourAccess(tour, authorization, options);
  if (tour.scenes.length === 0) throw new HttpError(422, "tour_empty", "Add at least one panorama before publishing.");
  const sceneIds = new Set(tour.scenes.map((scene) => scene.id));
  for (const scene of tour.scenes) {
    for (const hotspot of scene.hotspots) {
      if (hotspot.kind === "link" && (!hotspot.targetSceneId || !sceneIds.has(hotspot.targetSceneId))) {
        throw new HttpError(422, "broken_scene_link", "Every scene link must point to a scene in this tour.");
      }
    }
  }
  const revisionId = randomUUID();
  const publishedAt = new Date().toISOString();
  const next: StoredTour = {
    ...tour,
    activeRevisionId: revisionId,
    publishedAt,
    updatedAt: publishedAt,
    hasUnpublishedChanges: false,
  };
  const snapshot: TourRecord = { ...publicTour(next, false), revisionId };
  const revisionDir = join(options.dataDir, "revisions", tour.id);
  await mkdir(revisionDir, { recursive: true, mode: 0o700 });
  await writeFile(join(revisionDir, `${revisionId}.json`), JSON.stringify(snapshot, null, 2), { mode: 0o600, flag: "wx" });
  await writeTour(options.dataDir, next);
  sendJson(response, 201, snapshot);
}

async function readPublishedTour(options: MediaServerOptions, id: string): Promise<TourRecord> {
  try {
    const tour = await readTour(options.dataDir, id);
    if (!tour.activeRevisionId || tour.archivedAt) throw new HttpError(404, "not_published", "This tour has not been published yet.");
    return JSON.parse(await readFile(join(options.dataDir, "revisions", id, `${tour.activeRevisionId}.json`), "utf8")) as TourRecord;
  } catch (error) {
    if (error instanceof HttpError && error.code === "not_published") throw error;
    try {
      return legacyTour(await readRecord(options.dataDir, id), options.publicOrigin.replace(/\/$/, ""));
    } catch {
      throw new HttpError(404, "not_found", "Tour not found.");
    }
  }
}

async function cloneTour(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions, tourId: string): Promise<void> {
  const authorization = requireAuthorization(request, options);
  const source = await readTour(options.dataDir, tourId);
  requireTourAccess(source, authorization, options);
  const now = new Date().toISOString();
  const id = randomUUID();
  const origin = options.publicOrigin.replace(/\/$/, "");
  const { googlePublication: _googlePublication, ...sourceWithoutGoogle } = source;
  const clone: StoredTour = {
    ...sourceWithoutGoogle,
    id,
    ...(authorizationAccountId(authorization) ? { accountId: authorizationAccountId(authorization)! } : {}),
    title: `${source.title} (Copy)`.slice(0, 120),
    createdAt: now,
    updatedAt: now,
    publishedAt: null,
    activeRevisionId: null,
    hasUnpublishedChanges: true,
    shareUrl: `${origin}/tour/${id}`,
    embedUrl: `${origin}/tour/${id}?embed=1`,
    scenes: source.scenes.map((scene) => ({ ...scene, assetTourId: scene.assetTourId ?? source.id })),
  };
  await writeTour(options.dataDir, clone);
  sendJson(response, 201, publicTour(clone));
}

async function archiveTour(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions, tourId: string): Promise<void> {
  const authorization = requireAuthorization(request, options);
  const tour = await readTour(options.dataDir, tourId);
  requireTourAccess(tour, authorization, options);
  await writeTour(options.dataDir, { ...tour, archivedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  response.writeHead(204, secureHeaders("application/json; charset=utf-8"));
  response.end();
}

async function restoreTour(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions, tourId: string): Promise<void> {
  const authorization = requireAuthorization(request, options);
  const tour = await readTour(options.dataDir, tourId, true);
  requireTourAccess(tour, authorization, options);
  const { archivedAt: _archivedAt, ...activeTour } = tour;
  const restored: StoredTour = { ...activeTour, updatedAt: new Date().toISOString() };
  await writeTour(options.dataDir, restored);
  sendJson(response, 200, publicTour(restored));
}

interface StoredTourAnalytics {
  readonly totalViews: number;
  readonly monthly: Readonly<Record<string, number>>;
  readonly updatedAt: string;
}

const analyticsQueues = new Map<string, Promise<void>>();

function analyticsMonth(value = new Date()): string {
  return value.toISOString().slice(0, 7);
}

async function readTourAnalytics(dataDir: string, tourId: string): Promise<StoredTourAnalytics> {
  try {
    const parsed = JSON.parse(await readFile(join(dataDir, "analytics", `${tourId}.json`), "utf8")) as Partial<StoredTourAnalytics>;
    const monthly = parsed.monthly && typeof parsed.monthly === "object" ? parsed.monthly : {};
    return {
      totalViews: Number.isSafeInteger(parsed.totalViews) && Number(parsed.totalViews) >= 0 ? Number(parsed.totalViews) : 0,
      monthly,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date(0).toISOString(),
    };
  } catch {
    return { totalViews: 0, monthly: {}, updatedAt: new Date(0).toISOString() };
  }
}

async function writeTourAnalytics(dataDir: string, tourId: string, analytics: StoredTourAnalytics): Promise<void> {
  const analyticsDir = join(dataDir, "analytics");
  await mkdir(analyticsDir, { recursive: true, mode: 0o700 });
  const temporary = join(analyticsDir, `.${tourId}.${randomUUID()}.tmp`);
  await writeFile(temporary, JSON.stringify(analytics, null, 2), { mode: 0o600, flag: "wx" });
  await rename(temporary, join(analyticsDir, `${tourId}.json`));
}

async function recordTourView(response: ServerResponse, options: MediaServerOptions, tourId: string): Promise<void> {
  const tour = await readTour(options.dataDir, tourId);
  if (!tour.activeRevisionId || tour.archivedAt) throw new HttpError(404, "not_published", "This tour is not available for public viewing.");
  const queueKey = `${options.dataDir}:${tourId}`;
  const previous = analyticsQueues.get(queueKey) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    const current = await readTourAnalytics(options.dataDir, tourId);
    const month = analyticsMonth();
    await writeTourAnalytics(options.dataDir, tourId, {
      totalViews: current.totalViews + 1,
      monthly: { ...current.monthly, [month]: (current.monthly[month] ?? 0) + 1 },
      updatedAt: new Date().toISOString(),
    });
  });
  analyticsQueues.set(queueKey, next);
  try {
    await next;
  } finally {
    if (analyticsQueues.get(queueKey) === next) analyticsQueues.delete(queueKey);
  }
  response.writeHead(204, secureHeaders("application/json; charset=utf-8"));
  response.end();
}

async function studioAnalytics(options: MediaServerOptions, authorization?: StudioAuthorization): Promise<StudioAnalytics> {
  const tours = await listStoredTours(options.dataDir, true);
  const accountId = authorization?.kind === "session" ? authorization.principal.accountId : null;
  const visible = tours.filter((tour) => !accountId || tourAccountId(tour, options) === accountId);
  const month = analyticsMonth();
  const entries = await Promise.all(visible.map(async (tour) => {
    const analytics = await readTourAnalytics(options.dataDir, tour.id);
    return [tour.id, { totalViews: analytics.totalViews, viewsThisMonth: analytics.monthly[month] ?? 0 }] as const;
  }));
  const byTour = Object.fromEntries(entries);
  return {
    totalViews: entries.reduce((total, [, analytics]) => total + analytics.totalViews, 0),
    viewsThisMonth: entries.reduce((total, [, analytics]) => total + analytics.viewsThisMonth, 0),
    byTour,
  };
}

async function submitTourLead(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions, tourId: string): Promise<void> {
  const tour = await readTour(options.dataDir, tourId);
  const leadCapture = tour.leadCapture ?? DEFAULT_LEAD_CAPTURE;
  if (!tour.activeRevisionId || tour.archivedAt || !leadCapture.enabled) {
    throw new HttpError(404, "lead_capture_unavailable", "Lead capture is not available for this tour.");
  }
  const body = objectValue(await readJson(request));
  const name = cleanText(body.name, "Name", 120);
  const email = cleanText(body.email, "Email", 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "invalid_lead", "Email is invalid.");
  const phone = cleanText(body.phone, "Phone", 40, false);
  const message = cleanText(body.message, "Message", 1000, false);
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  let deliveryStatus: TourLeadRecord["deliveryStatus"] = "stored";
  if (options.leadWebhookUrl) {
    try {
      const webhook = await (options.outboundFetch ?? fetch)(options.leadWebhookUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(options.leadWebhookSecret ? { authorization: `Bearer ${options.leadWebhookSecret}` } : {}),
        },
        body: JSON.stringify({
          event: "tour.lead.created",
          lead: { id, tourId, name, email, phone, message, createdAt },
          tour: { id: tour.id, title: tour.title, stockNumber: tour.stockNumber },
          destinationEmail: leadCapture.destinationEmail ?? "",
        }),
      });
      deliveryStatus = webhook.ok ? "delivered" : "delivery_failed";
    } catch {
      deliveryStatus = "delivery_failed";
    }
  }
  const lead: TourLeadRecord = { id, tourId, name, email, phone, message, createdAt, deliveryStatus };
  const leadDir = join(options.dataDir, "leads", tourId);
  await mkdir(leadDir, { recursive: true, mode: 0o700 });
  await writeFile(join(leadDir, `${id}.json`), JSON.stringify(lead, null, 2), { mode: 0o600, flag: "wx" });
  sendJson(response, 201, { id, createdAt, deliveryStatus });
}

async function listTourLeads(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions, tourId: string): Promise<void> {
  const authorization = requireAuthorization(request, options);
  const tour = await readTour(options.dataDir, tourId);
  requireTourAccess(tour, authorization, options);
  const leadDir = join(options.dataDir, "leads", tourId);
  await mkdir(leadDir, { recursive: true, mode: 0o700 });
  const names = (await readdir(leadDir)).filter((name) => name.endsWith(".json"));
  const leads = (await Promise.all(names.map(async (name) => {
    try {
      return JSON.parse(await readFile(join(leadDir, name), "utf8")) as TourLeadRecord;
    } catch {
      return null;
    }
  }))).filter((lead): lead is TourLeadRecord => lead !== null).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  sendJson(response, 200, { items: leads });
}

function googleRedirectUri(options: MediaServerOptions): string {
  return options.googleRedirectUri?.trim() || `${options.publicOrigin.replace(/\/$/, "")}/api/v1/media/google/oauth/callback`;
}

function googleMissingConfiguration(options: MediaServerOptions): string[] {
  const missing: string[] = [];
  if (!options.googleClientId?.trim()) missing.push("GOOGLE_CLIENT_ID");
  if (!options.googleClientSecret?.trim()) missing.push("GOOGLE_CLIENT_SECRET");
  if (!options.googleMapsApiKey?.trim()) missing.push("GOOGLE_MAPS_API_KEY");
  return missing;
}

function requireGoogleConfiguration(options: MediaServerOptions): void {
  const missing = googleMissingConfiguration(options);
  if (missing.length > 0) {
    throw new HttpError(503, "google_not_configured", `Google publishing needs ${missing.join(", ")} on the VPS.`);
  }
}

function googleTokenKey(options: MediaServerOptions): Buffer {
  const secret = options.uploadKey || options.oidc?.sessionSecret || "";
  return createHash("sha256").update(`avirasphere-google-token-v1:${secret}`).digest();
}

function googleTokenPath(options: MediaServerOptions, accountId: string | null): string {
  const suffix = accountId ? `.${createHash("sha256").update(accountId).digest("hex").slice(0, 24)}` : "";
  return join(options.dataDir, "integrations", `google-street-view${suffix}.json`);
}

async function readGoogleTokens(options: MediaServerOptions, accountId: string | null): Promise<GoogleTokenSet | null> {
  let stored: { version?: unknown; iv?: unknown; tag?: unknown; ciphertext?: unknown };
  try {
    stored = JSON.parse(await readFile(googleTokenPath(options, accountId), "utf8")) as typeof stored;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new HttpError(500, "google_auth_unavailable", "The saved Google connection could not be read.");
  }
  if (stored.version !== 1 || typeof stored.iv !== "string" || typeof stored.tag !== "string" || typeof stored.ciphertext !== "string") {
    throw new HttpError(500, "google_auth_unavailable", "The saved Google connection is invalid.");
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", googleTokenKey(options), Buffer.from(stored.iv, "base64url"));
    decipher.setAuthTag(Buffer.from(stored.tag, "base64url"));
    const clear = Buffer.concat([decipher.update(Buffer.from(stored.ciphertext, "base64url")), decipher.final()]);
    const token = JSON.parse(clear.toString("utf8")) as GoogleTokenSet;
    if (!token.accessToken || !token.refreshToken || !Number.isFinite(token.expiresAt)) throw new Error("invalid token");
    return token;
  } catch {
    throw new HttpError(500, "google_auth_unavailable", "The saved Google connection could not be decrypted.");
  }
}

async function writeGoogleTokens(options: MediaServerOptions, tokens: GoogleTokenSet, accountId: string | null): Promise<void> {
  const directory = join(options.dataDir, "integrations");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", googleTokenKey(options), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(tokens), "utf8"), cipher.final()]);
  const body = JSON.stringify({
    version: 1,
    iv: iv.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
  });
  const temporary = join(directory, `google-street-view.${randomUUID()}.tmp`);
  await writeFile(temporary, body, { mode: 0o600, flag: "wx" });
  await rename(temporary, googleTokenPath(options, accountId));
}

async function googleTokenRequest(options: MediaServerOptions, parameters: URLSearchParams, currentRefreshToken = ""): Promise<GoogleTokenSet> {
  const request = options.outboundFetch ?? fetch;
  let result: Response;
  try {
    result = await request("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: parameters,
    });
  } catch {
    throw new HttpError(502, "google_oauth_unavailable", "Google authorization could not be reached.");
  }
  const body = await result.json().catch(() => ({})) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; scope?: unknown; token_type?: unknown };
  if (!result.ok || typeof body.access_token !== "string" || typeof body.expires_in !== "number") {
    throw new HttpError(502, "google_oauth_failed", "Google did not accept the authorization request.");
  }
  const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token : currentRefreshToken;
  if (!refreshToken) throw new HttpError(502, "google_refresh_missing", "Google did not return offline access. Reconnect the account and approve access again.");
  return {
    accessToken: body.access_token,
    refreshToken,
    expiresAt: Date.now() + Math.max(60, body.expires_in) * 1000,
    scope: typeof body.scope === "string" ? body.scope : GOOGLE_SCOPE,
    tokenType: typeof body.token_type === "string" ? body.token_type : "Bearer",
  };
}

async function googleAccessToken(options: MediaServerOptions, accountId: string | null): Promise<string> {
  requireGoogleConfiguration(options);
  const current = await readGoogleTokens(options, accountId);
  if (!current) throw new HttpError(409, "google_not_connected", "Connect a Google account before publishing to Street View.");
  if (current.expiresAt > Date.now() + 60_000) return current.accessToken;
  const refreshed = await googleTokenRequest(options, new URLSearchParams({
    client_id: options.googleClientId!,
    client_secret: options.googleClientSecret!,
    grant_type: "refresh_token",
    refresh_token: current.refreshToken,
  }), current.refreshToken);
  await writeGoogleTokens(options, refreshed, accountId);
  return refreshed.accessToken;
}

async function googleConnectionStatus(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions): Promise<void> {
  const authorization = requireAuthorization(request, options);
  const accountId = authorizationAccountId(authorization);
  const missing = googleMissingConfiguration(options);
  const tokens = missing.length === 0 ? await readGoogleTokens(options, accountId) : null;
  sendJson(response, 200, {
    configured: missing.length === 0,
    connected: Boolean(tokens),
    missing,
    redirectUri: googleRedirectUri(options),
    expiresAt: tokens ? new Date(tokens.expiresAt).toISOString() : null,
    scope: GOOGLE_SCOPE,
  });
}

async function beginGoogleOauth(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions): Promise<void> {
  const authorization = requireAuthorization(request, options);
  requireGoogleConfiguration(options);
  await readJson(request);
  const state = randomBytes(24).toString("base64url");
  googleOauthStates.set(state, { expiresAt: Date.now() + 10 * 60_000, accountId: authorizationAccountId(authorization) });
  for (const [candidate, record] of googleOauthStates) {
    if (record.expiresAt < Date.now()) googleOauthStates.delete(candidate);
  }
  const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorizationUrl.search = new URLSearchParams({
    client_id: options.googleClientId!,
    redirect_uri: googleRedirectUri(options),
    response_type: "code",
    scope: GOOGLE_SCOPE,
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent",
    state,
  }).toString();
  sendJson(response, 200, { authorizationUrl: authorizationUrl.toString() });
}

function sendOauthResult(response: ServerResponse, options: MediaServerOptions, success: boolean, message: string): void {
  const nonce = randomBytes(18).toString("base64url");
  const origin = new URL(options.publicOrigin).origin;
  const safeMessage = message.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character] ?? character);
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Google Street View</title><style nonce="${nonce}">body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui;background:#f4f5f9;color:#20212b}.card{max-width:420px;margin:24px;padding:30px;border-radius:16px;background:white;box-shadow:0 18px 55px #15203b22;text-align:center}h1{font-size:20px}p{color:#666}</style></head><body><main class="card"><h1>${success ? "Google account connected" : "Google connection failed"}</h1><p>${safeMessage}</p></main><script nonce="${nonce}">if(window.opener){window.opener.postMessage({type:"avirasphere-google-oauth",success:${success}},${JSON.stringify(origin)});window.close()}</script></body></html>`;
  response.writeHead(success ? 200 : 400, {
    ...secureHeaders("text/html; charset=utf-8"),
    "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
  });
  response.end(html);
}

async function finishGoogleOauth(response: ServerResponse, options: MediaServerOptions, url: URL): Promise<void> {
  requireGoogleConfiguration(options);
  const state = url.searchParams.get("state") ?? "";
  const savedState = googleOauthStates.get(state);
  googleOauthStates.delete(state);
  if (!savedState || savedState.expiresAt < Date.now()) {
    sendOauthResult(response, options, false, "The authorization request expired. Return to Studio and connect again.");
    return;
  }
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.has("error")) {
    sendOauthResult(response, options, false, "Google access was not approved.");
    return;
  }
  try {
    const tokens = await googleTokenRequest(options, new URLSearchParams({
      client_id: options.googleClientId!,
      client_secret: options.googleClientSecret!,
      code,
      grant_type: "authorization_code",
      redirect_uri: googleRedirectUri(options),
    }));
    await writeGoogleTokens(options, tokens, savedState.accountId);
    sendOauthResult(response, options, true, "You can close this window and continue publishing in Studio.");
  } catch (error) {
    sendOauthResult(response, options, false, error instanceof Error ? error.message : "Google authorization failed.");
  }
}

async function disconnectGoogle(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions): Promise<void> {
  const authorization = requireAuthorization(request, options);
  await unlink(googleTokenPath(options, authorizationAccountId(authorization))).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  response.writeHead(204, secureHeaders("application/json; charset=utf-8"));
  response.end();
}

async function searchGooglePlaces(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions): Promise<void> {
  requireAuthorization(request, options);
  requireGoogleConfiguration(options);
  const body = objectValue(await readJson(request));
  const query = cleanText(body.query, "Place search", 160);
  const outbound = options.outboundFetch ?? fetch;
  let result: Response;
  try {
    result = await outbound("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": options.googleMapsApiKey!,
        "x-goog-fieldmask": "places.id,places.displayName,places.formattedAddress,places.location,places.googleMapsUri",
      },
      body: JSON.stringify({ textQuery: query, pageSize: 8, languageCode: "en" }),
    });
  } catch {
    throw new HttpError(502, "google_places_unavailable", "Google Places search could not be reached.");
  }
  const resultBody = await result.json().catch(() => ({})) as { places?: unknown };
  if (!result.ok || !Array.isArray(resultBody.places)) {
    throw new HttpError(502, "google_places_failed", "Google Places could not complete this search.");
  }
  const places = resultBody.places.flatMap((candidate) => {
    const place = candidate as { id?: unknown; displayName?: { text?: unknown }; formattedAddress?: unknown; location?: { latitude?: unknown; longitude?: unknown }; googleMapsUri?: unknown };
    if (typeof place.id !== "string" || typeof place.displayName?.text !== "string" || typeof place.formattedAddress !== "string" || typeof place.location?.latitude !== "number" || typeof place.location?.longitude !== "number") return [];
    return [{
      id: place.id,
      displayName: place.displayName.text,
      formattedAddress: place.formattedAddress,
      latitude: place.location.latitude,
      longitude: place.location.longitude,
      googleMapsUri: typeof place.googleMapsUri === "string" ? place.googleMapsUri : "",
    }];
  });
  sendJson(response, 200, { places });
}

function photoSphereXmp(width: number, height: number): string {
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" GPano:UsePanoramaViewer="True" GPano:ProjectionType="equirectangular" GPano:CroppedAreaImageWidthPixels="${width}" GPano:CroppedAreaImageHeightPixels="${height}" GPano:FullPanoWidthPixels="${width}" GPano:FullPanoHeightPixels="${height}" GPano:CroppedAreaLeftPixels="0" GPano:CroppedAreaTopPixels="0" GPano:PoseHeadingDegrees="0" GPano:InitialViewHeadingDegrees="0"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
}

async function googleDerivativePath(options: MediaServerOptions, tour: StoredTour, scene: StoredTourScene): Promise<string> {
  if ((scene.kind ?? "panorama") !== "panorama" || scene.width < GOOGLE_MIN_WIDTH || scene.height < GOOGLE_MIN_HEIGHT) {
    throw new HttpError(422, "google_scene_ineligible", `${scene.title} does not meet Google Maps' 3840 by 1920 minimum.`);
  }
  const mediaDir = join(options.dataDir, "tour-media", scene.assetTourId ?? tour.id, scene.id);
  const output = join(mediaDir, "google-street-view.jpg");
  try {
    const details = await stat(output);
    if (details.size > 0 && details.size <= GOOGLE_MAX_BYTES) return output;
  } catch {
    // Create the versioned Google delivery derivative below.
  }
  const source = join(mediaDir, scene.sourceFileName ?? "source.jpg");
  const temporary = join(mediaDir, `google-street-view.${randomUUID()}.tmp.jpg`);
  await sharp(source, { failOn: "warning", limitInputPixels: 268_402_689 })
    .withXmp(photoSphereXmp(scene.width, scene.height))
    .jpeg({ quality: 92, mozjpeg: true })
    .toFile(temporary);
  let details = await stat(temporary);
  if (details.size > GOOGLE_MAX_BYTES) {
    await rm(temporary, { force: true });
    await sharp(source, { failOn: "warning", limitInputPixels: 268_402_689 })
      .withXmp(photoSphereXmp(scene.width, scene.height))
      .jpeg({ quality: 80, mozjpeg: true })
      .toFile(temporary);
    details = await stat(temporary);
  }
  if (details.size > GOOGLE_MAX_BYTES) {
    await rm(temporary, { force: true });
    throw new HttpError(422, "google_scene_too_large", `${scene.title} could not be prepared under Google's 75 MB limit.`);
  }
  await rename(temporary, output);
  return output;
}

async function googleApiJson<T>(response: Response, code: string, message: string): Promise<T> {
  const body = await response.json().catch(() => ({})) as T;
  if (!response.ok) throw new HttpError(502, code, message);
  return body;
}

function googleApiUrl(options: MediaServerOptions, path: string): string {
  const url = new URL(`https://streetviewpublish.googleapis.com${path}`);
  url.searchParams.set("key", options.googleMapsApiKey!);
  return url.toString();
}

async function uploadGoogleBytes(
  outbound: typeof fetch,
  sessionUrl: string,
  authorization: Record<string, string>,
  bytes: Uint8Array,
): Promise<void> {
  const uploadFrom = async (offset: number): Promise<Response> => outbound(sessionUrl, {
    method: "POST",
    headers: {
      ...authorization,
      "content-length": String(bytes.byteLength - offset),
      "x-goog-upload-command": "upload, finalize",
      "x-goog-upload-offset": String(offset),
    },
    body: bytes.slice(offset),
  });

  let uploaded: Response | null = null;
  try {
    uploaded = await uploadFrom(0);
  } catch {
    // Querying the resumable session below avoids restarting the panorama.
  }
  if (uploaded?.ok) return;

  let query: Response;
  try {
    query = await outbound(sessionUrl, {
      method: "POST",
      headers: { ...authorization, "content-length": "0", "x-goog-upload-command": "query" },
    });
  } catch {
    throw new HttpError(502, "google_upload_unavailable", "The panorama upload was interrupted and Google Street View could not report its progress.");
  }
  const status = query.headers.get("x-goog-upload-status");
  const received = Number(query.headers.get("x-goog-upload-size-received") ?? "0");
  if (!query.ok || status !== "active" || !Number.isInteger(received) || received < 0 || received > bytes.byteLength) {
    throw new HttpError(502, "google_upload_failed", "Google Street View could not resume the interrupted panorama upload.");
  }

  let resumed: Response;
  try {
    resumed = await uploadFrom(received);
  } catch {
    throw new HttpError(502, "google_upload_unavailable", "The panorama bytes could not be resumed to Google Street View.");
  }
  if (!resumed.ok) throw new HttpError(502, "google_upload_failed", "Google Street View rejected the panorama bytes.");
}

async function uploadGooglePhoto(options: MediaServerOptions, accessToken: string, filePath: string, scene: StoredTourScene, place: { id: string; latitude: number; longitude: number }): Promise<GooglePublishedPhoto> {
  const outbound = options.outboundFetch ?? fetch;
  const authorization = { authorization: `Bearer ${accessToken}` };
  let start: Response;
  try {
    start = await outbound(googleApiUrl(options, "/v1/photo:startUpload"), { method: "POST", headers: { ...authorization, "content-length": "0" } });
  } catch {
    throw new HttpError(502, "google_upload_unavailable", "Google Street View could not start the photo upload.");
  }
  const uploadReference = await googleApiJson<{ uploadUrl?: string }>(start, "google_upload_start_failed", "Google Street View rejected the upload request.");
  if (!uploadReference.uploadUrl) throw new HttpError(502, "google_upload_start_failed", "Google Street View did not return an upload URL.");
  const bytes = await readFile(filePath);
  let session: Response;
  try {
    session = await outbound(uploadReference.uploadUrl, {
      method: "POST",
      headers: {
        ...authorization,
        "content-length": "0",
        "x-goog-upload-protocol": "resumable",
        "x-goog-upload-header-content-length": String(bytes.byteLength),
        "x-goog-upload-header-content-type": "image/jpeg",
        "x-goog-upload-command": "start",
      },
    });
  } catch {
    throw new HttpError(502, "google_upload_unavailable", "Google Street View could not start the resumable panorama upload.");
  }
  if (!session.ok) throw new HttpError(502, "google_upload_failed", "Google Street View rejected the resumable upload session.");
  const sessionUrl = session.headers.get("x-goog-upload-url");
  if (!sessionUrl) throw new HttpError(502, "google_upload_failed", "Google Street View did not return a resumable session URL.");
  await uploadGoogleBytes(outbound, sessionUrl, authorization, new Uint8Array(bytes));
  let createdResponse: Response;
  try {
    createdResponse = await outbound(googleApiUrl(options, "/v1/photo"), {
      method: "POST",
      headers: { ...authorization, "content-type": "application/json" },
      body: JSON.stringify({
        uploadReference: { uploadUrl: uploadReference.uploadUrl },
        pose: { latLngPair: { latitude: place.latitude, longitude: place.longitude } },
        places: [{ placeId: place.id }],
        captureTime: scene.createdAt,
      }),
    });
  } catch {
    throw new HttpError(502, "google_publish_unavailable", "Google Street View could not finalize the panorama.");
  }
  const created = await googleApiJson<{ photoId?: { id?: string }; shareLink?: string; mapsPublishStatus?: string }>(createdResponse, "google_publish_failed", `Google Street View rejected ${scene.title}.`);
  const photoId = created.photoId?.id;
  if (!photoId) throw new HttpError(502, "google_publish_failed", "Google Street View did not return a photo ID.");
  return {
    sceneId: scene.id,
    photoId,
    shareLink: created.shareLink ?? "",
    mapsPublishStatus: created.mapsPublishStatus ?? "UNSPECIFIED_MAPS_PUBLISH_STATUS",
    publishedAt: new Date().toISOString(),
  };
}

async function updateGooglePhoto(options: MediaServerOptions, accessToken: string, photo: GooglePublishedPhoto, scene: StoredTourScene, publication: GooglePublication, targets: readonly string[]): Promise<void> {
  const outbound = options.outboundFetch ?? fetch;
  const url = new URL(googleApiUrl(options, `/v1/photo/${encodeURIComponent(photo.photoId)}`));
  url.searchParams.set("updateMask", "pose.latLngPair,pose.heading,places,connections");
  const body = JSON.stringify({
    photoId: { id: photo.photoId },
    pose: {
      latLngPair: { latitude: publication.latitude, longitude: publication.longitude },
      heading: ((scene.north % 360) + 360) % 360,
    },
    places: [{ placeId: publication.placeId }],
    connections: targets.map((id) => ({ target: { id } })),
  });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    let result: Response;
    try {
      result = await outbound(url, { method: "PUT", headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" }, body });
    } catch {
      if (attempt === 3) throw new HttpError(502, "google_connection_unavailable", "Google Street View could not save tour connections.");
      await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)));
      continue;
    }
    if (result.ok) return;
    if (attempt === 3) throw new HttpError(502, "google_connection_failed", "Google Street View could not save tour connections yet. Retry after Google finishes indexing the photos.");
    await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)));
  }
}

async function publishTourToGoogle(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions, tourId: string): Promise<void> {
  const authorization = requireAuthorization(request, options);
  requireGoogleConfiguration(options);
  const body = objectValue(await readJson(request));
  if (body.confirmed !== true) throw new HttpError(400, "google_confirmation_required", "Confirm that you are authorized to publish these panoramas to Google Maps.");
  const placeId = cleanText(body.placeId, "Google Place ID", 255);
  const placeName = cleanText(body.placeName, "Place name", 160);
  const formattedAddress = cleanText(body.formattedAddress, "Place address", 300);
  const latitude = boundedNumber(body.latitude, "Place latitude", -90, 90);
  const longitude = boundedNumber(body.longitude, "Place longitude", -180, 180);
  const tour = await readTour(options.dataDir, tourId);
  requireTourAccess(tour, authorization, options);
  if (!tour.activeRevisionId) throw new HttpError(422, "tour_not_published", "Publish the hosted tour before submitting its panoramas to Google Maps.");
  const eligibleScenes = tour.scenes.filter((scene) => (scene.kind ?? "panorama") === "panorama" && scene.width >= GOOGLE_MIN_WIDTH && scene.height >= GOOGLE_MIN_HEIGHT);
  if (eligibleScenes.length === 0) throw new HttpError(422, "google_no_eligible_scenes", "No panorama meets Google's 3840 by 1920 minimum for Street View.");
  if (eligibleScenes.length > 100) throw new HttpError(422, "google_too_many_scenes", "Google indoor tours can contain up to 100 photos in one submission.");
  const accessToken = await googleAccessToken(options, authorizationAccountId(authorization));
  let working: StoredTour = tour;
  let publication: GooglePublication = {
    status: "publishing",
    placeId,
    placeName,
    formattedAddress,
    latitude,
    longitude,
    updatedAt: new Date().toISOString(),
    photos: tour.googlePublication?.photos.filter((photo) => eligibleScenes.some((scene) => scene.id === photo.sceneId)) ?? [],
  };
  working = { ...working, googlePublication: publication };
  await writeTour(options.dataDir, working);
  try {
    for (const scene of eligibleScenes) {
      if (publication.photos.some((photo) => photo.sceneId === scene.id)) continue;
      const derivative = await googleDerivativePath(options, working, scene);
      const photo = await uploadGooglePhoto(options, accessToken, derivative, scene, { id: placeId, latitude, longitude });
      publication = { ...publication, photos: [...publication.photos, photo], updatedAt: new Date().toISOString() };
      working = { ...working, googlePublication: publication };
      await writeTour(options.dataDir, working);
    }
    const photoBySceneId = new Map(publication.photos.map((photo) => [photo.sceneId, photo]));
    for (const scene of eligibleScenes) {
      const photo = photoBySceneId.get(scene.id);
      if (!photo) continue;
      const targets = scene.hotspots.flatMap((hotspot) => hotspot.kind === "link" && hotspot.targetSceneId && photoBySceneId.has(hotspot.targetSceneId) ? [photoBySceneId.get(hotspot.targetSceneId)!.photoId] : []);
      await updateGooglePhoto(options, accessToken, photo, scene, publication, [...new Set(targets)]);
    }
    publication = { ...publication, status: "submitted", updatedAt: new Date().toISOString() };
    working = { ...working, googlePublication: publication, updatedAt: publication.updatedAt };
    await writeTour(options.dataDir, working);
    sendJson(response, 200, publicTour(working));
  } catch (error) {
    publication = { ...publication, status: "partial", updatedAt: new Date().toISOString(), errorCode: error instanceof HttpError ? error.code : "google_publish_failed" };
    await writeTour(options.dataDir, { ...working, googlePublication: publication });
    throw error;
  }
}

async function uploadPanorama(request: IncomingMessage, response: ServerResponse, options: MediaServerOptions): Promise<void> {
  requireAuthorization(request, options);
  if (header(request, "content-type").split(";", 1)[0] !== "image/jpeg") {
    throw new HttpError(415, "unsupported_media", "Export the stitched Insta360 panorama as a JPEG before uploading.");
  }
  const inventoryItemId = requireHeader(request, "x-inventory-item-id", /^[A-Za-z0-9_-]+$/, 80);
  const stockNumber = requireHeader(request, "x-stock-number", /^[A-Za-z0-9_-]+$/, 40);
  const originalFileName = requireFileName(request);
  const tour = parseTourConfig(request);
  let title = `360 view · ${stockNumber}`;
  try {
    title = decodeURIComponent(header(request, "x-panorama-title")).trim().slice(0, 120) || title;
  } catch {
    throw new HttpError(400, "invalid_metadata", "Panorama title is invalid.");
  }
  const id = randomUUID();
  const temporaryDir = join(options.dataDir, "tmp");
  const mediaDir = join(options.dataDir, "media", id);
  const recordsDir = join(options.dataDir, "records");
  await Promise.all([
    mkdir(temporaryDir, { recursive: true, mode: 0o700 }),
    mkdir(recordsDir, { recursive: true, mode: 0o700 }),
    mkdir(mediaDir, { recursive: true, mode: 0o700 }),
  ]);
  const temporaryPath = join(temporaryDir, `${id}.upload`);
  try {
    const source = await writeSource(request, temporaryPath);
    const metadata = await validatePanorama(temporaryPath);
    const sourcePath = join(mediaDir, "source.jpg");
    const previewPath = join(mediaDir, "preview.jpg");
    await rename(temporaryPath, sourcePath);
    await sharp(sourcePath, { failOn: "warning" }).resize({ width: 4096, withoutEnlargement: true }).jpeg({ quality: 86, mozjpeg: true }).toFile(previewPath);
    const origin = options.publicOrigin.replace(/\/$/, "");
    const record: StoredPanorama = {
      id,
      inventoryItemId,
      stockNumber,
      title,
      originalFileName,
      createdAt: new Date().toISOString(),
      width: metadata.width,
      height: metadata.height,
      byteSize: source.bytes,
      sha256: source.sha256,
      previewUrl: `${origin}/media/${id}/preview.jpg`,
      sourceUrl: `${origin}/media/${id}/source.jpg`,
      shareUrl: `${origin}/pano/${id}`,
      embedUrl: `${origin}/pano/${id}?embed=1`,
      tour,
    };
    const recordTemp = join(recordsDir, `${id}.json.tmp`);
    await writeFile(recordTemp, JSON.stringify(record, null, 2), { mode: 0o600, flag: "wx" });
    await rename(recordTemp, join(recordsDir, `${id}.json`));
    sendJson(response, 201, publicRecord(record));
  } catch (error) {
    await Promise.all([rm(temporaryPath, { force: true }), rm(mediaDir, { recursive: true, force: true })]);
    throw error;
  }
}

async function streamAsset(request: IncomingMessage, response: ServerResponse, path: string, contentType: string, immutable: boolean): Promise<void> {
  let details: { size: number };
  try {
    details = await stat(path);
  } catch {
    throw new HttpError(404, "not_found", "Tour asset not found.");
  }
  const range = header(request, "range");
  const rangeMatch = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (range && !rangeMatch) throw new HttpError(416, "invalid_range", "The requested byte range is invalid.");
  if (rangeMatch) {
    const start = rangeMatch[1] ? Number(rangeMatch[1]) : 0;
    const end = rangeMatch[2] ? Number(rangeMatch[2]) : details.size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end >= details.size) {
      throw new HttpError(416, "invalid_range", "The requested byte range is invalid.");
    }
    response.writeHead(206, {
      ...secureHeaders(contentType),
      "accept-ranges": "bytes",
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "private, no-store",
      "content-length": String(end - start + 1),
      "content-range": `bytes ${start}-${end}/${details.size}`,
    });
    createReadStream(path, { start, end }).pipe(response);
    return;
  }
  response.writeHead(200, {
    ...secureHeaders(contentType),
    "accept-ranges": "bytes",
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "private, no-store",
    "content-length": String(details.size),
  });
  createReadStream(path).pipe(response);
}

export function createMediaServer(options: MediaServerOptions): Server {
  if ((!options.oidc && options.uploadKey.length < 24) || (options.uploadKey.length > 0 && options.uploadKey.length < 24)) {
    throw new Error("MEDIA_UPLOAD_KEY must be blank in SSO-only mode or contain at least 24 characters");
  }
  if (
    options.oidc
    && (
      !options.oidc.issuer
      || !options.oidc.clientId
      || (!options.oidc.accountClaim && !options.oidc.accessCheckUrlTemplate)
      || options.oidc.sessionSecret.length < 32
    )
  ) {
    throw new Error("OIDC issuer, client ID, account access check or claim, and a 32+ character session secret are required");
  }
  if (options.leadWebhookUrl) {
    const webhook = new URL(options.leadWebhookUrl);
    if (webhook.protocol !== "https:" && webhook.hostname !== "127.0.0.1" && webhook.hostname !== "localhost") {
      throw new Error("LEAD_WEBHOOK_URL must use HTTPS unless it targets localhost");
    }
  }
  return createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", options.publicOrigin);
      if (await handleStudioAuthRoute(request, response, options, url)) return;
      if (await handleAccountPartnerRoute(request, response, options, url)) return;
      if (request.method === "GET" && url.pathname === "/healthz") {
        sendJson(response, 200, { status: "ok", writes: "authenticated-tour-drafts-and-immutable-published-revisions" });
        return;
      }
      if (url.pathname === "/api/v1/media/tours" && request.method === "GET") {
        const authorization = options.oidc ? requireAuthorization(request, options) : undefined;
        sendJson(response, 200, { items: await listTours(options, authorization, url.searchParams.get("includeArchived") === "1") });
        return;
      }
      if (url.pathname === "/api/v1/media/tours" && request.method === "POST") {
        await createTour(request, response, options);
        return;
      }
      if (url.pathname === "/api/v1/media/analytics" && request.method === "GET") {
        const authorization = options.oidc ? requireAuthorization(request, options) : undefined;
        sendJson(response, 200, await studioAnalytics(options, authorization));
        return;
      }
      if (url.pathname === "/api/v1/media/collections" && request.method === "GET") {
        const authorization = options.oidc ? requireAuthorization(request, options) : undefined;
        sendJson(response, 200, { items: await readCollections(options, authorization) });
        return;
      }
      if (url.pathname === "/api/v1/media/collections" && request.method === "POST") {
        await createCollection(request, response, options);
        return;
      }
      const collectionMatch = url.pathname.match(/^\/api\/v1\/media\/collections\/([a-f0-9-]{36})$/);
      if (collectionMatch && request.method === "PATCH") {
        await updateCollection(request, response, options, collectionMatch[1]);
        return;
      }
      if (collectionMatch && request.method === "DELETE") {
        await deleteCollection(request, response, options, collectionMatch[1]);
        return;
      }
      if (url.pathname === "/api/v1/media/google/status" && request.method === "GET") {
        await googleConnectionStatus(request, response, options);
        return;
      }
      if (url.pathname === "/api/v1/media/google/oauth/start" && request.method === "POST") {
        await beginGoogleOauth(request, response, options);
        return;
      }
      if (url.pathname === "/api/v1/media/google/oauth/callback" && request.method === "GET") {
        await finishGoogleOauth(response, options, url);
        return;
      }
      if (url.pathname === "/api/v1/media/google/oauth" && request.method === "DELETE") {
        await disconnectGoogle(request, response, options);
        return;
      }
      if (url.pathname === "/api/v1/media/google/places" && request.method === "POST") {
        await searchGooglePlaces(request, response, options);
        return;
      }
      const sceneUploadMatch = url.pathname.match(/^\/api\/v1\/media\/tours\/([a-f0-9-]{36})\/scenes$/);
      if (request.method === "POST" && sceneUploadMatch) {
        await uploadTourScene(request, response, options, sceneUploadMatch[1]);
        return;
      }
      const publishMatch = url.pathname.match(/^\/api\/v1\/media\/tours\/([a-f0-9-]{36})\/publish$/);
      if (request.method === "POST" && publishMatch) {
        await publishTour(request, response, options, publishMatch[1]);
        return;
      }
      const googlePublishMatch = url.pathname.match(/^\/api\/v1\/media\/tours\/([a-f0-9-]{36})\/google\/publish$/);
      if (request.method === "POST" && googlePublishMatch) {
        await publishTourToGoogle(request, response, options, googlePublishMatch[1]);
        return;
      }
      const cloneMatch = url.pathname.match(/^\/api\/v1\/media\/tours\/([a-f0-9-]{36})\/clone$/);
      if (request.method === "POST" && cloneMatch) {
        await cloneTour(request, response, options, cloneMatch[1]);
        return;
      }
      const restoreMatch = url.pathname.match(/^\/api\/v1\/media\/tours\/([a-f0-9-]{36})\/restore$/);
      if (request.method === "POST" && restoreMatch) {
        await restoreTour(request, response, options, restoreMatch[1]);
        return;
      }
      const viewMatch = url.pathname.match(/^\/api\/v1\/media\/tours\/([a-f0-9-]{36})\/views$/);
      if (request.method === "POST" && viewMatch) {
        await recordTourView(response, options, viewMatch[1]);
        return;
      }
      const leadsMatch = url.pathname.match(/^\/api\/v1\/media\/tours\/([a-f0-9-]{36})\/leads$/);
      if (request.method === "POST" && leadsMatch) {
        await submitTourLead(request, response, options, leadsMatch[1]);
        return;
      }
      if (request.method === "GET" && leadsMatch) {
        await listTourLeads(request, response, options, leadsMatch[1]);
        return;
      }
      const publicTourMatch = url.pathname.match(/^\/api\/v1\/media\/tours\/([a-f0-9-]{36})\/public$/);
      if (request.method === "GET" && publicTourMatch) {
        sendJson(response, 200, await readPublishedTour(options, publicTourMatch[1]));
        return;
      }
      const tourMatch = url.pathname.match(/^\/api\/v1\/media\/tours\/([a-f0-9-]{36})$/);
      if (tourMatch && request.method === "GET") {
        let tour: StoredTour | null = null;
        try {
          tour = await readTour(options.dataDir, tourMatch[1]);
        } catch {
          // Backward-compatible legacy records are resolved below.
        }
        if (tour) {
          if (options.oidc) requireTourAccess(tour, requireAuthorization(request, options), options);
          sendJson(response, 200, publicTour(tour));
          return;
        }
        if (options.oidc) {
          const authorization = requireAuthorization(request, options);
          if (authorization.kind === "session" && options.legacyAccountId !== authorization.principal.accountId) {
            throw new HttpError(404, "not_found", "Tour not found.");
          }
        }
        sendJson(response, 200, legacyTour(await readRecord(options.dataDir, tourMatch[1]), options.publicOrigin.replace(/\/$/, "")));
        return;
      }
      if (tourMatch && request.method === "PATCH") {
        await updateTour(request, response, options, tourMatch[1]);
        return;
      }
      if (tourMatch && request.method === "DELETE") {
        await archiveTour(request, response, options, tourMatch[1]);
        return;
      }
      if (url.pathname === "/api/v1/media/panoramas" && request.method === "POST") {
        await uploadPanorama(request, response, options);
        return;
      }
      if (url.pathname === "/api/v1/media/panoramas" && request.method === "GET") {
        const inventoryItemId = url.searchParams.get("inventoryItemId");
        if (inventoryItemId && !/^[A-Za-z0-9_-]{1,80}$/.test(inventoryItemId)) throw new HttpError(400, "invalid_inventory_id", "Inventory item ID is invalid.");
        sendJson(response, 200, { items: await listRecords(options.dataDir, inventoryItemId) });
        return;
      }
      const recordMatch = url.pathname.match(/^\/api\/v1\/media\/panoramas\/([a-f0-9-]{36})$/);
      if (request.method === "GET" && recordMatch) {
        sendJson(response, 200, publicRecord(await readRecord(options.dataDir, recordMatch[1])));
        return;
      }
      const frameAssetMatch = url.pathname.match(/^\/media\/tours\/([a-f0-9-]{36})\/([a-f0-9-]{36})\/frames\/(frame-\d{3}\.jpg)$/);
      if (request.method === "GET" && frameAssetMatch) {
        await streamAsset(request, response, join(options.dataDir, "tour-media", frameAssetMatch[1], frameAssetMatch[2], "frames", frameAssetMatch[3]), "image/jpeg", true);
        return;
      }
      const tourAssetMatch = url.pathname.match(/^\/media\/tours\/([a-f0-9-]{36})\/([a-f0-9-]{36})\/(preview|source)\.(jpg|png|mp4|mov)$/);
      if (request.method === "GET" && tourAssetMatch) {
        if (tourAssetMatch[3] === "source") {
          const authorization = requireAuthorization(request, options);
          const tour = await readTour(options.dataDir, tourAssetMatch[1]);
          requireTourAccess(tour, authorization, options);
        }
        const types: Record<string, string> = { jpg: "image/jpeg", png: "image/png", mp4: "video/mp4", mov: "video/quicktime" };
        await streamAsset(request, response, join(options.dataDir, "tour-media", tourAssetMatch[1], tourAssetMatch[2], `${tourAssetMatch[3]}.${tourAssetMatch[4]}`), types[tourAssetMatch[4]] ?? "application/octet-stream", tourAssetMatch[3] === "preview");
        return;
      }
      const assetMatch = url.pathname.match(/^\/media\/([a-f0-9-]{36})\/(preview|source)\.jpg$/);
      if (request.method === "GET" && assetMatch) {
        await readRecord(options.dataDir, assetMatch[1]);
        if (assetMatch[2] === "source") {
          try {
            requireAuthorization(request, options);
          } catch (error) {
            if (error instanceof HttpError && error.status === 401) {
              throw new HttpError(401, "source_unauthorized", "A valid Studio sign-in or access password is required to retrieve an original.");
            }
            throw error;
          }
        }
        await streamAsset(request, response, join(options.dataDir, "media", assetMatch[1], `${assetMatch[2]}.jpg`), "image/jpeg", assetMatch[2] === "preview");
        return;
      }
      if (["PUT", "PATCH", "DELETE"].includes(request.method ?? "")) {
        throw new HttpError(405, "immutable_media", "Uploaded panorama sources and published revisions are immutable.");
      }
      throw new HttpError(404, "not_found", "Route not found.");
    })().catch((error) => sendError(response, error));
  });
}
