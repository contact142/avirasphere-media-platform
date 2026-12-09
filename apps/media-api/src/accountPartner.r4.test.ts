// @vitest-environment node

import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { exportJWK, SignJWT } from "jose";
import { redactPartnerText as contractsRedactPartnerText } from "@avirasphere/contracts";
import { createMediaServer } from "./app.js";

const SESSION_SECRET = "account-partner-r4-test-secret-32-chars-min";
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
  pubJwk.kid = "partner-r4-key";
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
          .setProtectedHeader({ alg: "RS256", kid: "partner-r4-key" })
          .setIssuer(origin)
          .setAudience("partner-r4-client")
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
  const dataDir = await mkdtemp(join(tmpdir(), "partner-r4-test-"));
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
      clientId: "partner-r4-client",
      clientSecret: "partner-r4-client-secret",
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

describe("Avirasphere Account Partner r4 blocker regressions", () => {
  it("R4-1 (B1): redacts env/prefixed credential assignments (*_SECRET, *_KEY, *_PASSWORD, *_TOKEN) everywhere without over-redacting ordinary prose", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const acctHash = accountHash("AG-ACCT-A");
    const root = join(dataDir, "account-partner", acctHash);

    const syntheticSecrets = [
      "SynthAwsSecretVal9911",
      "SynthGoogleApiKeyVal8822",
      "SynthDbPasswordVal7733",
      "SynthShortDbPass6644",
      "SynthAwsSessionTok5555",
      "SynthStripeSignKey4466",
      "SynthPgPassVal3377",
      "SynthOauthClientSec2288",
    ];

    const messageWithEnvCreds = [
      "Email my team with these test settings:",
      `AWS_SECRET_ACCESS_KEY=${syntheticSecrets[0]}`,
      `GOOGLE_API_KEY=${syntheticSecrets[1]}`,
      `DATABASE_PASSWORD="${syntheticSecrets[2]}"`,
      `DB_PASSWORD=${syntheticSecrets[3]}`,
      `AWS_SESSION_TOKEN=${syntheticSecrets[4]}`,
      `STRIPE_SIGNING_KEY: ${syntheticSecrets[5]}`,
      `PGPASSWORD=${syntheticSecrets[6]}`,
      `{"OAUTH_CLIENT_SECRET": "${syntheticSecrets[7]}"}`,
    ].join(" ");

    const msgId = "msg-aaaaaaaa-1111-4222-8333-444444444444";
    const res = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: msgId, message: messageWithEnvCreds }),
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

    // Shared contracts redactor must stay aligned with runtime redactor (zero drift)
    const contractCheck = contractsRedactPartnerText(messageWithEnvCreds);
    expect(contractCheck.redactedCount).toBeGreaterThanOrEqual(syntheticSecrets.length);
    for (const leaked of syntheticSecrets) {
      expect(contractCheck.text).not.toContain(leaked);
    }

    // Ordinary prose must NOT be over-redacted
    const ordinaryProse =
      "Key: focus on local SEO. Primary key: grow bookings. Goal: improve key metrics and passwordless onboarding; never share a secret tip publicly. Status: active.";
    const proseRes = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({
        sessionId: parsed.sessionId,
        messageId: "msg-bbbbbbbb-1111-4222-8333-444444444444",
        message: ordinaryProse,
      }),
    });
    expect(proseRes.status).toBe(200);
    const proseBody = await proseRes.json() as {
      userMessageRedacted: string;
      auditReceipt: { redactionResult: { passed: boolean; redactedCount: number } };
    };
    expect(proseBody.userMessageRedacted).toBe(ordinaryProse);
    expect(proseBody.auditReceipt.redactionResult.redactedCount).toBe(0);
    expect(contractsRedactPartnerText(ordinaryProse)).toEqual({ text: ordinaryProse, redactedCount: 0 });
  });

  it("R4-2 (B2): rejects valid-shape pending or committed commits with inconsistent top-level/nested handoff or audit semantics and never claims missing handoffs", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const acctHash = accountHash("AG-ACCT-A");
    const root = join(dataDir, "account-partner", acctHash);
    const commitsDir = join(root, "commits");
    const sessionsDir = join(root, "sessions");
    await mkdir(commitsDir, { recursive: true, mode: 0o700 });
    await mkdir(sessionsDir, { recursive: true, mode: 0o700 });

    const nowIso = "2026-12-09T13:10:00.000Z";
    const sessionId = "sess_11112222333344445555666677778888";

    const buildBaseCommit = (messageId: string, state: "pending" | "committed" = "pending") => {
      const digest = messageDigest(acctHash, messageId);
      const handoff = {
        handoffId: "ho-inconsistent1",
        createdAt: nowIso,
        accountIdHash: acctHash,
        sessionId,
        messageIdDigest: digest,
        category: "outbound_communication_blocked" as const,
        reason: "Client requested outbound email/SMS/chat communication; canary blocks all external sends.",
        redactedSummary: "Email my team about updates.",
        status: "recorded_no_external_send" as const,
        externalSendPerformed: false as const,
      };
      const auditReceipt = {
        receiptId: "rcpt-inconsistent1",
        timestamp: nowIso,
        accountIdHash: acctHash,
        sessionId,
        messageIdDigest: digest,
        responseMode: "goals_and_progress" as const,
        evidenceIds: [`handoff:${handoff.handoffId}`],
        modelRoute: "deterministic-canary-engine-v1",
        handoffState: "recorded_no_external_send" as const,
        handoffId: handoff.handoffId,
        redactionResult: { passed: true, redactedCount: 0 },
      };
      const turn = {
        turnId: "turn-inconsistent1",
        messageIdDigest: digest,
        createdAt: nowIso,
        mode: "goals_and_progress" as const,
        userMessageRedacted: "Email my team about updates.",
        disclosureIncluded: true,
        reply: "Recorded human handoff.",
        citations: [],
        evidenceIds: [`handoff:${handoff.handoffId}`],
        evidenceClass: "read" as const,
        handoff,
        guardrailTriggered: "outbound_communication_blocked",
        auditReceipt,
      };
      return {
        digest,
        commit: {
          version: 1 as const,
          state,
          sessionId,
          messageIdDigest: digest,
          sessionCreatedAt: nowIso,
          turn,
          handoff,
          auditReceipt,
        },
      };
    };

    // Case 1 (exact Codex r3 probe): top-level handoff omitted while turn.handoff & auditReceipt claim handoff
    const msg1 = "msg-10000001-1111-4222-8333-444444444444";
    const c1 = buildBaseCommit(msg1, "pending");
    const c1Broken = { ...c1.commit };
    delete (c1Broken as { handoff?: unknown }).handoff;
    const c1Path = join(commitsDir, `${c1.digest}.json`);
    const c1Raw = JSON.stringify(c1Broken, null, 2);
    await writeFile(c1Path, c1Raw, { mode: 0o600 });

    const r1 = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: msg1, message: "Email my team about updates." }),
    });
    expect(r1.status).toBe(500);
    expect(await readFile(c1Path, "utf8")).toBe(c1Raw);
    expect((await readdir(sessionsDir)).filter((f) => f.endsWith(".json"))).toHaveLength(0);
    await expect(readFile(join(root, "audit.jsonl"), "utf8")).rejects.toThrow();
    await expect(readFile(join(root, "handoffs.json"), "utf8")).rejects.toThrow();

    // Case 2: top-level handoff present while turn.handoff omitted
    const msg2 = "msg-10000002-1111-4222-8333-444444444444";
    const c2 = buildBaseCommit(msg2, "pending");
    const c2TurnNoHandoff = { ...c2.commit.turn };
    delete (c2TurnNoHandoff as { handoff?: unknown }).handoff;
    const c2Broken = { ...c2.commit, turn: c2TurnNoHandoff };
    const c2Path = join(commitsDir, `${c2.digest}.json`);
    const c2Raw = JSON.stringify(c2Broken, null, 2);
    await writeFile(c2Path, c2Raw, { mode: 0o600 });

    const r2 = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: msg2, message: "Email my team about updates." }),
    });
    expect(r2.status).toBe(500);
    expect(await readFile(c2Path, "utf8")).toBe(c2Raw);

    // Case 3: top-level auditReceipt differs from turn.auditReceipt (different handoffState/receiptId)
    const msg3 = "msg-10000003-1111-4222-8333-444444444444";
    const c3 = buildBaseCommit(msg3, "pending");
    const c3Broken = {
      ...c3.commit,
      auditReceipt: {
        ...c3.commit.auditReceipt,
        receiptId: "rcpt-mismatched99",
      },
    };
    const c3Path = join(commitsDir, `${c3.digest}.json`);
    const c3Raw = JSON.stringify(c3Broken, null, 2);
    await writeFile(c3Path, c3Raw, { mode: 0o600 });

    const r3 = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: msg3, message: "Email my team about updates." }),
    });
    expect(r3.status).toBe(500);
    expect(await readFile(c3Path, "utf8")).toBe(c3Raw);

    // Case 4: neither commit.handoff nor turn.handoff is present, yet auditReceipt claims handoff recorded
    const msg4 = "msg-10000004-1111-4222-8333-444444444444";
    const c4 = buildBaseCommit(msg4, "pending");
    const c4TurnNoHandoff = { ...c4.commit.turn };
    delete (c4TurnNoHandoff as { handoff?: unknown }).handoff;
    const c4Broken = { ...c4.commit, turn: c4TurnNoHandoff };
    delete (c4Broken as { handoff?: unknown }).handoff;
    const c4Path = join(commitsDir, `${c4.digest}.json`);
    const c4Raw = JSON.stringify(c4Broken, null, 2);
    await writeFile(c4Path, c4Raw, { mode: 0o600 });

    const r4 = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: msg4, message: "Email my team about updates." }),
    });
    expect(r4.status).toBe(500);
    expect(await readFile(c4Path, "utf8")).toBe(c4Raw);
    expect((await readdir(sessionsDir)).filter((f) => f.endsWith(".json"))).toHaveLength(0);
    await expect(readFile(join(root, "audit.jsonl"), "utf8")).rejects.toThrow();

    // Case 5: committed record claims a handoff while handoffs.json lacks that handoffId
    const msg5 = "msg-10000005-1111-4222-8333-444444444444";
    const c5 = buildBaseCommit(msg5, "committed");
    const c5Path = join(commitsDir, `${c5.digest}.json`);
    const c5Raw = JSON.stringify(c5.commit, null, 2);
    await writeFile(c5Path, c5Raw, { mode: 0o600 });
    await writeFile(join(root, "handoffs.json"), "[]", { mode: 0o600 });

    const r5 = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: msg5, message: "Email my team about updates." }),
    });
    expect(r5.status).toBe(500);
    expect(await readFile(c5Path, "utf8")).toBe(c5Raw);
  });
});
