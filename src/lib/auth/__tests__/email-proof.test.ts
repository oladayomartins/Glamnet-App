import { describe, expect, it } from "vitest";
import { amrProvesEmail, googleVouchesFor } from "../email-proof";

describe("amrProvesEmail", () => {
  it("accepts sign-ins that went through the inbox, in either amr format", () => {
    expect(amrProvesEmail([{ method: "otp", timestamp: 1 }])).toBe(true);
    expect(amrProvesEmail([{ method: "magiclink", timestamp: 1 }])).toBe(true);
    expect(amrProvesEmail([{ method: "email/signup", timestamp: 1 }])).toBe(true);
    expect(amrProvesEmail(["recovery"])).toBe(true);
    expect(amrProvesEmail([{ method: "password", timestamp: 1 }, { method: "otp", timestamp: 2 }])).toBe(true);
  });

  it("refuses a password, anonymous or OAuth sign-in, and anything malformed", () => {
    expect(amrProvesEmail([{ method: "password", timestamp: 1 }])).toBe(false);
    expect(amrProvesEmail(["anonymous"])).toBe(false);
    expect(amrProvesEmail([{ method: "oauth", timestamp: 1 }])).toBe(false);
    expect(amrProvesEmail(undefined)).toBe(false);
    expect(amrProvesEmail("otp")).toBe(false);
    expect(amrProvesEmail([null, { method: 7 }])).toBe(false);
  });
});

describe("googleVouchesFor", () => {
  const google = (email: string, verified: unknown) => ({ provider: "google", identity_data: { email, email_verified: verified } });

  it("accepts a Google identity that verified this address", () => {
    expect(googleVouchesFor([google("Boss@Example.com", true)], "boss@example.com")).toBe(true);
  });

  it("refuses an unverified, different or non-Google identity", () => {
    expect(googleVouchesFor([google("boss@example.com", false)], "boss@example.com")).toBe(false);
    expect(googleVouchesFor([google("other@example.com", true)], "boss@example.com")).toBe(false);
    expect(googleVouchesFor([{ provider: "email", identity_data: { email: "boss@example.com", email_verified: true } }], "boss@example.com")).toBe(false);
    expect(googleVouchesFor(undefined, "boss@example.com")).toBe(false);
  });
});
