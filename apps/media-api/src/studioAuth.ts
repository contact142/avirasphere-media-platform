import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  createLocalJWKSet,
  importPKCS8,
  jwtVerify,
  SignJWT,
  type JSONWebKeySet,
  type JWTPayload,
} from "jose";

const SESSION_COOKIE = "avirasphere_studio_session";
const TRANSACTION_COOKIE = "avirasphere_studio_oidc";
const TRANSACTION_SECONDS = 10 * 60;
const DEFAULT_SESSION_SECONDS = 8 * 60 * 60;
const ACCOUNT_ID_PATTERN = /^[A-Za-z0-9._:-]{1,160}$/;

export interface StudioOidcOptions {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret?: string;
  readonly sessionSecret: string;
  readonly productAppId?: string;
  readonly accountClaim?: string;
  readonly authorizationAccountParameter?: string;
  readonly accessCheckUrlTemplate?: string;
  readonly marketplacePrivateKey?: string;
  readonly marketplaceTokenUrl?: string;
  readonly nameClaim?: string;
  readonly emailClaim?: string;
  readonly scopes?: string;
  readonly redirectUri?: string;
  readonly sessionSeconds?: number;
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

export interface StudioSessionResponse {
  readonly mode: "oidc" | "access-key";
  readonly authenticated: boolean;
  readonly principal?: StudioPrincipal;
  readonly navigation?: StudioNavigation;
  readonly loginUrl?: string;
}

export interface StudioAuthRuntimeOptions {
  readonly publicOrigin: string;
  readonly oidc?: StudioOidcOptions;
  readonly outboundFetch?: typeof fetch;
}

interface SignedSession {
  readonly version: 1;
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly principal: StudioPrincipal;
}

interface OidcTransaction {
  readonly version: 1;
  readonly state: string;
  readonly nonce: string;
  readonly codeVerifier: string;
  readonly accountId: string;
  readonly returnTo: string;
  readonly expiresAt: number;
}

interface OidcDiscovery {
  readonly issuer: string;
  readonly authorization_endpoint: string;
  readonly token_endpoint: string;
  readonly jwks_uri: string;
  readonly userinfo_endpoint?: string;
}

interface OidcTokenResponse {
  readonly id_token?: unknown;
  readonly access_token?: unknown;
  readonly token_type?: unknown;
}

interface MarketplaceTokenData {
  readonly access_token?: unknown;
  readonly expires?: unknown;
  readonly token_type?: unknown;
}

interface MarketplaceTokenResponse extends MarketplaceTokenData {
  readonly data?: MarketplaceTokenData;
}

export class StudioAuthError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const discoveryCache = new WeakMap<StudioOidcOptions, { readonly expiresAt: number; readonly value: OidcDiscovery }>();
const marketplaceTokenCache = new WeakMap<StudioOidcOptions, { readonly expiresAt: number; readonly value: string }>();

function header(request: IncomingMessage, name: string): string {
  const value = request.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function authHeaders(contentType: string): Record<string, string> {
  return {
    "cache-control": "no-store",
    "content-type": contentType,
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  };
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, authHeaders("application/json; charset=utf-8"));
  response.end(JSON.stringify(body));
}

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function signature(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function encodeSigned(value: unknown, secret: string): string {
  const payload = base64UrlJson(value);
  return `${payload}.${signature(payload, secret)}`;
}

function decodeSigned<T>(value: string, secret: string): T | null {
  const separator = value.lastIndexOf(".");
  if (separator < 1) return null;
  const payload = value.slice(0, separator);
  const supplied = Buffer.from(value.slice(separator + 1));
  const expected = Buffer.from(signature(payload, secret));
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

function cookies(request: IncomingMessage): ReadonlyMap<string, string> {
  const values = new Map<string, string>();
  for (const part of header(request, "cookie").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 1) continue;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name && value) values.set(name, value);
  }
  return values;
}

function cookieAttributes(options: StudioAuthRuntimeOptions, maxAge: number): string {
  const isSecure = new URL(options.publicOrigin).protocol === "https:";
  return `Path=/; HttpOnly; SameSite=${isSecure ? "None" : "Lax"}; Max-Age=${maxAge}${isSecure ? "; Secure" : ""}`;
}

function setCookie(name: string, value: string, options: StudioAuthRuntimeOptions, maxAge: number): string {
  return `${name}=${value}; ${cookieAttributes(options, maxAge)}`;
}

function clearCookie(name: string, options: StudioAuthRuntimeOptions): string {
  return `${name}=; ${cookieAttributes(options, 0)}`;
}

function randomValue(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

function validateConfiguration(options: StudioAuthRuntimeOptions): StudioOidcOptions {
  const oidc = options.oidc;
  if (!oidc) throw new StudioAuthError(404, "sso_not_configured", "CRM single sign-on is not configured.");
  if (
    !oidc.issuer
    || !oidc.clientId
    || oidc.sessionSecret.length < 32
    || (!oidc.accountClaim && !oidc.accessCheckUrlTemplate)
    || (oidc.accessCheckUrlTemplate && (!oidc.accessCheckUrlTemplate.includes("{userId}") || !oidc.accessCheckUrlTemplate.includes("{accountId}")))
    || (oidc.accessCheckUrlTemplate && (!oidc.productAppId || !oidc.marketplacePrivateKey))
  ) {
    throw new StudioAuthError(503, "sso_misconfigured", "CRM single sign-on is missing required server configuration.");
  }
  return oidc;
}

function normalizeIssuer(value: string): string {
  return value.replace(/\/+$/, "");
}

function safeAccountId(value: string | null): string {
  const accountId = value?.trim() ?? "";
  if (!ACCOUNT_ID_PATTERN.test(accountId)) {
    throw new StudioAuthError(400, "invalid_account", "The Business Center account ID is missing or invalid.");
  }
  return accountId;
}

function safeReturnTo(value: string | null): string {
  if (!value) return "/";
  if (!value.startsWith("/") || value.startsWith("//") || /[\u0000-\u001f\\]/.test(value) || value.length > 1_500) {
    throw new StudioAuthError(400, "invalid_return_path", "The Studio return path is invalid.");
  }
  return value;
}

function absoluteRedirectUri(options: StudioAuthRuntimeOptions, oidc: StudioOidcOptions): string {
  return oidc.redirectUri ?? `${options.publicOrigin.replace(/\/$/, "")}/api/v1/auth/callback`;
}

function loginUrl(accountId: string, returnTo: string): string {
  const query = new URLSearchParams({ accountId, returnTo });
  return `/api/v1/auth/login?${query.toString()}`;
}

function claimAt(payload: JWTPayload | Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((current, part) => {
    if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
    return (current as Record<string, unknown>)[part];
  }, payload);
}

function stringClaim(payload: JWTPayload | Record<string, unknown>, path: string): string {
  const value = claimAt(payload, path);
  return typeof value === "string" ? value.trim() : "";
}

function accountMatches(payload: JWTPayload | Record<string, unknown>, claim: string, expected: string): boolean {
  const value = claimAt(payload, claim);
  if (typeof value === "string") return value === expected;
  return Array.isArray(value) && value.some((candidate) => candidate === expected);
}

function productNavbarDataUrl(payload: JWTPayload | Record<string, unknown>): string {
  const record = payload as Record<string, unknown>;
  for (const claim of ["product_navbar_data_url", "vendasta.com/marketplace/product_navbar_data_url"]) {
    const value = record[claim];
    if (typeof value !== "string") continue;
    try {
      const url = new URL(value);
      if (url.protocol === "https:") return url.toString();
    } catch {
      continue;
    }
  }
  return "";
}

function accessCheckUrl(template: string, subject: string, accountId: string): string {
  try {
    return new URL(
      template
        .replaceAll("{userId}", encodeURIComponent(subject))
        .replaceAll("{accountId}", encodeURIComponent(accountId)),
    ).toString();
  } catch {
    throw new StudioAuthError(503, "sso_misconfigured", "CRM single sign-on is missing required server configuration.");
  }
}

async function marketplaceAccessToken(
  outbound: typeof fetch,
  oidc: StudioOidcOptions,
): Promise<string> {
  const cached = marketplaceTokenCache.get(oidc);
  const now = Math.floor(Date.now() / 1_000);
  if (cached && cached.expiresAt > now + 60) return cached.value;
  if (!oidc.productAppId || !oidc.marketplacePrivateKey) {
    throw new StudioAuthError(503, "sso_misconfigured", "CRM single sign-on is missing required server configuration.");
  }

  let key: Awaited<ReturnType<typeof importPKCS8>>;
  try {
    key = await importPKCS8(oidc.marketplacePrivateKey, "RS256");
  } catch {
    throw new StudioAuthError(503, "sso_misconfigured", "CRM single sign-on is missing required server configuration.");
  }
  const assertion = await new SignJWT({})
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(oidc.productAppId)
    .setIssuedAt(now - 5)
    .setExpirationTime(now + 55 * 60)
    .sign(key);
  const token = await fetchJson<MarketplaceTokenResponse>(
    outbound,
    oidc.marketplaceTokenUrl ?? "https://developers.vendasta.com/api/v1/oauth/token",
    {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    },
    "sso_marketplace_token_failed",
    "The CRM account access service could not be authorized.",
  );
  const data = token.data ?? token;
  const accessToken = typeof data.access_token === "string" ? data.access_token : "";
  const suppliedExpiry = typeof data.expires === "number" ? data.expires : Number(data.expires);
  if (!accessToken) {
    throw new StudioAuthError(502, "sso_marketplace_token_missing", "The CRM account access service did not return an access token.");
  }
  const expiresAt = Number.isFinite(suppliedExpiry) && suppliedExpiry > now
    ? Math.min(suppliedExpiry, now + 24 * 60 * 60)
    : now + 23 * 60 * 60;
  marketplaceTokenCache.set(oidc, { expiresAt, value: accessToken });
  return accessToken;
}

async function requireAccountAccess(
  outbound: typeof fetch,
  template: string,
  accessToken: string,
  subject: string,
  accountId: string,
): Promise<void> {
  let response: Response;
  try {
    response = await outbound(accessCheckUrl(template, subject, accountId), {
      method: "HEAD",
      headers: { accept: "application/json", authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new StudioAuthError(502, "sso_access_check_failed", "The CRM account access check could not be completed.");
  }
  if (response.status === 403 || response.status === 404) {
    throw new StudioAuthError(403, "sso_account_mismatch", "This CRM user does not have access to the requested Business Center account.");
  }
  if (response.status === 401) {
    throw new StudioAuthError(502, "sso_marketplace_token_invalid", "The CRM account access service rejected its server credential.");
  }
  if (!response.ok) {
    throw new StudioAuthError(502, "sso_access_check_failed", "The CRM account access check could not be completed.");
  }
}

async function fetchJson<T>(outbound: typeof fetch, url: string, init: RequestInit | undefined, code: string, message: string): Promise<T> {
  let response: Response;
  try {
    response = await outbound(url, init);
  } catch {
    throw new StudioAuthError(502, code, message);
  }
  const body = await response.json().catch(() => null) as T | null;
  if (!response.ok || !body) throw new StudioAuthError(502, code, message);
  return body;
}

async function discovery(options: StudioAuthRuntimeOptions, oidc: StudioOidcOptions): Promise<OidcDiscovery> {
  const cached = discoveryCache.get(oidc);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const issuer = normalizeIssuer(oidc.issuer);
  const value = await fetchJson<OidcDiscovery>(
    options.outboundFetch ?? fetch,
    `${issuer}/.well-known/openid-configuration`,
    { headers: { accept: "application/json" } },
    "sso_discovery_failed",
    "The CRM identity service could not be discovered.",
  );
  if (
    normalizeIssuer(value.issuer) !== issuer
    || !value.authorization_endpoint
    || !value.token_endpoint
    || !value.jwks_uri
  ) {
    throw new StudioAuthError(502, "sso_discovery_invalid", "The CRM identity service returned invalid configuration.");
  }
  discoveryCache.set(oidc, { expiresAt: Date.now() + 60 * 60 * 1_000, value });
  return value;
}

function validPrincipal(value: unknown): value is StudioPrincipal {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Partial<StudioPrincipal>;
  const navbarDataUrl = candidate.productNavbarDataUrl;
  return typeof candidate.subject === "string"
    && candidate.subject.length > 0
    && typeof candidate.accountId === "string"
    && ACCOUNT_ID_PATTERN.test(candidate.accountId)
    && typeof candidate.name === "string"
    && typeof candidate.email === "string"
    && (
      navbarDataUrl === undefined
      || (
        typeof navbarDataUrl === "string"
        && productNavbarDataUrl({ product_navbar_data_url: navbarDataUrl }) === navbarDataUrl
      )
    );
}

export function readStudioSession(request: IncomingMessage, oidc: StudioOidcOptions | undefined): StudioPrincipal | null {
  if (!oidc || oidc.sessionSecret.length < 32) return null;
  const encoded = cookies(request).get(SESSION_COOKIE);
  if (!encoded) return null;
  const session = decodeSigned<SignedSession>(encoded, oidc.sessionSecret);
  if (
    !session
    || session.version !== 1
    || !Number.isFinite(session.expiresAt)
    || session.expiresAt <= Math.floor(Date.now() / 1_000)
    || !validPrincipal(session.principal)
  ) {
    return null;
  }
  return session.principal;
}

export function requireSameOrigin(request: IncomingMessage, options: StudioAuthRuntimeOptions): void {
  const origin = header(request, "origin");
  if (origin !== new URL(options.publicOrigin).origin) {
    throw new StudioAuthError(403, "invalid_origin", "The Studio request origin is invalid.");
  }
}

async function beginLogin(response: ServerResponse, options: StudioAuthRuntimeOptions, url: URL): Promise<void> {
  const oidc = validateConfiguration(options);
  const accountId = safeAccountId(url.searchParams.get("accountId"));
  const returnTo = safeReturnTo(url.searchParams.get("returnTo"));
  const provider = await discovery(options, oidc);
  const state = randomValue();
  const nonce = randomValue();
  const codeVerifier = randomValue(48);
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
  const transaction: OidcTransaction = {
    version: 1,
    state,
    nonce,
    codeVerifier,
    accountId,
    returnTo,
    expiresAt: Math.floor(Date.now() / 1_000) + TRANSACTION_SECONDS,
  };
  const authorization = new URL(provider.authorization_endpoint);
  authorization.searchParams.set("client_id", oidc.clientId);
  authorization.searchParams.set("redirect_uri", absoluteRedirectUri(options, oidc));
  authorization.searchParams.set("response_type", "code");
  authorization.searchParams.set("scope", oidc.scopes?.trim() || "openid profile");
  authorization.searchParams.set("state", state);
  authorization.searchParams.set("nonce", nonce);
  authorization.searchParams.set("code_challenge", codeChallenge);
  authorization.searchParams.set("code_challenge_method", "S256");
  if (oidc.authorizationAccountParameter) {
    authorization.searchParams.set(oidc.authorizationAccountParameter, accountId);
  }
  response.writeHead(302, {
    ...authHeaders("text/plain; charset=utf-8"),
    location: authorization.toString(),
    "set-cookie": setCookie(TRANSACTION_COOKIE, encodeSigned(transaction, oidc.sessionSecret), options, TRANSACTION_SECONDS),
  });
  response.end("Redirecting to CRM sign-in.");
}

async function finishLogin(request: IncomingMessage, response: ServerResponse, options: StudioAuthRuntimeOptions, url: URL): Promise<void> {
  const oidc = validateConfiguration(options);
  const encoded = cookies(request).get(TRANSACTION_COOKIE);
  const transaction = encoded ? decodeSigned<OidcTransaction>(encoded, oidc.sessionSecret) : null;
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  if (
    !transaction
    || transaction.version !== 1
    || transaction.expiresAt <= Math.floor(Date.now() / 1_000)
    || !state
    || state !== transaction.state
    || !code
  ) {
    throw new StudioAuthError(400, "sso_transaction_invalid", "The CRM sign-in transaction is missing, expired, or invalid.");
  }

  const provider = await discovery(options, oidc);
  const tokenBody = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: absoluteRedirectUri(options, oidc),
    client_id: oidc.clientId,
    code_verifier: transaction.codeVerifier,
  });
  const tokenHeaders: Record<string, string> = {
    accept: "application/json",
    "content-type": "application/x-www-form-urlencoded",
  };
  if (oidc.clientSecret) {
    tokenHeaders.authorization = `Basic ${Buffer.from(`${oidc.clientId}:${oidc.clientSecret}`).toString("base64")}`;
  }
  const token = await fetchJson<OidcTokenResponse>(
    options.outboundFetch ?? fetch,
    provider.token_endpoint,
    { method: "POST", headers: tokenHeaders, body: tokenBody.toString() },
    "sso_token_failed",
    "The CRM identity service could not complete sign-in.",
  );
  if (typeof token.id_token !== "string") {
    throw new StudioAuthError(502, "sso_id_token_missing", "The CRM identity service did not return an OpenID identity token.");
  }
  const jwks = await fetchJson<JSONWebKeySet>(
    options.outboundFetch ?? fetch,
    provider.jwks_uri,
    { headers: { accept: "application/json" } },
    "sso_keys_failed",
    "The CRM identity signing keys could not be loaded.",
  );
  let payload: JWTPayload;
  try {
    payload = (await jwtVerify(token.id_token, createLocalJWKSet(jwks), {
      issuer: provider.issuer,
      audience: oidc.clientId,
      clockTolerance: 5,
      requiredClaims: ["sub", "iat", "exp"],
    })).payload;
  } catch {
    throw new StudioAuthError(401, "sso_token_invalid", "The CRM identity token could not be verified.");
  }
  if (payload.nonce !== transaction.nonce) {
    throw new StudioAuthError(401, "sso_nonce_invalid", "The CRM sign-in response did not match this browser.");
  }

  const subject = typeof payload.sub === "string" ? payload.sub : "";

  let claims: JWTPayload | Record<string, unknown> = payload;
  const accountClaimMissing = Boolean(oidc.accountClaim && !accountMatches(claims, oidc.accountClaim, transaction.accountId));
  const profileMissing = !stringClaim(claims, oidc.nameClaim ?? "name") && !stringClaim(claims, oidc.emailClaim ?? "email");
  const requiresUserInfo = Boolean(oidc.productAppId || oidc.accessCheckUrlTemplate || accountClaimMissing || profileMissing);
  if (
    requiresUserInfo
    && provider.userinfo_endpoint
    && typeof token.access_token === "string"
  ) {
    const profile = await fetchJson<Record<string, unknown>>(
      options.outboundFetch ?? fetch,
      provider.userinfo_endpoint,
      { headers: { accept: "application/json", authorization: `Bearer ${token.access_token}` } },
      "sso_userinfo_failed",
      "The CRM account profile could not be loaded.",
    );
    if (profile.sub !== payload.sub) {
      throw new StudioAuthError(401, "sso_subject_mismatch", "The CRM account profile did not match the signed identity.");
    }
    claims = { ...payload, ...profile };
  }
  if (
    oidc.productAppId
    && (!provider.userinfo_endpoint || typeof token.access_token !== "string")
  ) {
    throw new StudioAuthError(502, "sso_userinfo_unavailable", "The CRM identity service did not provide the profile required for Business Center navigation.");
  }
  if (oidc.accessCheckUrlTemplate) {
    const legacyUserId = stringClaim(claims, "legacy_user_id");
    if (!legacyUserId) {
      throw new StudioAuthError(502, "sso_legacy_user_missing", "The CRM account profile did not include the user identifier required for access verification.");
    }
    const accessToken = await marketplaceAccessToken(options.outboundFetch ?? fetch, oidc);
    await requireAccountAccess(
      options.outboundFetch ?? fetch,
      oidc.accessCheckUrlTemplate,
      accessToken,
      legacyUserId,
      transaction.accountId,
    );
  }
  if (oidc.accountClaim && !accountMatches(claims, oidc.accountClaim, transaction.accountId)) {
    throw new StudioAuthError(403, "sso_account_mismatch", "This CRM user does not have access to the requested Business Center account.");
  }

  const email = stringClaim(claims, oidc.emailClaim ?? "email");
  const name = stringClaim(claims, oidc.nameClaim ?? "name") || email || subject;
  const navbarDataUrl = productNavbarDataUrl(claims);
  if (oidc.productAppId && !navbarDataUrl) {
    throw new StudioAuthError(502, "sso_navbar_missing", "The CRM identity service did not return Business Center navigation data.");
  }
  const principal: StudioPrincipal = {
    subject,
    accountId: transaction.accountId,
    name,
    email,
    ...(navbarDataUrl ? { productNavbarDataUrl: navbarDataUrl } : {}),
  };
  const now = Math.floor(Date.now() / 1_000);
  const sessionSeconds = Math.max(15 * 60, Math.min(24 * 60 * 60, oidc.sessionSeconds ?? DEFAULT_SESSION_SECONDS));
  const session: SignedSession = { version: 1, issuedAt: now, expiresAt: now + sessionSeconds, principal };
  response.writeHead(303, {
    ...authHeaders("text/plain; charset=utf-8"),
    location: transaction.returnTo,
    "set-cookie": [
      setCookie(SESSION_COOKIE, encodeSigned(session, oidc.sessionSecret), options, sessionSeconds),
      clearCookie(TRANSACTION_COOKIE, options),
    ],
  });
  response.end("CRM sign-in complete.");
}

function sessionStatus(request: IncomingMessage, response: ServerResponse, options: StudioAuthRuntimeOptions, url: URL): void {
  if (!options.oidc) {
    sendJson(response, 200, { mode: "access-key", authenticated: false } satisfies StudioSessionResponse);
    return;
  }
  validateConfiguration(options);
  const principal = readStudioSession(request, options.oidc);
  if (principal) {
    const navigation = options.oidc.productAppId && principal.productNavbarDataUrl
      ? {
          dataUrl: principal.productNavbarDataUrl,
          accountId: principal.accountId,
          appId: options.oidc.productAppId,
        }
      : undefined;
    sendJson(response, 200, {
      mode: "oidc",
      authenticated: true,
      principal,
      ...(navigation ? { navigation } : {}),
    } satisfies StudioSessionResponse);
    return;
  }
  const accountIdValue = url.searchParams.get("accountId");
  const returnToValue = url.searchParams.get("returnTo");
  const responseBody: StudioSessionResponse = {
    mode: "oidc",
    authenticated: false,
    ...(accountIdValue ? { loginUrl: loginUrl(safeAccountId(accountIdValue), safeReturnTo(returnToValue)) } : {}),
  };
  sendJson(response, 200, responseBody);
}

function logout(request: IncomingMessage, response: ServerResponse, options: StudioAuthRuntimeOptions): void {
  validateConfiguration(options);
  requireSameOrigin(request, options);
  response.writeHead(204, {
    ...authHeaders("text/plain; charset=utf-8"),
    "set-cookie": clearCookie(SESSION_COOKIE, options),
  });
  response.end();
}

export async function handleStudioAuthRoute(
  request: IncomingMessage,
  response: ServerResponse,
  options: StudioAuthRuntimeOptions,
  url: URL,
): Promise<boolean> {
  if (url.pathname === "/api/v1/auth/session" && request.method === "GET") {
    sessionStatus(request, response, options, url);
    return true;
  }
  if (url.pathname === "/api/v1/auth/login" && request.method === "GET") {
    await beginLogin(response, options, url);
    return true;
  }
  if (url.pathname === "/api/v1/auth/callback" && request.method === "GET") {
    await finishLogin(request, response, options, url);
    return true;
  }
  if (url.pathname === "/api/v1/auth/logout" && request.method === "POST") {
    logout(request, response, options);
    return true;
  }
  return false;
}
