// @vitest-environment node

import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { exportJWK, SignJWT } from "jose";
import { redactPartnerText as contractsRedactPartnerText } from "@avirasphere/contracts";
import { createMediaServer } from "./app.js";

const SESSION_SECRET = "account-partner-r5-test-secret-32-chars-min";
const tempDirs: string[] = [];
const servers: Server[] = [];
const OIDC_KEYS = generateKeyPairSync("rsa", { modulusLength: 2048 });
const MARKETPLACE_KEYS = generateKeyPairSync("rsa", { modulusLength: 2048 });
const MARKETPLACE_PRIVATE_PEM = MARKETPLACE_KEYS.privateKey.export({ type: "pkcs8", format: "pem" }).toString();

afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => {
    s.closeAllConnections();
    s.close(() => r());
  })));
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function listen(server: Server): Promise<string> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Server failed to bind");
  servers.push(server);
  return `http://127.0.0.1:${addr.port}`;
}

async function startOidcMock(allowedPairs: ReadonlyArray<readonly [string, string]>) {
  const pubJwk = await exportJWK(OIDC_KEYS.publicKey);
  pubJwk.kid = "partner-r5-key";
  pubJwk.alg = "RS256";
  pubJwk.use = "sig";

  const authCodes = new Map<string, { subject: string; accountId: string; nonce: string }>();
  let origin = "";

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const url = new URL(req.url ?? "/", origin);
      if (url.pathname === "/.well-known/openid-configuration") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          jwks_uri: `${origin}/jwks`,
          userinfo_endpoint: `${origin}/userinfo`,
        }));
        return;
      }
      if (url.pathname === "/jwks") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ keys: [pubJwk] }));
        return;
      }
      if (url.pathname === "/token" && req.method === "POST") {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
        const params = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        const code = params.get("code") ?? "";
        const entry = authCodes.get(code);
        if (!entry) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "invalid_grant" }));
          return;
        }
        const idToken = await new SignJWT({
          sub: entry.subject,
          nonce: entry.nonce,
          name: `User ${entry.subject}`,
          email: `${entry.subject}@example.invalid`,
          legacy_user_id: entry.subject,
        })
          .setProtectedHeader({ alg: "RS256", kid: "partner-r5-key" })
          .setIssuer(origin)
          .setAudience("partner-r5-client")
          .setIssuedAt()
          .setExpirationTime("5m")
          .sign(OIDC_KEYS.privateKey);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id_token: idToken, access_token: `at-${code}`, token_type: "Bearer" }));
        return;
      }
      if (url.pathname === "/userinfo") {
        const auth = String(req.headers.authorization ?? "");
        const code = auth.replace(/^Bearer at-/, "");
        const entry = authCodes.get(code);
        if (!entry) {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "unauthorized" }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          sub: entry.subject,
          name: `User ${entry.subject}`,
          email: `${entry.subject}@example.invalid`,
          legacy_user_id: entry.subject,
          product_navbar_data_url: "https://crm.avirasphere.com/navbar-data",
        }));
        return;
      }
      if (url.pathname === "/marketplace/token" && req.method === "POST") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: { access_token: "mp-token", expires: Math.floor(Date.now() / 1000) + 3600 } }));
        return;
      }
      const perm = url.pathname.match(/^\/permissions\/([^/]+)\/([^/]+)$/);
      if (perm) {
        const allowed = allowedPairs.some(([u, a]) => u === perm[1] && a === perm[2]);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: { hasPermission: allowed } }));
        return;
      }
      res.writeHead(404);
      res.end();
    })();
  });

  origin = await listen(server);
  return {
    origin,
    registerCode(code: string, subject: string, accountId: string, nonce: string) {
      authCodes.set(code, { subject, accountId, nonce });
    },
  };
}

async function startPartnerServer(
  allowedPairs: ReadonlyArray<readonly [string, string]> = [["user-a", "AG-ACCT-A"]],
) {
  const dataDir = await mkdtemp(join(tmpdir(), "partner-r5-test-"));
  tempDirs.push(dataDir);
  const oidc = await startOidcMock(allowedPairs);
  const probe = createServer();
  const origin = await listen(probe);
  const port = Number(new URL(origin).port);
  await new Promise<void>((r) => {
    probe.closeAllConnections();
    probe.close(() => r());
  });
  servers.pop();

  const server = createMediaServer({
    dataDir,
    uploadKey: "",
    publicOrigin: origin,
    oidc: {
      issuer: oidc.origin,
      clientId: "partner-r5-client",
      clientSecret: "partner-r5-client-secret",
      sessionSecret: SESSION_SECRET,
      productAppId: "MP-TEST-APP",
      marketplacePrivateKey: MARKETPLACE_PRIVATE_PEM,
      marketplaceTokenUrl: `${oidc.origin}/marketplace/token`,
      accessCheckUrlTemplate: `${oidc.origin}/permissions/{userId}/{accountId}`,
    },
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", () => r()));
  servers.push(server);
  return { origin, dataDir, oidc };
}

function cookiePair(res: Response, name: string): string {
  const setCookies = res.headers.getSetCookie?.() ?? [];
  const hit = setCookies.find((c) => c.startsWith(`${name}=`));
  if (!hit) throw new Error(`Missing cookie ${name}`);
  return hit.split(";")[0];
}

async function loginAccount(
  origin: string,
  oidc: Awaited<ReturnType<typeof startOidcMock>>,
  subject: string,
  accountId: string,
): Promise<string> {
  const loginRes = await fetch(
    `${origin}/api/v1/auth/login?accountId=${encodeURIComponent(accountId)}&returnTo=/partner`,
    { redirect: "manual" },
  );
  const oidcCookie = cookiePair(loginRes, "avirasphere_studio_oidc");
  const authUrl = new URL(loginRes.headers.get("location") ?? "");
  const state = authUrl.searchParams.get("state") ?? "";
  const nonce = authUrl.searchParams.get("nonce") ?? "";
  const code = `code-${subject}-${accountId}`;
  oidc.registerCode(code, subject, accountId, nonce);

  const cbRes = await fetch(
    `${origin}/api/v1/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    { headers: { cookie: oidcCookie }, redirect: "manual" },
  );
  return cookiePair(cbRes, "avirasphere_studio_session");
}

function accountHash(accountId: string): string {
  return createHash("sha256").update(accountId).digest("hex").slice(0, 32);
}

function messageDigest(acctHash: string, messageId: string): string {
  return createHash("sha256")
    .update(`partner-msg-v1:${acctHash}:${messageId.toLowerCase()}`)
    .digest("hex")
    .slice(0, 32);
}

describe("Avirasphere Account Partner r5 connection-string redaction regressions", () => {
  it("R5-1 (B1): redacts credential-bearing *_URL/*_URI assignments and userinfo URIs across response, handoff, session, commit, and audit while preserving public URLs and prose", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const acctHash = accountHash("AG-ACCT-A");
    const root = join(dataDir, "account-partner", acctHash);

    const syntheticSecrets = [
      "SynthPgUrlPass11",
      "SynthDbUrlPass22",
      "SynthRedisUrlPass33",
      "SynthMongoUriPass44",
      "SynthAmqpUriPass55",
      "SynthJsonRedisPass66",
      "SynthBareMysqlPass77",
    ];

    const messageWithConnStrings = [
      "Email my team these staging endpoints:",
      `DATABASE_URL=postgres://app:${syntheticSecrets[0]}@db:5432/app`,
      `DB_URL="postgresql://admin:${syntheticSecrets[1]}@10.0.0.9:5432/prod?sslmode=require"`,
      `REDIS_URL=redis://:${syntheticSecrets[2]}@cache:6379/0`,
      `MONGO_URI=mongodb+srv://svc_user:${syntheticSecrets[3]}@cluster0.example.net/crm`,
      `QUEUE_URI=amqps://worker:${syntheticSecrets[4]}@broker.internal:5671/vhost`,
      `{"CACHE_URL": "rediss://default:${syntheticSecrets[5]}@cache.internal:6380/1"}`,
      `mysql://root:${syntheticSecrets[6]}@127.0.0.1:3306/app`,
    ].join(" ");

    const msgId = "msg-55555555-1111-4222-8333-444444444444";
    const res = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: msgId, message: messageWithConnStrings }),
    });
    expect(res.status).toBe(200);
    const rawResp = await res.text();
    const parsed = JSON.parse(rawResp) as {
      sessionId: string;
      userMessageRedacted: string;
      handoff?: { redactedSummary: string };
      auditReceipt: { redactionResult: { passed: boolean; redactedCount: number } };
    };

    expect(parsed.auditReceipt.redactionResult.passed).toBe(true);
    expect(parsed.auditReceipt.redactionResult.redactedCount).toBeGreaterThanOrEqual(syntheticSecrets.length);

    for (const leaked of syntheticSecrets) {
      expect(rawResp).not.toContain(leaked);
      expect(parsed.userMessageRedacted).not.toContain(leaked);
      expect(parsed.handoff?.redactedSummary ?? "").not.toContain(leaked);
    }

    const digest = messageDigest(acctHash, msgId);
    const filesToCheck = [
      join(root, "handoffs.json"),
      join(root, "audit.jsonl"),
      join(root, "sessions", `${parsed.sessionId}.json`),
      join(root, "commits", `${digest}.json`),
    ];
    for (const filePath of filesToCheck) {
      const content = await readFile(filePath, "utf8");
      for (const leaked of syntheticSecrets) {
        expect(content).not.toContain(leaked);
      }
    }

    // Shared contracts redactor must stay aligned with runtime redactor
    const contractCheck = contractsRedactPartnerText(messageWithConnStrings);
    expect(contractCheck.redactedCount).toBeGreaterThanOrEqual(syntheticSecrets.length);
    for (const leaked of syntheticSecrets) {
      expect(contractCheck.text).not.toContain(leaked);
    }

    // Ordinary public URLs, @handle paths, credential-free DB host URLs, and prose MUST NOT be over-redacted
    const ordinaryPublicUrlsAndProse =
      "Check SITE_URL=https://studio.avirasphere.com/partner and PUBLIC_URI=https://medium.com/@avirasphere/updates?tab=1#top plus https://docs.example.com/guide and DATABASE_URL=postgres://db:5432/app for key metrics.";
    const safeRes = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({
        sessionId: parsed.sessionId,
        messageId: "msg-66666666-1111-4222-8333-444444444444",
        message: ordinaryPublicUrlsAndProse,
      }),
    });
    expect(safeRes.status).toBe(200);
    const safeBody = await safeRes.json() as {
      userMessageRedacted: string;
      auditReceipt: { redactionResult: { passed: boolean; redactedCount: number } };
    };
    expect(safeBody.userMessageRedacted).toBe(ordinaryPublicUrlsAndProse);
    expect(safeBody.auditReceipt.redactionResult.redactedCount).toBe(0);
    expect(contractsRedactPartnerText(ordinaryPublicUrlsAndProse)).toEqual({
      text: ordinaryPublicUrlsAndProse,
      redactedCount: 0,
    });
  });
});
