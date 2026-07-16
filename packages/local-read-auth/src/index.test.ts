// @vitest-environment node

import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ensureLocalReadToken,
  loadLocalReadToken,
  localBearerHeader,
  verifyLocalBearer,
} from "./index";

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function tokenPath(): string {
  const directory = mkdtempSync(join(tmpdir(), "avirasphere-auth-"));
  temporaryDirectories.push(directory);
  return join(directory, "read-token");
}

describe("local read gateway token", () => {
  it("creates one private token and reuses it without exposing its value", () => {
    const filename = tokenPath();
    const first = ensureLocalReadToken(filename);
    const second = ensureLocalReadToken(filename);

    expect(first).toHaveLength(64);
    expect(second).toBe(first);
    expect(readFileSync(filename, "utf8")).toBe(first);
    expect(statSync(filename).mode & 0o077).toBe(0);
  });

  it("verifies an exact bearer value and rejects malformed or different values", () => {
    const token = "a".repeat(64);

    expect(verifyLocalBearer(localBearerHeader(token), token)).toBe(true);
    expect(verifyLocalBearer(`Bearer ${"b".repeat(64)}`, token)).toBe(false);
    expect(verifyLocalBearer("Bearer short", token)).toBe(false);
    expect(verifyLocalBearer(undefined, token)).toBe(false);
  });

  it("fails closed when an existing token file is malformed", () => {
    const filename = tokenPath();
    writeFileSync(filename, "not-a-token", { mode: 0o600 });

    expect(() => loadLocalReadToken(filename)).toThrow(/invalid format/i);
  });
});
