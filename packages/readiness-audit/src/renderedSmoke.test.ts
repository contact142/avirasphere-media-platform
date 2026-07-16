import { describe, expect, it } from "vitest";
import { evaluateRenderedHtml, preflightRenderedSmoke, validateRenderedSmokeOptions } from "./renderedSmoke";

const options = {
  stagingUrl: "https://staging.avirasphere.example/",
  allowedHost: "staging.avirasphere.example",
  firecrawlApiUrl: "https://firecrawl.example/",
  firecrawlApiToken: "x".repeat(32),
};

describe("rendered staging smoke", () => {
  it("accepts the expected read-only rendered Studio boundary", () => {
    expect(evaluateRenderedHtml({
      success: true,
      data: {
        metadata: { statusCode: 200, title: "Avirasphere Dealer Studio" },
        html: "All inventory Workflow Synthetic shadow boundary no production write path is connected",
      },
    })).toMatchObject({ passed: true, risks: [] });
  });

  it("rejects an unallowlisted target before any request", () => {
    expect(() => validateRenderedSmokeOptions({ ...options, stagingUrl: "https://other.example/" }))
      .toThrow("staging_host_not_allowlisted");
  });

  it("preflights configuration without making a network request", () => {
    expect(preflightRenderedSmoke(options)).toMatchObject({
      passed: true,
      facts: expect.arrayContaining(["network_requests=0"]),
    });
  });

  it("flags an initial loading shell as a failed rendered check", () => {
    expect(evaluateRenderedHtml({
      success: true,
      data: {
        metadata: { statusCode: 200, title: "Avirasphere Dealer Studio" },
        html: "Loading the read-only inventory snapshot",
      },
    }).risks).toContain("rendered_error_or_loading_state_visible");
  });
});
