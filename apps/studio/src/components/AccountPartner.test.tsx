import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCOUNT_PARTNER_INITIAL_DISCLOSURE,
  ACCOUNT_PARTNER_WORKING_NAME,
  type AccountPartnerContext,
  type PartnerChatResponse,
} from "@avirasphere/contracts";
import { App } from "../App";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function sampleContext(): AccountPartnerContext {
  return {
    account: {
      accountIdHash: "11223344556677889900aabbccddeeff",
      displayName: "Synthetic Avirasphere Canary Account",
      businessType: "Local Service Showcase (Synthetic Fixture)",
      syntheticFixture: true,
    },
    identity: {
      workingName: ACCOUNT_PARTNER_WORKING_NAME,
      initialDisclosure: ACCOUNT_PARTNER_INITIAL_DISCLOSURE,
    },
    goals: [
      {
        id: "goal-1",
        title: "Increase published 360 tour embeds",
        detail: "Publish 2 showroom walkthroughs this month.",
        status: "active",
        enteredBy: "operator",
        updatedAt: "2026-12-09T10:00:00.000Z",
      },
    ],
    ownedTools: [
      {
        id: "avirasphere-360-studio",
        name: "Avirasphere 360 Studio",
        status: "activated",
        evidenceId: "ev-tool-studio-360",
        summary: "Create and host interactive 360 tours.",
        howToSteps: ["Open Studio", "Upload panorama", "Publish revision"],
      },
    ],
    competitorSources: [
      {
        id: "comp-1",
        competitorName: "Metro 360 Showcase (Synthetic Fixture)",
        evidenceId: "ev-comp-metro-1",
        title: "Public Listing Benchmark (Synthetic)",
        url: "https://example.invalid/fixtures/metro-360",
        observedAt: "2026-12-09",
        excerpt: "Publishes 6 showroom panoramas on its landing page.",
        evidenceClass: "synthetic_fixture",
      },
    ],
    suggestions: [
      {
        id: "sug-1",
        title: "Embed your first published 360 tour",
        detail: "Use the existing iframe embed code from Studio.",
        evidenceIds: ["ev-tool-studio-360"],
        evidenceClass: "synthetic_fixture",
        confidence: "high",
      },
    ],
    expansionCandidates: [
      {
        id: "exp-1",
        title: "Multi-location tour roll-up",
        rationale: "Advisory qualification for multi-bay locations.",
        advisory_only: true,
        evidenceIds: ["ev-tool-studio-360"],
        evidenceClass: "synthetic_fixture",
        confidence: "medium",
      },
    ],
    recentHandoffs: [],
    auditCount: 0,
  };
}

describe("Avirasphere Account Partner embedded UI", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/partner");
    window.sessionStorage.clear();
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it("fails closed on /partner when OIDC session is unauthenticated (requirement 12)", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith("/api/v1/auth/session")) {
        return json({ mode: "oidc", authenticated: false });
      }
      return json({ error: "unauthenticated" }, 401);
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "Open Studio from Business Center" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: ACCOUNT_PARTNER_WORKING_NAME })).not.toBeInTheDocument();
  });

  it("renders mandatory AI disclosure, supports goal entry, mode selection, and human handoff display", async () => {
    const user = userEvent.setup();
    const ctx = sampleContext();
    let postedGoalTitle = "";
    const chatReply: PartnerChatResponse = {
      sessionId: "sess_11111111111111111111111111111111",
      idempotentReplay: false,
      turnId: "turn-1",
      messageIdDigest: "aaaa1111bbbb2222cccc3333dddd4444",
      createdAt: "2026-12-09T11:15:00.000Z",
      mode: "suggestion_expansion",
      userMessageRedacted: "Can you send an email with a 20% discount?",
      disclosureIncluded: true,
      reply: `${ACCOUNT_PARTNER_INITIAL_DISCLOSURE}\n\nI cannot send emails or offer discounts in this canary. A human handoff has been recorded for Derek.`,
      citations: [],
      evidenceIds: ["handoff:ho-ui-1"],
      evidenceClass: "read",
      handoff: {
        handoffId: "ho-ui-1",
        createdAt: "2026-12-09T11:15:00.000Z",
        accountIdHash: ctx.account.accountIdHash,
        sessionId: "sess_11111111111111111111111111111111",
        messageIdDigest: "aaaa1111bbbb2222cccc3333dddd4444",
        category: "outbound_communication_blocked",
        reason: "Client requested outbound communication; zero external send.",
        redactedSummary: "Can you send an email with a 20% discount?",
        status: "recorded_no_external_send",
        externalSendPerformed: false,
      },
      guardrailTriggered: "outbound_communication_blocked",
      auditReceipt: {
        receiptId: "rcpt-ui-1",
        timestamp: "2026-12-09T11:15:00.000Z",
        accountIdHash: ctx.account.accountIdHash,
        sessionId: "sess_11111111111111111111111111111111",
        messageIdDigest: "aaaa1111bbbb2222cccc3333dddd4444",
        responseMode: "suggestion_expansion",
        evidenceIds: ["handoff:ho-ui-1"],
        modelRoute: "deterministic-canary-engine-v1",
        handoffState: "recorded_no_external_send",
        handoffId: "ho-ui-1",
        redactionResult: { passed: true, redactedCount: 0 },
      },
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith("/api/v1/auth/session")) {
        return json({
          mode: "oidc",
          authenticated: true,
          principal: {
            subject: "user-derek",
            accountId: "AG-CANARY-DEREK",
            name: "Derek",
            email: "derek@example.invalid",
          },
        });
      }
      if (url === "/api/v1/partner/context") {
        return json(
          postedGoalTitle
            ? {
                ...ctx,
                goals: [
                  ...ctx.goals,
                  {
                    id: "goal-2",
                    title: postedGoalTitle,
                    detail: "",
                    status: "active",
                    enteredBy: "operator",
                    updatedAt: "2026-12-09T11:16:00.000Z",
                  },
                ],
              }
            : ctx,
        );
      }
      if (url === "/api/v1/partner/sessions") return json({ items: [] });
      if (url === "/api/v1/partner/goals" && init?.method === "POST") {
        const parsed = JSON.parse(String(init.body)) as { title: string };
        postedGoalTitle = parsed.title;
        return json({
          goal: {
            id: "goal-2",
            title: postedGoalTitle,
            detail: "",
            status: "active",
            enteredBy: "operator",
            updatedAt: "2026-12-09T11:16:00.000Z",
          },
        }, 201);
      }
      if (url === "/api/v1/partner/chat" && init?.method === "POST") {
        return json(chatReply);
      }
      return json({ error: "not_found" }, 404);
    });

    render(<App />);

    expect(await screen.findByRole("heading", { name: ACCOUNT_PARTNER_WORKING_NAME })).toBeInTheDocument();
    expect(screen.getByRole("note", { name: "AI Partner Disclosure" })).toHaveTextContent(
      ACCOUNT_PARTNER_INITIAL_DISCLOSURE,
    );
    expect(screen.getByText("Avirasphere 360 Studio")).toBeInTheDocument();
    expect(screen.getByText("advisory_only")).toBeInTheDocument();

    // Theme toggle works (light/dark)
    const themeBtn = screen.getByRole("button", { name: "Dark theme" });
    await user.click(themeBtn);
    expect(screen.getByRole("button", { name: "Light theme" })).toHaveAttribute("aria-pressed", "true");

    // Add explicit goal
    await user.type(screen.getByLabelText("New goal title"), "Launch Q1 dealer showcase");
    await user.click(screen.getByRole("button", { name: "Save goal" }));
    expect(await screen.findByText("Launch Q1 dealer showcase")).toBeInTheDocument();

    // Send chat message and verify recorded handoff card renders
    await user.click(screen.getByRole("tab", { name: "Suggestions" }));
    await user.type(screen.getByLabelText("Ask your Avirasphere Account Partner"), "Can you send an email with a 20% discount?");
    await user.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Human handoff recorded · No external send");
      expect(screen.getByRole("status")).toHaveTextContent("ho-ui-1");
    });
  });
});
