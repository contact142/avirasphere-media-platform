import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";

const tokenPattern = /^[a-f0-9]{64}$/;

export function loadLocalReadToken(filename: string): string {
  const token = readFileSync(filename, "utf8").trim();
  if (!tokenPattern.test(token)) {
    throw new Error("Local read token has an invalid format");
  }
  const mode = statSync(filename).mode & 0o777;
  if ((mode & 0o077) !== 0) chmodSync(filename, 0o600);
  return token;
}

export function ensureLocalReadToken(filename: string): string {
  mkdirSync(dirname(filename), { recursive: true });
  if (!existsSync(filename)) {
    const token = randomBytes(32).toString("hex");
    let descriptor: number | null = null;
    try {
      descriptor = openSync(filename, "wx", 0o600);
      writeFileSync(descriptor, token, { encoding: "utf8" });
      fsyncSync(descriptor);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    } finally {
      if (descriptor !== null) closeSync(descriptor);
    }
  }
  return loadLocalReadToken(filename);
}

export function localBearerHeader(token: string): string {
  if (!tokenPattern.test(token)) throw new Error("Cannot construct authorization from an invalid local token");
  return `Bearer ${token}`;
}

export function verifyLocalBearer(header: string | undefined, expectedToken: string): boolean {
  if (!tokenPattern.test(expectedToken) || !header?.startsWith("Bearer ")) return false;
  const supplied = header.slice("Bearer ".length);
  if (!tokenPattern.test(supplied)) return false;
  return timingSafeEqual(Buffer.from(supplied, "utf8"), Buffer.from(expectedToken, "utf8"));
}
