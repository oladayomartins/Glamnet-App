import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import {
  arrivedFromAnotherSite,
  DISCOVERY_COOKIE,
  DISCOVERY_TOKEN_PARAM,
  signDiscoveryToken,
  signedStorefrontUrl,
  verifyDiscoveryToken,
  discoveredSlugs,
  discoveryTarget,
  storefrontSource,
  withDiscovered,
} from "../booking-attribution";
import { storefrontCheckoutSchema } from "@/lib/api/schemas";

const quoteStorefront = vi.fn();
const createStorefrontBooking = vi.fn();
vi.mock("@/lib/server/storefront", () => ({
  quoteStorefront: (...args: unknown[]) => quoteStorefront(...args),
  createStorefrontBooking: (...args: unknown[]) => createStorefrontBooking(...args),
}));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiRole: vi.fn(async () => ({ user: { customerId: "c1", email: "c1@example.com" } })),
}));
vi.mock("@/lib/server/payment-flow", () => ({
  startPayment: vi.fn(async () => ({ kind: "secured" })),
}));
vi.mock("@/lib/server/payments", () => ({ paymentGateway: () => ({ mode: "simulated" }) }));
vi.mock("@/lib/server/prisma", () => ({
  prisma: { provider: { findUnique: vi.fn(async () => ({ id: "p1" })) } },
}));
vi.mock("@/lib/auth/session", () => ({ getSessionUser: vi.fn(async () => null) }));

describe("discovery cookie", () => {
  it("adds a vendor once, newest last", () => {
    expect(withDiscovered(undefined, "ada-nails")).toBe("ada-nails");
    expect(withDiscovered("ada-nails.bee-braids", "ada-nails")).toBe("bee-braids.ada-nails");
  });

  it("refuses anything that cannot be a slug", () => {
    expect(withDiscovered("ada-nails", "../x")).toBeNull();
    expect(discoveredSlugs("ada-nails.<script>.bee")).toEqual(["ada-nails", "bee"]);
  });

  it("keeps the most recent vendors only", () => {
    let value: string | null = null;
    for (let i = 0; i < 60; i++) value = withDiscovered(value, `v${i}`);
    const slugs = discoveredSlugs(value);
    expect(slugs).toHaveLength(40);
    expect(slugs.at(-1)).toBe("v59");
    expect(slugs).not.toContain("v0");
  });

  it("reads the source from the cookie alone", () => {
    expect(storefrontSource("ada-nails", "ada-nails")).toBe("MARKETPLACE");
    expect(storefrontSource("ada-nails", "bee-braids")).toBe("DIRECT_LINK");
    expect(storefrontSource(undefined, "ada-nails")).toBe("DIRECT_LINK");
  });

  it("only counts a storefront opened with the directory marker", () => {
    const params = (query: string) => new URLSearchParams(query);
    expect(discoveryTarget("/pro/ada-nails", params("via=directory"))).toBe("ada-nails");
    expect(discoveryTarget("/pro/ada-nails/", params("via=directory&book=s1"))).toBe("ada-nails");
    expect(discoveryTarget("/pro/ada-nails", params(""))).toBeNull();
    expect(discoveryTarget("/pro/ada-nails/reviews", params("via=directory"))).toBeNull();
    expect(discoveryTarget("/search", params("via=directory"))).toBeNull();
  });
});

describe("where a click came from", () => {
  const from = (headers: Record<string, string>) => arrivedFromAnotherSite(new Headers(headers), "glamnetapp.com");

  it("trusts the browser's Sec-Fetch-Site when it sends one", () => {
    expect(from({ "sec-fetch-site": "cross-site" })).toBe(true);
    expect(from({ "sec-fetch-site": "same-origin" })).toBe(false);
    expect(from({ "sec-fetch-site": "same-site" })).toBe(false);
    expect(from({ "sec-fetch-site": "none" })).toBe(false);
    // The header wins over a Referer that says otherwise.
    expect(from({ "sec-fetch-site": "same-origin", referer: "https://instagram.com/" })).toBe(false);
  });

  it("falls back to the Referer on browsers without it", () => {
    expect(from({ referer: "https://www.instagram.com/ada" })).toBe(true);
    expect(from({ referer: "https://glamnetapp.com/salons" })).toBe(false);
    expect(from({ referer: "https://www.glamnetapp.com/salons" })).toBe(false);
  });

  it("counts a click it knows nothing about", () => {
    expect(from({})).toBe(false);
    expect(from({ referer: "not a url" })).toBe(false);
  });
});

describe("checkout request", () => {
  it("drops a source the browser sends", () => {
    const parsed = storefrontCheckoutSchema.parse({
      serviceIds: ["s1"],
      appointmentStartAt: "2030-01-01T10:00:00.000Z",
      source: "DIRECT_LINK",
      serviceLocation: "VENDOR_PREMISES",
    });
    expect("source" in parsed).toBe(false);
  });
});

describe("proxy", () => {
  it("records a vendor opened from a GLAMNET listing", async () => {
    const { proxy } = await import("@/proxy");
    const response = await proxy(new NextRequest("https://glamnetapp.com/pro/ada-nails?via=directory"));
    const cookie = response.cookies.get(DISCOVERY_COOKIE);
    expect(cookie?.value).toBe("ada-nails");
    expect(cookie?.httpOnly).toBe(true);
  });

  it("records a click from another GLAMNET page", async () => {
    const { proxy } = await import("@/proxy");
    const response = await proxy(
      new NextRequest("https://glamnetapp.com/pro/ada-nails?via=directory", {
        headers: { "sec-fetch-site": "same-origin", referer: "https://glamnetapp.com/search" },
      }),
    );
    expect(response.cookies.get(DISCOVERY_COOKIE)?.value).toBe("ada-nails");
  });

  it("records nothing for a directory link followed from another website, and drops the marker", async () => {
    const { proxy } = await import("@/proxy");
    const response = await proxy(
      new NextRequest("https://glamnetapp.com/pro/ada-nails?via=directory&book=s1", {
        headers: { "sec-fetch-site": "cross-site", referer: "https://l.instagram.com/" },
      }),
    );
    expect(response.cookies.get(DISCOVERY_COOKIE)).toBeUndefined();
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/pro/ada-nails");
    expect(location.searchParams.get("via")).toBeNull();
    expect(location.searchParams.get("book")).toBe("s1");
  });

  it("keeps an earlier discovery when the vendor's own link is followed later", async () => {
    const { proxy } = await import("@/proxy");
    const response = await proxy(
      new NextRequest("https://glamnetapp.com/pro/ada-nails?via=directory", {
        headers: { "sec-fetch-site": "cross-site", cookie: `${DISCOVERY_COOKIE}=ada-nails` },
      }),
    );
    // No new cookie is written, and the one already there is left as it is.
    expect(response.cookies.get(DISCOVERY_COOKIE)).toBeUndefined();
    expect(response.headers.get("set-cookie") ?? "").not.toContain(DISCOVERY_COOKIE);
  });

  it("leaves the cookie alone on a direct link", async () => {
    const { proxy } = await import("@/proxy");
    const response = await proxy(new NextRequest("https://glamnetapp.com/pro/ada-nails"));
    expect(response.cookies.get(DISCOVERY_COOKIE)).toBeUndefined();
  });
});

describe("quote route", () => {
  beforeEach(() => {
    quoteStorefront.mockReset();
    quoteStorefront.mockResolvedValue({
      bookingType: "STANDARD",
      duration: 60,
      price: { lines: [], totalMinor: 5_000 },
      settlement: { tipMinor: 0, discountMinor: 0 },
      promo: null,
    });
  });

  const body = (source: string) =>
    JSON.stringify({
      serviceIds: ["s1"],
      appointmentStartAt: "2030-01-01T10:00:00.000Z",
      source,
      serviceLocation: "VENDOR_PREMISES",
    });

  async function quote(cookie: string | null, source: string) {
    const { POST } = await import("@/app/api/pro/[slug]/quote/route");
    const headers = new Headers({ "content-type": "application/json" });
    if (cookie) headers.set("cookie", `${DISCOVERY_COOKIE}=${cookie}`);
    const request = new NextRequest("https://glamnetapp.com/api/pro/ada-nails/quote", {
      method: "POST",
      headers,
      body: body(source),
    });
    await POST(request, { params: Promise.resolve({ slug: "ada-nails" }) });
    return quoteStorefront.mock.calls[0][0].source;
  }

  it("prices a vendor found through GLAMNET as a marketplace booking, whatever the body says", async () => {
    expect(await quote("ada-nails", "DIRECT_LINK")).toBe("MARKETPLACE");
  });

  it("prices a booking with no discovery record as a direct link, whatever the body says", async () => {
    expect(await quote(null, "MARKETPLACE")).toBe("DIRECT_LINK");
  });
});

describe("checkout route", () => {
  beforeEach(() => {
    createStorefrontBooking.mockReset();
    createStorefrontBooking.mockResolvedValue({ bookingId: "b1" });
  });

  async function checkout(cookie: string | null, source: string | undefined) {
    const { POST } = await import("@/app/api/pro/[slug]/checkout/route");
    const headers = new Headers({ "content-type": "application/json" });
    if (cookie) headers.set("cookie", `${DISCOVERY_COOKIE}=${cookie}`);
    const request = new NextRequest("https://glamnetapp.com/api/pro/ada-nails/checkout", {
      method: "POST",
      headers,
      body: JSON.stringify({
        serviceIds: ["s1"],
        appointmentStartAt: "2030-01-01T10:00:00.000Z",
        ...(source ? { source } : {}),
        serviceLocation: "VENDOR_PREMISES",
      }),
    });
    const response = await POST(request, { params: Promise.resolve({ slug: "ada-nails" }) });
    expect(response.status).toBe(201);
    return createStorefrontBooking.mock.calls[0][0].source;
  }

  it("records a vendor found through GLAMNET as a marketplace booking when the body claims a direct link", async () => {
    expect(await checkout("ada-nails", "DIRECT_LINK")).toBe("MARKETPLACE");
  });

  it("records a marketplace booking when the body leaves the source out", async () => {
    expect(await checkout("bee-braids.ada-nails", undefined)).toBe("MARKETPLACE");
  });

  it("records a direct link when the cookie names other vendors only, whatever the body says", async () => {
    expect(await checkout("bee-braids", "MARKETPLACE")).toBe("DIRECT_LINK");
  });

  it("records a direct link with no discovery cookie, whatever the body says", async () => {
    expect(await checkout(null, "MARKETPLACE")).toBe("DIRECT_LINK");
  });

  it("ignores a forged discovery cookie for a slug that cannot exist", async () => {
    expect(await checkout("ada-nails/../x", "MARKETPLACE")).toBe("DIRECT_LINK");
  });
});

describe("proxy matcher", () => {
  async function runs(url: string, headers: Record<string, string> = {}) {
    const { config } = await import("@/proxy");
    return unstable_doesMiddlewareMatch({ config, url, headers });
  }

  it("runs for a storefront opened from a directory card", async () => {
    expect(await runs("/pro/ada-nails?via=directory")).toBe(true);
    // The click itself, made by the router, without a prefetch header.
    expect(await runs("/pro/ada-nails?via=directory", { rsc: "1" })).toBe(true);
  });

  it("skips the router prefetching a directory card, so it records nothing", async () => {
    expect(await runs("/pro/ada-nails?via=directory", { rsc: "1", "next-router-prefetch": "1" })).toBe(false);
    expect(await runs("/pro/ada-nails?via=directory", { rsc: "1", "next-router-prefetch": "2" })).toBe(false);
  });

  it("still skips static files and webhooks", async () => {
    expect(await runs("/_next/static/chunk.js")).toBe(false);
    expect(await runs("/logo.png")).toBe(false);
    expect(await runs("/api/webhooks/stripe")).toBe(false);
    expect(await runs("/account")).toBe(true);
  });
});

describe("signed email links", () => {
  const secret = "s".repeat(40);
  const now = new Date("2026-12-21T12:00:00Z");
  const later = new Date("2027-01-21T12:00:00Z");

  it("accepts a token for its own storefront until it expires", async () => {
    const token = await signDiscoveryToken("ada-nails", later, secret);
    expect(await verifyDiscoveryToken(token, "ada-nails", secret, now)).toBe(true);
    expect(await verifyDiscoveryToken(token, "ADA-NAILS", secret, now)).toBe(true);
    expect(await verifyDiscoveryToken(token, "ada-nails", secret, new Date("2027-01-21T12:00:01Z"))).toBe(false);
  });

  it("refuses a token for another storefront, another secret, or one edited by hand", async () => {
    const token = await signDiscoveryToken("ada-nails", later, secret);
    expect(await verifyDiscoveryToken(token, "bee-braids", secret, now)).toBe(false);
    expect(await verifyDiscoveryToken(token, "ada-nails", "t".repeat(40), now)).toBe(false);
    expect(await verifyDiscoveryToken(token, "ada-nails", null, now)).toBe(false);
    const [expires, sig] = token.split(".");
    // Pushing the expiry out breaks the signature.
    expect(await verifyDiscoveryToken(`${(parseInt(expires, 36) + 1).toString(36)}.${sig}`, "ada-nails", secret, now)).toBe(false);
    const flipped = sig.slice(0, -1) + (sig.endsWith("A") ? "B" : "A");
    expect(await verifyDiscoveryToken(`${expires}.${flipped}`, "ada-nails", secret, now)).toBe(false);
    expect(await verifyDiscoveryToken("", "ada-nails", secret, now)).toBe(false);
    expect(await verifyDiscoveryToken("nonsense", "ada-nails", secret, now)).toBe(false);
  });

  it("builds a storefront address with the marker and a 60-day token", async () => {
    const url = new URL(await signedStorefrontUrl("https://glamnetapp.com", "Ada-Nails", now, secret));
    expect(url.pathname).toBe("/pro/ada-nails");
    expect(url.searchParams.get("via")).toBe("directory");
    const token = url.searchParams.get(DISCOVERY_TOKEN_PARAM)!;
    expect(await verifyDiscoveryToken(token, "ada-nails", secret, new Date("2027-02-18T12:00:00Z"))).toBe(true);
    expect(await verifyDiscoveryToken(token, "ada-nails", secret, new Date("2027-02-19T12:00:01Z"))).toBe(false);
  });

  it("falls back to the plain storefront address without a secret", async () => {
    expect(await signedStorefrontUrl("https://glamnetapp.com", "ada-nails", now, null)).toBe(
      "https://glamnetapp.com/pro/ada-nails",
    );
  });

  describe("in the proxy", () => {
    beforeEach(() => {
      vi.stubEnv("DISCOVERY_LINK_SECRET", secret);
    });
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    async function open(url: string) {
      const { proxy } = await import("@/proxy");
      return proxy(new NextRequest(url, { headers: { "sec-fetch-site": "cross-site" } }));
    }

    it("records a vendor opened from a GLAMNET email, and drops the marker and token", async () => {
      const link = new URL(await signedStorefrontUrl("https://glamnetapp.com", "ada-nails"));
      link.searchParams.set("book", "s1");
      const response = await open(link.toString());
      expect(response.status).toBe(307);
      expect(response.cookies.get(DISCOVERY_COOKIE)?.value).toBe("ada-nails");
      const location = new URL(response.headers.get("location")!);
      expect(location.pathname).toBe("/pro/ada-nails");
      expect(location.searchParams.get("via")).toBeNull();
      expect(location.searchParams.get(DISCOVERY_TOKEN_PARAM)).toBeNull();
      expect(location.searchParams.get("book")).toBe("s1");
    });

    it("records nothing for an email token pasted onto another vendor's link", async () => {
      const link = new URL(await signedStorefrontUrl("https://glamnetapp.com", "ada-nails"));
      const token = link.searchParams.get(DISCOVERY_TOKEN_PARAM)!;
      const response = await open(`https://glamnetapp.com/pro/bee-braids?via=directory&${DISCOVERY_TOKEN_PARAM}=${token}`);
      expect(response.status).toBe(307);
      expect(response.cookies.get(DISCOVERY_COOKIE)).toBeUndefined();
      expect(new URL(response.headers.get("location")!).search).toBe("");
    });

    it("records nothing when the deployment has no secret", async () => {
      const link = await signedStorefrontUrl("https://glamnetapp.com", "ada-nails");
      vi.stubEnv("DISCOVERY_LINK_SECRET", "");
      const response = await open(link);
      expect(response.cookies.get(DISCOVERY_COOKIE)).toBeUndefined();
    });

    it("still records a click inside GLAMNET that carries a bad token", async () => {
      const { proxy } = await import("@/proxy");
      const response = await proxy(
        new NextRequest(`https://glamnetapp.com/pro/ada-nails?via=directory&${DISCOVERY_TOKEN_PARAM}=bad`, {
          headers: { "sec-fetch-site": "same-origin" },
        }),
      );
      expect(response.cookies.get(DISCOVERY_COOKIE)?.value).toBe("ada-nails");
    });
  });
});
