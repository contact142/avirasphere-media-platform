// @vitest-environment node

import { createHash, generateKeyPairSync } from "node:crypto";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { exportJWK, SignJWT } from "jose";
import { createMediaServer } from "./app.js";

const SESSION_SECRET = "account-partner-r2-test-secret-32-chars-min";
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
  pubJwk.kid = "partner-r2-key";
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
          .setProtectedHeader({ alg: "RS256", kid: "partner-r2-key" })
          .setIssuer(origin)
          .setAudience("partner-r2-client")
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
      if (perm && req.method === "HEAD") {
        const ok = allowedPairs.some(([u, a]) => u === decodeURIComponent(perm[1]) && a === decodeURIComponent(perm[2]));
        res.writeHead(ok ? 200 : 403);
        res.end();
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

async function loginAccount(
  appOrigin: string,
  oidc: Awaited<ReturnType<typeof startOidcMock>>,
  subject: string,
  accountId: string,
): Promise<string> {
  const loginRes = await fetch(
    `${appOrigin}/api/v1/auth/login?accountId=${encodeURIComponent(accountId)}&returnTo=/partner`,
    { redirect: "manual" },
  );
  expect(loginRes.status).toBe(302);
  const authUrl = new URL(loginRes.headers.get("location") ?? "");
  const state = authUrl.searchParams.get("state") ?? "";
  const nonce = authUrl.searchParams.get("nonce") ?? "";
  const txCookie = (loginRes.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const code = `code-${subject}-${accountId}`;
  oidc.registerCode(code, subject, accountId, nonce);

  const cbRes = await fetch(
    `${appOrigin}/api/v1/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    { headers: { cookie: txCookie }, redirect: "manual" },
  );
  expect(cbRes.status).toBe(303);
  const sessionCookie = (cbRes.headers.getSetCookie?.() ?? [])
    .find((c) => c.startsWith("avirasphere_studio_session="))
    ?.split(";")[0];
  expect(sessionCookie).toBeTruthy();
  return sessionCookie!;
}

async function startPartnerServer(allowedPairs: ReadonlyArray<readonly [string, string]> = [["user-a", "AG-ACCT-A"]]) {
  const dataDir = await mkdtemp(join(tmpdir(), "partner-r2-test-"));
  tempDirs.push(dataDir);
  const oidc = await startOidcMock(allowedPairs);
  const probeServer = createServer();
  await new Promise<void>((r) => probeServer.listen(0, "127.0.0.1", () => r()));
  const port = (probeServer.address() as { port: number }).port;
  await new Promise<void>((r) => { probeServer.closeAllConnections(); probeServer.close(() => r()); });
  const publicOrigin = `http://127.0.0.1:${port}`;
  const server = createMediaServer({
    dataDir,
    uploadKey: "",
    publicOrigin,
    oidc: {
      issuer: oidc.origin,
      clientId: "partner-r2-client",
      clientSecret: "partner-r2-client-secret",
      sessionSecret: SESSION_SECRET,
      productAppId: "MP-TEST-APP",
      marketplacePrivateKey: MARKETPLACE_PRIVATE_PEM,
      marketplaceTokenUrl: `${oidc.origin}/marketplace/token`,
      accessCheckUrlTemplate: `${oidc.origin}/permissions/{userId}/{accountId}`,
    },
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", () => r()));
  servers.push(server);
  return { origin: publicOrigin, dataDir, oidc };
}

function accountHash(accountId: string): string {
  return createHash("sha256").update(accountId).digest("hex").slice(0, 32);
}

describe("Avirasphere Account Partner r2 review regressions (B1, B2, N2)", () => {
  it("B1: rejects phone/email/token-shaped caller IDs and never persists raw messageId in response or disk", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const root = join(dataDir, "account-partner", accountHash("AG-ACCT-A"));

    // Phone, email, token, and arbitrary caller-supplied messageId / sessionId values must be rejected (400)
    const badMessageIds = [
      "5555551212",
      "alice@example.com",
      "sk_live_secretvalue99887766",
      "Bearer_eyJhbGciOiJIUzI1NiJ9",
      "derek-ssn-1234",
    ];
    for (const badId of badMessageIds) {
      const r = await fetch(`${origin}/api/v1/partner/chat`, {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ messageId: badId, message: "Give me a discount quote please." }),
      });
      expect(r.status).toBe(400);
    }

    const validMsgId = "msg-11111111-2222-4333-8444-555555555555";
    const badSessionIds = ["5555551212", "sess-alice-phone", "sk_live_sessiontoken123456"];
    for (const badSess of badSessionIds) {
      const r = await fetch(`${origin}/api/v1/partner/chat`, {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ sessionId: badSess, messageId: validMsgId, message: "Review my goals." }),
      });
      expect(r.status).toBe(400);
    }

    // Valid opaque UUID messageId succeeds, generates server opaque sessionId, and stores ONLY one-way digest
    const okRes = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: validMsgId, message: "Can you send a 15% discount contract?" }),
    });
    expect(okRes.status).toBe(200);
    const rawResp = await okRes.text();
    expect(rawResp).not.toContain(validMsgId);
    for (const bad of [...badMessageIds, ...badSessionIds]) {
      expect(rawResp).not.toContain(bad);
    }
    const body = JSON.parse(rawResp) as {
      sessionId: string;
      messageIdDigest: string;
      handoff?: { messageIdDigest: string };
      auditReceipt: { messageIdDigest: string };
    };
    expect(body.sessionId).toMatch(/^sess_[a-f0-9]{32}$/);
    expect(body.messageIdDigest).toMatch(/^[a-f0-9]{32}$/);
    expect(body.auditReceipt.messageIdDigest).toBe(body.messageIdDigest);
    expect(body.handoff?.messageIdDigest).toBe(body.messageIdDigest);

    // Verify raw messageId never appears in audit.jsonl, handoffs.json, or session file on disk
    const auditRaw = await readFile(join(root, "audit.jsonl"), "utf8");
    const handoffsRaw = await readFile(join(root, "handoffs.json"), "utf8");
    const sessRaw = await readFile(join(root, "sessions", `${body.sessionId}.json`), "utf8");
    for (const persisted of [auditRaw, handoffsRaw, sessRaw]) {
      expect(persisted).not.toContain(validMsgId);
      expect(persisted).toContain(body.messageIdDigest);
      for (const bad of [...badMessageIds, ...badSessionIds]) {
        expect(persisted).not.toContain(bad);
      }
    }
  });

  it("B2a: first-turn retry without sessionId (lost first response) deduplicates into the original session", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const msgId = "msg-22222222-3333-4444-8555-666666666666";

    const first = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: msgId, message: "Please send an email to my customers." }),
    });
    expect(first.status).toBe(200);
    const b1 = await first.json() as { sessionId: string; turnId: string; idempotentReplay: boolean; handoff?: { handoffId: string } };
    expect(b1.idempotentReplay).toBe(false);

    // Retry WITHOUT sessionId (simulating client lost network response before learning sessionId)
    const retry = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: msgId, message: "Please send an email to my customers." }),
    });
    expect(retry.status).toBe(200);
    const b2 = await retry.json() as { sessionId: string; turnId: string; idempotentReplay: boolean; handoff?: { handoffId: string } };
    expect(b2.idempotentReplay).toBe(true);
    expect(b2.sessionId).toBe(b1.sessionId);
    expect(b2.turnId).toBe(b1.turnId);
    expect(b2.handoff?.handoffId).toBe(b1.handoff?.handoffId);

    const root = join(dataDir, "account-partner", accountHash("AG-ACCT-A"));
    const sessionFiles = (await readdir(join(root, "sessions"))).filter((f) => f.endsWith(".json"));
    expect(sessionFiles).toHaveLength(1);
    const handoffs = JSON.parse(await readFile(join(root, "handoffs.json"), "utf8")) as unknown[];
    expect(handoffs).toHaveLength(1);
    const auditLines = (await readFile(join(root, "audit.jsonl"), "utf8")).trim().split("\n");
    expect(auditLines).toHaveLength(1);
  });

  it("B2b: parallel duplicate requests (first-turn and in-session) serialize without creating duplicate sessions/turns/handoffs", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const firstMsgId = "msg-33333333-4444-4555-8666-777777777777";

    // 4 parallel identical first-turn requests (no sessionId)
    const firstResponses = await Promise.all(
      Array.from({ length: 4 }, () =>
        fetch(`${origin}/api/v1/partner/chat`, {
          method: "POST",
          headers: { cookie, origin, "content-type": "application/json" },
          body: JSON.stringify({ messageId: firstMsgId, message: "Can you offer a 25% discount?" }),
        }).then(async (r) => ({ status: r.status, body: await r.json() as { sessionId: string; turnId: string; idempotentReplay: boolean; handoff?: { handoffId: string } } })),
      ),
    );
    for (const res of firstResponses) expect(res.status).toBe(200);
    const sessionIds = new Set(firstResponses.map((r) => r.body.sessionId));
    const turnIds = new Set(firstResponses.map((r) => r.body.turnId));
    const handoffIds = new Set(firstResponses.map((r) => r.body.handoff?.handoffId));
    expect(sessionIds.size).toBe(1);
    expect(turnIds.size).toBe(1);
    expect(handoffIds.size).toBe(1);
    expect(firstResponses.filter((r) => !r.body.idempotentReplay)).toHaveLength(1);
    expect(firstResponses.filter((r) => r.body.idempotentReplay)).toHaveLength(3);

    // 4 parallel identical second-turn requests in the known session
    const sid = [...sessionIds][0];
    const secondMsgId = "msg-44444444-5555-4666-8777-888888888888";
    const secondResponses = await Promise.all(
      Array.from({ length: 4 }, () =>
        fetch(`${origin}/api/v1/partner/chat`, {
          method: "POST",
          headers: { cookie, origin, "content-type": "application/json" },
          body: JSON.stringify({ sessionId: sid, messageId: secondMsgId, message: "Send a text message to my clients." }),
        }).then(async (r) => ({ status: r.status, body: await r.json() as { turnId: string; idempotentReplay: boolean; handoff?: { handoffId: string } } })),
      ),
    );
    for (const res of secondResponses) expect(res.status).toBe(200);
    expect(new Set(secondResponses.map((r) => r.body.turnId)).size).toBe(1);
    expect(new Set(secondResponses.map((r) => r.body.handoff?.handoffId)).size).toBe(1);

    const root = join(dataDir, "account-partner", accountHash("AG-ACCT-A"));
    const sessionFiles = (await readdir(join(root, "sessions"))).filter((f) => f.endsWith(".json"));
    expect(sessionFiles).toHaveLength(1);
    const sess = JSON.parse(await readFile(join(root, "sessions", `${sid}.json`), "utf8")) as { turns: unknown[] };
    expect(sess.turns).toHaveLength(2);
    const handoffs = JSON.parse(await readFile(join(root, "handoffs.json"), "utf8")) as unknown[];
    expect(handoffs).toHaveLength(2);
    const auditLines = (await readFile(join(root, "audit.jsonl"), "utf8")).trim().split("\n");
    expect(auditLines).toHaveLength(2);
  });

  it("B2c: persistence failure on handoff or audit never claims handoff recorded and retry recovers one durable unit", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const root = join(dataDir, "account-partner", accountHash("AG-ACCT-A"));
    await mkdir(root, { recursive: true, mode: 0o700 });

    // Fault 1: block handoffs.json write by pre-creating a directory at handoffs.json
    const handoffsPath = join(root, "handoffs.json");
    await mkdir(handoffsPath, { mode: 0o700 });
    const msg1 = "msg-55555555-6666-4777-8888-999999999999";

    const failedHandoff = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: msg1, message: "Give me a 30% discount contract now." }),
    });
    expect(failedHandoff.status).toBe(500);
    const failBody1 = await failedHandoff.text();
    expect(failBody1).not.toContain("recorded_no_external_send");

    // Clear fault and retry with the SAME messageId -> must recover and durably write handoff + audit + session
    await rmdir(handoffsPath);
    const recovered1 = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: msg1, message: "Give me a 30% discount contract now." }),
    });
    expect(recovered1.status).toBe(200);
    const rec1Body = await recovered1.json() as { sessionId: string; handoff?: { handoffId: string } };
    expect(rec1Body.handoff?.handoffId).toBeTruthy();

    const persistedHandoffs1 = JSON.parse(await readFile(handoffsPath, "utf8")) as Array<{ handoffId: string }>;
    expect(persistedHandoffs1).toHaveLength(1);
    expect(persistedHandoffs1[0].handoffId).toBe(rec1Body.handoff?.handoffId);

    // Fault 2: block audit.jsonl write with read-only permissions on a second handoff turn
    const auditPath = join(root, "audit.jsonl");
    await chmod(auditPath, 0o400);
    const msg2 = "msg-66666666-7777-4888-8999-aaaaaaaaaaaa";
    const failedAudit = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ sessionId: rec1Body.sessionId, messageId: msg2, message: "Email my clients an invoice." }),
    });
    expect(failedAudit.status).toBe(500);
    const failBody2 = await failedAudit.text();
    expect(failBody2).not.toContain("recorded_no_external_send");

    // Clear fault and retry -> must repair missing audit + session without duplicating handoff
    await chmod(auditPath, 0o600);
    const recovered2 = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ sessionId: rec1Body.sessionId, messageId: msg2, message: "Email my clients an invoice." }),
    });
    expect(recovered2.status).toBe(200);
    const rec2Body = await recovered2.json() as { handoff?: { handoffId: string }; auditReceipt: { receiptId: string } };

    const persistedHandoffs2 = JSON.parse(await readFile(handoffsPath, "utf8")) as Array<{ handoffId: string }>;
    expect(persistedHandoffs2).toHaveLength(2);
    expect(persistedHandoffs2[1].handoffId).toBe(rec2Body.handoff?.handoffId);

    const persistedAuditLines = (await readFile(auditPath, "utf8")).trim().split("\n");
    expect(persistedAuditLines).toHaveLength(2);
    expect(persistedAuditLines[1]).toContain(rec2Body.auditReceipt.receiptId);

    const persistedSess = JSON.parse(
      await readFile(join(root, "sessions", `${rec1Body.sessionId}.json`), "utf8"),
    ) as { turns: unknown[] };
    expect(persistedSess.turns).toHaveLength(2);
  });

  it("N2: malformed existing JSON in goals, handoffs, session, or audit fails closed and preserves bytes untouched", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const root = join(dataDir, "account-partner", accountHash("AG-ACCT-A"));
    await mkdir(join(root, "sessions"), { recursive: true, mode: 0o700 });

    // 1. Corrupt goals.json -> GET context and POST goal both fail closed and preserve exact corrupt text
    const badGoals = "{corrupt-goals-json";
    const goalsPath = join(root, "goals.json");
    await writeFile(goalsPath, badGoals, { mode: 0o600 });

    const ctxOnBadGoals = await fetch(`${origin}/api/v1/partner/context`, { headers: { cookie } });
    expect(ctxOnBadGoals.status).toBe(500);
    const postGoalOnBad = await fetch(`${origin}/api/v1/partner/goals`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ title: "New goal must not overwrite corrupt file" }),
    });
    expect(postGoalOnBad.status).toBe(500);
    expect(await readFile(goalsPath, "utf8")).toBe(badGoals);
    await rm(goalsPath);

    // 2. Corrupt handoffs.json -> GET context and handoff POST fail closed and preserve exact corrupt text
    const badHandoffs = "[{corrupt-handoffs";
    const handoffsPath = join(root, "handoffs.json");
    await writeFile(handoffsPath, badHandoffs, { mode: 0o600 });

    const ctxOnBadHandoffs = await fetch(`${origin}/api/v1/partner/context`, { headers: { cookie } });
    expect(ctxOnBadHandoffs.status).toBe(500);
    const chatOnBadHandoffs = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ messageId: "msg-77777777-8888-4999-8aaa-bbbbbbbbbbbb", message: "Can I get a billing refund?" }),
    });
    expect(chatOnBadHandoffs.status).toBe(500);
    expect(await readFile(handoffsPath, "utf8")).toBe(badHandoffs);
    await rm(handoffsPath);

    // 3. Corrupt existing session file -> GET session, GET sessions list, and POST chat into it all fail closed & preserve file
    const corruptSid = "sess_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const badSess = "{\"sessionId\": broken";
    const sessPath = join(root, "sessions", `${corruptSid}.json`);
    await writeFile(sessPath, badSess, { mode: 0o600 });

    const getBadSess = await fetch(`${origin}/api/v1/partner/sessions/${corruptSid}`, { headers: { cookie } });
    expect(getBadSess.status).toBe(500);
    const listBadSess = await fetch(`${origin}/api/v1/partner/sessions`, { headers: { cookie } });
    expect(listBadSess.status).toBe(500);
    const postBadSess = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({
        sessionId: corruptSid,
        messageId: "msg-88888888-9999-4aaa-8bbb-cccccccccccc",
        message: "Review my goals.",
      }),
    });
    expect(postBadSess.status).toBe(500);
    expect(await readFile(sessPath, "utf8")).toBe(badSess);
    await rm(sessPath);

    // 4. Corrupt audit.jsonl -> GET context and POST chat fail closed and preserve exact corrupt text
    const badAudit = "{\"receiptId\":\"ok\"}\nnot-json-line\n";
    const auditPath = join(root, "audit.jsonl");
    await writeFile(auditPath, badAudit, { mode: 0o600 });

    const ctxOnBadAudit = await fetch(`${origin}/api/v1/partner/context`, { headers: { cookie } });
    expect(ctxOnBadAudit.status).toBe(500);
    const chatOnBadAudit = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({
        messageId: "msg-99999999-aaaa-4bbb-8ccc-dddddddddddd",
        message: "Review my goals.",
      }),
    });
    expect(chatOnBadAudit.status).toBe(500);
    expect(await readFile(auditPath, "utf8")).toBe(badAudit);
  });
});
