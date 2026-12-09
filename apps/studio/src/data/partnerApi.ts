import type {
  AccountPartnerContext,
  PartnerChatRequest,
  PartnerChatResponse,
  PartnerGoal,
  PartnerSessionRecord,
  PartnerSessionSummary,
} from "@avirasphere/contracts";

export class PartnerApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PartnerApiError";
    this.status = status;
    this.code = code;
  }
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  const payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!response.ok) {
    const code = typeof payload.code === "string" ? payload.code : `http_${response.status}`;
    const message = typeof payload.message === "string" ? payload.message : `Request failed (${response.status})`;
    throw new PartnerApiError(response.status, code, message);
  }
  return payload as T;
}

export async function getPartnerContext(): Promise<AccountPartnerContext> {
  const response = await fetch("/api/v1/partner/context", {
    method: "GET",
    credentials: "same-origin",
    headers: { accept: "application/json" },
  });
  return readJson<AccountPartnerContext>(response);
}

export async function createPartnerGoal(input: {
  title: string;
  detail?: string;
  status?: PartnerGoal["status"];
}): Promise<PartnerGoal> {
  const response = await fetch("/api/v1/partner/goals", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await readJson<{ goal: PartnerGoal }>(response);
  return payload.goal;
}

export async function listPartnerSessions(): Promise<readonly PartnerSessionSummary[]> {
  const response = await fetch("/api/v1/partner/sessions", {
    method: "GET",
    credentials: "same-origin",
    headers: { accept: "application/json" },
  });
  const payload = await readJson<{ items: readonly PartnerSessionSummary[] }>(response);
  return payload.items ?? [];
}

export async function getPartnerSession(sessionId: string): Promise<PartnerSessionRecord> {
  const response = await fetch(`/api/v1/partner/sessions/${encodeURIComponent(sessionId)}`, {
    method: "GET",
    credentials: "same-origin",
    headers: { accept: "application/json" },
  });
  return readJson<PartnerSessionRecord>(response);
}

export async function sendPartnerMessage(request: PartnerChatRequest): Promise<PartnerChatResponse> {
  const response = await fetch("/api/v1/partner/chat", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(request),
  });
  return readJson<PartnerChatResponse>(response);
}
