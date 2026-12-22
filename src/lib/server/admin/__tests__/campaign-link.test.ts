import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DISCOVERY_TOKEN_PARAM, verifyDiscoveryToken } from "@/lib/server/booking-attribution";

const sendEmails = vi.fn();
const prismaMock = {
  campaign: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    updateMany: vi.fn(async () => ({ count: 1 })),
    update: vi.fn(async () => ({})),
  },
  appUser: {
    findMany: vi.fn(async () => [{ email: "c1@example.com", unsubscribeToken: "u1" }]),
  },
};
vi.mock("@/lib/server/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/server/email", () => ({ sendEmails: (...args: unknown[]) => sendEmails(...args) }));
vi.mock("@/lib/server/imagekit-admin", () => ({ deleteImageKitFiles: vi.fn() }));
vi.mock("@/lib/server/admin/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/admin/core")>()),
  audit: vi.fn(async () => {}),
}));

const { campaignBannerLink, campaignEmailLink, liveBanners, sendCampaignEmail } = await import(
  "@/lib/server/admin/marketing"
);

const secret = "s".repeat(40);

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.glamnetapp.com");
  vi.stubEnv("DISCOVERY_LINK_SECRET", secret);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

async function tokenIsFor(link: string, slug: string) {
  const token = new URL(link).searchParams.get(DISCOVERY_TOKEN_PARAM);
  return token !== null && verifyDiscoveryToken(token, slug, secret);
}

describe("campaign email links", () => {
  it("signs a button that sends people to a storefront", async () => {
    const link = await campaignEmailLink("/pro/ada-nails");
    const url = new URL(link);
    expect(url.origin).toBe("https://www.glamnetapp.com");
    expect(url.pathname).toBe("/pro/ada-nails");
    expect(url.searchParams.get("via")).toBe("directory");
    expect(await tokenIsFor(link, "ada-nails")).toBe(true);
  });

  it("signs a full storefront address on GLAMNET, with or without www", async () => {
    expect(await tokenIsFor(await campaignEmailLink("https://glamnetapp.com/pro/ada-nails"), "ada-nails")).toBe(true);
    expect(await tokenIsFor(await campaignEmailLink("https://www.glamnetapp.com/pro/Ada-Nails/"), "ada-nails")).toBe(true);
  });

  it("keeps the admin's own parameters but sets the marker and token itself", async () => {
    const link = await campaignEmailLink(
      "/pro/ada-nails?book=s1&utm_campaign=autumn&via=other&dt=forged#services",
    );
    const url = new URL(link);
    expect(url.searchParams.get("book")).toBe("s1");
    expect(url.searchParams.get("utm_campaign")).toBe("autumn");
    expect(url.searchParams.getAll("via")).toEqual(["directory"]);
    expect(url.searchParams.getAll(DISCOVERY_TOKEN_PARAM)).toHaveLength(1);
    expect(url.hash).toBe("#services");
    expect(await tokenIsFor(link, "ada-nails")).toBe(true);
  });

  it("links anything else as written, with a path made absolute", async () => {
    expect(await campaignEmailLink("")).toBe("");
    expect(await campaignEmailLink("/salons")).toBe("https://www.glamnetapp.com/salons");
    expect(await campaignEmailLink("/pro/ada-nails/reviews")).toBe("https://www.glamnetapp.com/pro/ada-nails/reviews");
    expect(await campaignEmailLink("https://example.com/pro/ada-nails")).toBe("https://example.com/pro/ada-nails");
  });

  it("falls back to the plain storefront address without a secret", async () => {
    vi.stubEnv("DISCOVERY_LINK_SECRET", "");
    expect(await campaignEmailLink("/pro/ada-nails?book=s1")).toBe(
      "https://www.glamnetapp.com/pro/ada-nails?book=s1",
    );
  });
});

describe("sending a campaign", () => {
  it("puts the signed storefront link in the email", async () => {
    prismaMock.campaign.findUnique.mockResolvedValue({
      id: "cmp1",
      name: "Autumn",
      audience: "CUSTOMERS",
      title: "Meet Ada",
      message: "Nails by Ada, now in Sheffield.",
      ctaLabel: "See Ada's work",
      ctaUrl: "/pro/ada-nails",
      emailSentAt: null,
    });
    sendEmails.mockResolvedValue({ ok: true, sent: 1 });

    await sendCampaignEmail("admin@example.com", "cmp1");

    const [messages] = sendEmails.mock.calls[0] as [Array<{ text: string; html: string }>];
    const link = /See Ada's work: (\S+)/.exec(messages[0].text)?.[1];
    expect(link).toBeDefined();
    expect(await tokenIsFor(link!, "ada-nails")).toBe(true);
    expect(messages[0].html).toContain(`/pro/ada-nails?via=directory&amp;${DISCOVERY_TOKEN_PARAM}=`);
  });
});

describe("campaign banner links", () => {
  it("marks a storefront link as a GLAMNET listing", () => {
    expect(campaignBannerLink("/pro/ada-nails")).toBe("/pro/ada-nails?via=directory");
    expect(campaignBannerLink("/pro/Ada-Nails/")).toBe("/pro/ada-nails?via=directory");
  });

  it("makes a full GLAMNET storefront address a path on this site, with or without www", () => {
    expect(campaignBannerLink("https://glamnetapp.com/pro/ada-nails")).toBe("/pro/ada-nails?via=directory");
    expect(campaignBannerLink("https://www.glamnetapp.com/pro/ada-nails")).toBe("/pro/ada-nails?via=directory");
  });

  it("keeps the admin's own parameters and drops any token", () => {
    expect(campaignBannerLink("/pro/ada-nails?book=s1&via=other&dt=abc&utm_source=banner#services")).toBe(
      "/pro/ada-nails?via=directory&book=s1&utm_source=banner#services",
    );
  });

  it("links anything else as written", () => {
    expect(campaignBannerLink("")).toBe("");
    expect(campaignBannerLink("/salons?hub=nails")).toBe("/salons?hub=nails");
    expect(campaignBannerLink("/pro/ada-nails/reviews")).toBe("/pro/ada-nails/reviews");
    expect(campaignBannerLink("https://example.com/pro/ada-nails")).toBe("https://example.com/pro/ada-nails");
  });

  it("is what liveBanners hands the page", async () => {
    prismaMock.campaign.findMany.mockResolvedValue([
      { id: "cmp1", title: "Meet Ada", message: "Nails by Ada.", ctaLabel: "See Ada's work", ctaUrl: "/pro/ada-nails" },
    ]);
    const [banner] = await liveBanners("CUSTOMER");
    expect(banner.ctaUrl).toBe("/pro/ada-nails?via=directory");
  });
});
