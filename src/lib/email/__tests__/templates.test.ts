import { describe, expect, it } from "vitest";
import {
  customerBookingConfirmedEmail,
  escapeHtml,
  providerApprovalEmail,
  supportReplyEmail,
  type BookingEmailFacts,
} from "@/lib/email/templates";

/** The colour the brand guide reserves for EMERGENCY, and nothing else. */
const EMERGENCY_RED = "#D0342C";

const normal: BookingEmailFacts = {
  isEmergency: false,
  serviceNames: ["Silk press", "Makeup"],
  appointmentLabel: "Fri 12 Sep, 14:00",
  amountLabel: "£125.50",
  sector: "SE1",
  url: "https://glamnetapp.com/vendor",
};

const emergency: BookingEmailFacts = { ...normal, isEmergency: true };

describe("customerBookingConfirmedEmail emergency tagging", () => {
  it("never calls a normal booking an emergency", () => {
    const email = customerBookingConfirmedEmail("Joy", "Amara", normal);
    expect(email.subject).not.toContain("EMERGENCY");
    expect(email.html).not.toContain("EMERGENCY");
    expect(email.text).not.toContain("EMERGENCY");
  });

  it("reserves red for the emergency tag", () => {
    expect(customerBookingConfirmedEmail("Joy", "Amara", normal).html).not.toContain(EMERGENCY_RED);
    expect(customerBookingConfirmedEmail("Joy", "Amara", emergency).html).toContain(EMERGENCY_RED);
  });

  it("always carries a plain-text alternative", () => {
    for (const facts of [normal, emergency]) {
      const email = customerBookingConfirmedEmail("Joy", "Amara", facts);
      expect(email.text.trim().length).toBeGreaterThan(0);
      expect(email.text).not.toContain("<");
    }
  });
});

describe("customerBookingConfirmedEmail", () => {
  it("names the vendor who accepted", () => {
    const email = customerBookingConfirmedEmail("Joy", "Amara", normal);
    expect(email.html).toContain("Amara");
    expect(email.subject).toContain("Your booking is confirmed");
  });

  it("explains that the payment is held and released by the customer's PIN", () => {
    const email = customerBookingConfirmedEmail("Joy", "Amara", normal);
    expect(email.text).toContain("held securely");
    expect(email.text).toContain("4-digit PIN");
    expect(email.text).not.toContain("picked up");
  });

  it("tags an emergency booking in the subject", () => {
    expect(
      customerBookingConfirmedEmail("Joy", "Amara", emergency).subject,
    ).toContain("EMERGENCY BOOKING confirmed");
  });
});

describe("providerApprovalEmail", () => {
  it("does not dress a rejection in the emergency colour", () => {
    const email = providerApprovalEmail("Amara", "REJECTED", "", "https://x.test");
    expect(email.html).not.toContain(EMERGENCY_RED);
  });

  it("includes the admin's note when there is one", () => {
    const withNote = providerApprovalEmail(
      "Amara",
      "REJECTED",
      "Missing insurance documents",
      "https://x.test",
    );
    expect(withNote.html).toContain("Missing insurance documents");
    expect(withNote.text).toContain("Missing insurance documents");

    const without = providerApprovalEmail("Amara", "APPROVED", "", "https://x.test");
    expect(without.html).not.toContain("Note from the team");
  });
});

describe("escapeHtml", () => {
  it("neutralises markup in names, which come from user input", () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;",
    );
  });

  it("is applied to every interpolated value in a rendered email", () => {
    const email = customerBookingConfirmedEmail("Joy", "<b>Amara</b>", {
      ...normal,
      serviceNames: ["<img src=x>"],
    });
    expect(email.html).not.toContain("<b>Amara</b>");
    expect(email.html).not.toContain("<img src=x>");
    expect(email.html).toContain("&lt;b&gt;Amara&lt;/b&gt;");
  });
});

describe("supportReplyEmail", () => {
  const email = supportReplyEmail({
    name: "Ayo",
    reference: "GN-D7FQXY",
    topic: "General question",
    reply: "Yes — emergency booking is on.\nTap Same-day on the home page.\n\nThanks, <GLAMNET team>",
    original: "Can you allow emergency booking",
  });

  it("threads under the enquiry's reference", () => {
    expect(email.subject).toBe("Re: GN-D7FQXY · General question");
  });

  it("keeps the admin's paragraphs and line breaks, escaped", () => {
    expect(email.html).toContain("Yes — emergency booking is on.<br>Tap Same-day on the home page.");
    expect(email.html).toContain("Thanks, &lt;GLAMNET team&gt;");
    expect(email.html).not.toContain("<GLAMNET team>");
  });

  it("quotes what they asked, in both versions", () => {
    expect(email.html).toContain("Can you allow emergency booking");
    expect(email.text).toContain("> Can you allow emergency booking");
  });
});
