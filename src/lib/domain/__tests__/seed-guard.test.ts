import { describe, expect, it } from "vitest";
import { SEED_OVERRIDE_VAR, seedTargetHost, seedVerdict } from "../seed-guard";

const LOCAL = "postgresql://glam@localhost:5433/glam";
const REMOTE = "postgresql://postgres:pw@db.abcdefg.supabase.co:5432/postgres";

describe("seedTargetHost", () => {
  it("reads the host out of a connection string", () => {
    expect(seedTargetHost(REMOTE)).toBe("db.abcdefg.supabase.co");
  });

  it("treats a socket connection with no host as local", () => {
    expect(seedTargetHost("postgresql:///glam")).toBe("localhost");
  });

  it("lower-cases the host so a capitalised one cannot slip past", () => {
    expect(seedTargetHost("postgresql://u@LOCALHOST:5432/db")).toBe("localhost");
  });

  it("returns null rather than guessing at an unparseable string", () => {
    expect(seedTargetHost("not a url")).toBeNull();
  });
});

describe("seedVerdict", () => {
  it("lets a local database seed without ceremony", () => {
    expect(seedVerdict({ databaseUrl: LOCAL })).toEqual({ allowed: true, warning: null });
  });

  it("refuses a remote database and names it", () => {
    const verdict = seedVerdict({ databaseUrl: REMOTE });
    expect(verdict.allowed).toBe(false);
    if (verdict.allowed) throw new Error("expected a refusal");
    expect(verdict.reason).toContain("db.abcdefg.supabase.co");
    expect(verdict.reason).toContain(SEED_OVERRIDE_VAR);
  });

  it("allows a remote database once asked for in writing, with a warning", () => {
    const verdict = seedVerdict({ databaseUrl: REMOTE, override: "yes" });
    expect(verdict.allowed).toBe(true);
    if (!verdict.allowed) throw new Error("expected approval");
    expect(verdict.warning).toContain("NON-LOCAL");
  });

  it("does not accept a half-hearted override", () => {
    for (const override of ["", "1", "true", "YES", "no", "0"]) {
      expect(seedVerdict({ databaseUrl: REMOTE, override }).allowed).toBe(false);
    }
  });

  it("never seeds the live site, even with the override set", () => {
    const verdict = seedVerdict({ databaseUrl: REMOTE, override: "yes", vercelEnv: "production" });
    expect(verdict.allowed).toBe(false);
    if (verdict.allowed) throw new Error("expected a refusal");
    expect(verdict.reason).toContain("production");
  });

  it("refuses a local URL too when it is the live site", () => {
    expect(seedVerdict({ databaseUrl: LOCAL, vercelEnv: "production" }).allowed).toBe(false);
  });

  it("refuses when there is no DATABASE_URL at all", () => {
    expect(seedVerdict({}).allowed).toBe(false);
    expect(seedVerdict({ databaseUrl: "   " }).allowed).toBe(false);
  });
});
