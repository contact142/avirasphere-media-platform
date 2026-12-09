import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  ACCOUNT_PARTNER_INITIAL_DISCLOSURE,
  ACCOUNT_PARTNER_WORKING_NAME,
  type AccountPartnerContext,
  type PartnerChatTurn,
  type PartnerResponseMode,
} from "@avirasphere/contracts";
import type { StudioSession } from "../data/mediaApi";
import {
  createPartnerGoal,
  getPartnerContext,
  getPartnerSession,
  listPartnerSessions,
  PartnerApiError,
  sendPartnerMessage,
} from "../data/partnerApi";

export interface AccountPartnerProps {
  readonly session: StudioSession;
  readonly onBack?: () => void;
}

const MODE_OPTIONS: ReadonlyArray<{
  readonly id: PartnerResponseMode;
  readonly label: string;
  readonly prompt: string;
}> = [
  {
    id: "goals_and_progress",
    label: "Goals & progress",
    prompt: "Review my current goals and next steps.",
  },
  {
    id: "tool_adoption",
    label: "How to use tools",
    prompt: "How do I get more value from my activated tools?",
  },
  {
    id: "service_value_status",
    label: "Service status",
    prompt: "Summarize our current service value and recent progress.",
  },
  {
    id: "competitor_comparison",
    label: "Competitors",
    prompt: "Compare my account against cited local competitors.",
  },
  {
    id: "suggestion_expansion",
    label: "Suggestions",
    prompt: "Share evidence-backed suggestions and advisory expansion ideas.",
  },
];

function makeMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `msg-${crypto.randomUUID()}`;
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `msg_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function modeLabel(mode: PartnerResponseMode): string {
  return MODE_OPTIONS.find((item) => item.id === mode)?.label ?? mode;
}

export function AccountPartner({ session, onBack }: AccountPartnerProps) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [context, setContext] = useState<AccountPartnerContext | null>(null);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [turns, setTurns] = useState<readonly PartnerChatTurn[]>([]);
  const [selectedMode, setSelectedMode] = useState<PartnerResponseMode>("goals_and_progress");
  const [draft, setDraft] = useState("");
  const [pendingMessageId, setPendingMessageId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [railOpen, setRailOpen] = useState(false);
  const [goalTitle, setGoalTitle] = useState("");
  const [goalDetail, setGoalDetail] = useState("");
  const [savingGoal, setSavingGoal] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const composerId = useId();
  const goalTitleId = useId();
  const goalDetailId = useId();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const [ctx, sessions] = await Promise.all([
          getPartnerContext(),
          listPartnerSessions(),
        ]);
        if (!active) return;
        setContext(ctx);
        if (sessions.length > 0) {
          const latest = await getPartnerSession(sessions[0].sessionId);
          if (!active) return;
          setSessionId(latest.sessionId);
          setTurns(latest.turns);
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof PartnerApiError) {
          setError(err.message);
        } else {
          setError("Could not load your account context. Open Account Partner from Business Center.");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [session.principal?.accountId]);

  useEffect(() => {
    if (typeof transcriptEndRef.current?.scrollIntoView === "function") {
      transcriptEndRef.current.scrollIntoView({ behavior: "auto" });
    }
  }, [turns.length]);

  const handleSend = async (event?: FormEvent, overrideText?: string, overrideMode?: PartnerResponseMode) => {
    event?.preventDefault();
    const message = (overrideText ?? draft).trim();
    if (!message || sending) return;

    const mode = overrideMode ?? selectedMode;
    const messageId = pendingMessageId ?? makeMessageId();
    setPendingMessageId(messageId);
    setSending(true);
    setError(null);

    try {
      const response = await sendPartnerMessage({
        ...(sessionId ? { sessionId } : {}),
        messageId,
        message,
        mode,
      });
      setSessionId(response.sessionId);
      setTurns((prev) => {
        if (prev.some((item) => item.turnId === response.turnId || item.messageIdDigest === response.messageIdDigest)) {
          return prev;
        }
        return [...prev, response];
      });
      setDraft("");
      setPendingMessageId(null);
      const updatedContext = await getPartnerContext();
      setContext(updatedContext);
      inputRef.current?.focus();
    } catch (err) {
      if (err instanceof PartnerApiError) {
        setError(err.message);
      } else {
        setError("Message could not be delivered. Retry uses the same idempotent message ID.");
      }
    } finally {
      setSending(false);
    }
  };

  const handleAddGoal = async (event: FormEvent) => {
    event.preventDefault();
    const title = goalTitle.trim();
    if (!title || savingGoal) return;
    setSavingGoal(true);
    setError(null);
    try {
      await createPartnerGoal({
        title,
        detail: goalDetail.trim() || undefined,
      });
      setGoalTitle("");
      setGoalDetail("");
      const updatedContext = await getPartnerContext();
      setContext(updatedContext);
    } catch (err) {
      setError(err instanceof PartnerApiError ? err.message : "Could not save goal.");
    } finally {
      setSavingGoal(false);
    }
  };

  const workingName = context?.identity.workingName ?? ACCOUNT_PARTNER_WORKING_NAME;
  const disclosureText = context?.identity.initialDisclosure ?? ACCOUNT_PARTNER_INITIAL_DISCLOSURE;

  return (
    <div className="partner-shell" data-partner-theme={theme}>
      <header className="partner-topbar">
        <div className="partner-topbar__title">
          <span className="partner-badge">Canary · No External Send</span>
          <h1>{workingName}</h1>
          <p className="partner-topbar__sub">
            {context
              ? `${context.account.displayName} · ${context.account.businessType} · Synthetic Fixture`
              : "Account-isolated AI workspace"}
          </p>
        </div>
        <div className="partner-topbar__actions">
          {onBack && (
            <button type="button" className="partner-btn partner-btn--ghost" onClick={onBack}>
              Back to Studio
            </button>
          )}
          <button
            type="button"
            className="partner-btn partner-btn--ghost partner-rail-toggle"
            aria-expanded={railOpen}
            aria-controls="partner-context-rail"
            onClick={() => setRailOpen((prev) => !prev)}
          >
            {railOpen ? "Hide Context" : "Account Context"}
          </button>
          <button
            type="button"
            className="partner-btn partner-btn--ghost"
            aria-pressed={theme === "dark"}
            onClick={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
          >
            {theme === "light" ? "Dark theme" : "Light theme"}
          </button>
        </div>
      </header>

      <section className="partner-disclosure" role="note" aria-label="AI Partner Disclosure">
        <strong>AI Disclosure:</strong> {disclosureText}
      </section>

      {error && (
        <div className="partner-alert" role="alert">
          {error}
        </div>
      )}

      <div className="partner-grid">
        <main className="partner-chat-pane" aria-label="Account Partner Conversation">
          <div className="partner-modes" role="tablist" aria-label="Response modes">
            {MODE_OPTIONS.map((option) => {
              const active = selectedMode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`partner-mode-chip${active ? " is-active" : ""}`}
                  onClick={() => setSelectedMode(option.id)}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="partner-transcript" role="log" aria-live="polite" aria-label="Conversation history">
            {loading ? (
              <p className="partner-empty">Loading account-scoped context…</p>
            ) : turns.length === 0 ? (
              <div className="partner-welcome">
                <p>{disclosureText}</p>
                <p className="partner-welcome__hint">
                  Choose a mode above or pick a quick starter below. Pricing, contracts, and external messages are recorded for Derek with zero external send.
                </p>
                <div className="partner-starters">
                  {MODE_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className="partner-starter-btn"
                      disabled={sending}
                      onClick={() => {
                        setSelectedMode(option.id);
                        void handleSend(undefined, option.prompt, option.id);
                      }}
                    >
                      {option.prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              turns.map((turn) => (
                <article key={turn.turnId} className="partner-turn">
                  <div className="partner-msg partner-msg--user">
                    <span className="partner-msg__role">You</span>
                    <p>{turn.userMessageRedacted}</p>
                  </div>
                  <div className="partner-msg partner-msg--assistant">
                    <div className="partner-msg__meta">
                      <span className="partner-msg__role">{workingName}</span>
                      <span className="partner-pill">{modeLabel(turn.mode)}</span>
                      <span
                        className={`partner-pill${turn.evidenceClass === "DATA_UNAVAILABLE" ? " partner-pill--warn" : ""}`}
                      >
                        {turn.evidenceClass}
                      </span>
                      {turn.advisoryOnly && (
                        <span className="partner-pill partner-pill--advisory">advisory_only</span>
                      )}
                    </div>
                    <p className="partner-msg__body">{turn.reply}</p>

                    {turn.citations.length > 0 && (
                      <ul className="partner-citations" aria-label="Citations">
                        {turn.citations.map((cite) => (
                          <li key={cite.evidenceId}>
                            <a href={cite.url} target="_blank" rel="noopener noreferrer">
                              {cite.title}
                            </a>{" "}
                            <span className="partner-muted">({cite.observedAt})</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {turn.handoff && (
                      <div className="partner-handoff" role="status">
                        <strong>Human handoff recorded · No external send</strong>
                        <p>
                          ID: <code>{turn.handoff.handoffId}</code> · Category:{" "}
                          <code>{turn.handoff.category}</code>
                        </p>
                        <p>{turn.handoff.reason}</p>
                      </div>
                    )}
                  </div>
                </article>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>

          <form className="partner-composer" onSubmit={(e) => void handleSend(e)}>
            <label htmlFor={composerId} className="sr-only">
              Ask your Avirasphere Account Partner
            </label>
            <textarea
              id={composerId}
              ref={inputRef}
              rows={2}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (pendingMessageId) setPendingMessageId(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Ask about goals, activated tools, cited competitors, or expansion ideas…"
              maxLength={4000}
              disabled={loading || sending}
            />
            <button type="submit" className="partner-btn partner-btn--primary" disabled={loading || sending || !draft.trim()}>
              {sending ? "Sending…" : "Send"}
            </button>
          </form>
        </main>

        <aside
          id="partner-context-rail"
          className={`partner-rail${railOpen ? " is-open" : ""}`}
          aria-label="Account Context"
        >
          <section className="partner-panel">
            <h2>Goals</h2>
            {context && context.goals.length > 0 ? (
              <ul className="partner-list">
                {context.goals.map((goal) => (
                  <li key={goal.id}>
                    <strong>{goal.title}</strong>
                    {goal.detail && <p>{goal.detail}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="partner-muted">No goals added yet. Enter a goal below for this account.</p>
            )}

            <form className="partner-goal-form" onSubmit={(e) => void handleAddGoal(e)}>
              <label htmlFor={goalTitleId} className="sr-only">
                New goal title
              </label>
              <input
                id={goalTitleId}
                type="text"
                value={goalTitle}
                onChange={(e) => setGoalTitle(e.target.value)}
                placeholder="Add an account goal…"
                maxLength={160}
                disabled={savingGoal}
              />
              <label htmlFor={goalDetailId} className="sr-only">
                Goal details (optional)
              </label>
              <input
                id={goalDetailId}
                type="text"
                value={goalDetail}
                onChange={(e) => setGoalDetail(e.target.value)}
                placeholder="Target metric or note (optional)"
                maxLength={500}
                disabled={savingGoal}
              />
              <button type="submit" className="partner-btn partner-btn--secondary" disabled={savingGoal || !goalTitle.trim()}>
                {savingGoal ? "Saving…" : "Save goal"}
              </button>
            </form>
          </section>

          <section className="partner-panel">
            <h2>Verified Owned Tools</h2>
            <ul className="partner-list">
              {(context?.ownedTools ?? []).map((tool) => (
                <li key={tool.id}>
                  <div className="partner-list__row">
                    <strong>{tool.name}</strong>
                    <span className="partner-pill">{tool.status}</span>
                  </div>
                  <p>{tool.summary}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="partner-panel">
            <h2>Expansion Qualification</h2>
            <p className="partner-muted">Advisory only · Evidence-linked · No pricing or auto-activation</p>
            <ul className="partner-list">
              {(context?.expansionCandidates ?? []).map((cand) => (
                <li key={cand.id}>
                  <div className="partner-list__row">
                    <strong>{cand.title}</strong>
                    <span className="partner-pill partner-pill--advisory">advisory_only</span>
                  </div>
                  <p>{cand.rationale}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="partner-panel">
            <h2>Recorded Handoffs ({context?.recentHandoffs.length ?? 0})</h2>
            {context && context.recentHandoffs.length > 0 ? (
              <ul className="partner-list">
                {context.recentHandoffs.slice(-3).reverse().map((item) => (
                  <li key={item.handoffId}>
                    <strong>{item.category}</strong>
                    <p>{item.reason}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="partner-muted">No human handoffs recorded in this canary session.</p>
            )}
            {context && (
              <p className="partner-muted partner-audit-meta">
                Account hash: <code>{context.account.accountIdHash.slice(0, 12)}</code> · Audit receipts:{" "}
                {context.auditCount}
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
