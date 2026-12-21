import { describe, expect, it } from "vitest";
import { MATCHABLE_VENDOR, canPromote, meetsPortfolioCheck, setupProgress, trustTier, type SetupFacts } from "../vendor-setup";

const basics: SetupFacts = {
  name: "Ada Braids",
  avatarUrl: "",
  slug: "ada",
  bio: "",
  workspaceType: "MOBILE",
  workspaceSector: "S10",
  workspaceAddress: "",
  serviceCount: 1,
  availabilityCount: 3,
  lookbookCount: 0,
  instagramHandle: "",
  tiktokHandle: "",
  documentCount: 0,
  payoutsEnabled: false,
  declarationAccepted: true,
  approvalStatus: "PENDING",
};

/** Every required item: Portfolio checked and a complete profile, no paperwork. */
const everything: SetupFacts = {
  ...basics,
  avatarUrl: "https://ik.example/ada.jpg",
  bio: "Knotless braids and twists in Sheffield.",
  lookbookCount: 4,
  instagramHandle: "adabraids",
  payoutsEnabled: true,
};

describe("setupProgress", () => {
  it("starts at zero and is not listable", () => {
    const progress = setupProgress({
      ...basics,
      name: "",
      slug: null,
      serviceCount: 0,
      availabilityCount: 0,
      workspaceSector: "",
      declarationAccepted: false,
    });
    expect(progress.percent).toBe(0);
    expect(progress.listable).toBe(false);
  });

  it("lists a vendor once the bookable basics are done, with no documents", () => {
    const progress = setupProgress(basics);
    expect(progress.listable).toBe(true);
    expect(progress.verified).toBe(false);
    expect(progress.tier).toBe("NEW");
    expect(progress.percent).toBe(54); // 6 of 11
  });

  it("isn't listed without the vendor declaration (policy §2)", () => {
    expect(setupProgress({ ...basics, declarationAccepted: false }).listable).toBe(false);
  });

  it("needs a street address unless the vendor is mobile", () => {
    expect(setupProgress({ ...basics, workspaceType: "HOME_SALON" }).listable).toBe(false);
    expect(setupProgress({ ...basics, workspaceType: "HOME_SALON", workspaceAddress: "1 High St" }).listable).toBe(true);
  });

  it("reaches 100% and Portfolio checked without any certificate or insurance", () => {
    const progress = setupProgress(everything);
    expect(progress.percent).toBe(100);
    expect(progress.complete).toBe(true);
    expect(progress.portfolioChecked).toBe(true);
    expect(progress.tier).toBe("PORTFOLIO_CHECKED");
    expect(progress.verified).toBe(false);
  });

  it("treats the Verified items as optional extras", () => {
    const optional = setupProgress(everything).items.filter((item) => item.optional).map((item) => item.key);
    expect(optional).toEqual(["document", "approval"]);
  });

  it("is ready for the optional Verified badge only with a document on file", () => {
    expect(setupProgress(everything).readyForApproval).toBe(false);
    expect(setupProgress({ ...everything, documentCount: 1 }).readyForApproval).toBe(true);
    expect(setupProgress({ ...everything, documentCount: 1, payoutsEnabled: false }).readyForApproval).toBe(false);
  });

  it("shows Verified once an admin approves", () => {
    const progress = setupProgress({ ...everything, documentCount: 1, approvalStatus: "APPROVED" });
    expect(progress.verified).toBe(true);
    expect(progress.tier).toBe("VERIFIED");
  });
});

describe("meetsPortfolioCheck", () => {
  const ok = { lookbookCount: 4, instagramHandle: "", tiktokHandle: "adabraids", payoutsEnabled: true };

  it("needs 4+ own-work photos, Instagram or TikTok, and a Stripe-checked bank", () => {
    expect(meetsPortfolioCheck(ok)).toBe(true);
    expect(meetsPortfolioCheck({ ...ok, lookbookCount: 3 })).toBe(false);
    expect(meetsPortfolioCheck({ ...ok, tiktokHandle: " " })).toBe(false);
    expect(meetsPortfolioCheck({ ...ok, payoutsEnabled: false })).toBe(false);
  });
});

describe("trustTier", () => {
  it("prefers Verified, then Portfolio checked, then New", () => {
    expect(trustTier({ isVerified: true, portfolioChecked: false })).toBe("VERIFIED");
    expect(trustTier({ isVerified: false, portfolioChecked: true })).toBe("PORTFOLIO_CHECKED");
    expect(trustTier({ isVerified: false, portfolioChecked: false })).toBe("NEW");
  });
});

describe("MATCHABLE_VENDOR", () => {
  it("offers urgent requests and main results to Verified and to listed Portfolio checked vendors only", () => {
    expect(MATCHABLE_VENDOR).toEqual({
      OR: [
        { approvalStatus: "APPROVED" },
        { approvalStatus: "PENDING", onboardedAt: { not: null }, portfolioCheckedAt: { not: null } },
      ],
    });
  });
});

describe("canPromote", () => {
  const listed = { approvalStatus: "PENDING", onboardedAt: new Date(), portfolioCheckedAt: null, slug: "ada" };

  it("lets Verified and Portfolio checked vendors buy placements, not New ones", () => {
    expect(canPromote({ ...listed, approvalStatus: "APPROVED" })).toBe(true);
    expect(canPromote({ ...listed, portfolioCheckedAt: new Date() })).toBe(true);
    expect(canPromote(listed)).toBe(false);
  });

  it("needs a storefront link, and never a suspended or rejected vendor", () => {
    expect(canPromote({ ...listed, portfolioCheckedAt: new Date(), slug: null })).toBe(false);
    expect(canPromote({ ...listed, portfolioCheckedAt: new Date(), approvalStatus: "SUSPENDED" })).toBe(false);
    expect(canPromote({ ...listed, portfolioCheckedAt: new Date(), approvalStatus: "REJECTED" })).toBe(false);
  });
});
