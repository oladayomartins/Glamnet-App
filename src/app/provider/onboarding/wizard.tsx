"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { VENDOR_DECLARATION_TEXT } from "@/lib/legal";
import { useRouter } from "next/navigation";
import { track } from "@/lib/analytics";
import {
  Armchair,
  ArrowLeft,
  ArrowRight,
  Bank,
  Car,
  Check,
  CheckCircle,
  Circle,
  Door,
  House,
  IdentificationCard,
  Images,
  InstagramLogo,
  MapPin,
  Minus,
  Plus,
  Sparkle,
  Storefront,
  TiktokLogo,
  Trash,
} from "@phosphor-icons/react";
import { Pill } from "@/components/ui";
import { PostcodeField, type ResolvedPlace } from "@/components/postcode-field";
import { StreetField } from "@/components/street-field";
import { MapView } from "@/components/map-view";
import { formatPostcode } from "@/lib/domain/postcode";
import { VENDOR_AMENITIES } from "@/lib/domain/vendor-tags";
import {
  weekFromWindows,
  weekProblem,
  weekToWindows,
  type WorkingDay,
} from "@/lib/domain/working-week";
import { aboutPrompts } from "@/lib/domain/about-sections";
import { WelcomeIntro } from "./welcome";
import { BioLink } from "@/components/bio-link";
import { SetupMeter } from "@/components/setup-meter";
import { VerifiedBadge } from "@/components/verified-badge";
import { PORTFOLIO_MIN_PHOTOS, type SetupProgress } from "@/lib/domain/vendor-setup";
import { BrandImage } from "@/components/brand-image";
import { DocumentUpload } from "@/components/document-upload";
import { ImageUpload, type UploadedImage } from "@/components/image-upload";
import { slugDraft, slugify } from "@/lib/domain/storefront";
import { categoryImagePath } from "@/lib/imagekit";
import { formatDuration, formatMoney } from "@/lib/format";

interface Profile {
  name: string;
  phone: string;
  bio: string;
  specialisesIn: string;
  whatToExpect: string;
  howToFindMe: string;
  slug: string;
  instagramHandle: string;
  tiktokHandle: string;
  workspaceType: string;
  workspacePostcode: string;
  workspaceAddress: string;
  travelsToClients: boolean;
  amenities: string[];
  payoutsEnabled: boolean;
  avatar: UploadedImage | null;
}

interface CatalogueItem {
  id: string;
  name: string;
  category: string;
  kind: string;
  priceMinor: number;
  durationMinutes: number;
  /** Licensed treatment: prompts for insurance, never blocks. */
  requiresInsurance: boolean;
}

interface MenuEntry {
  serviceId: string;
  /** Pinned to the front of the storefront menu. */
  isFeatured?: boolean;
  priceMinor: number | null;
  durationMinutes: number | null;
}

type Look = (UploadedImage & { caption: string }) | null;

const STEPS = [
  { key: "profile", label: "You", title: "Let's build your storefront", lede: "Two minutes, nine short steps. Everything can be changed later." },
  { key: "specialties", label: "Specialties", title: "What do you specialise in?", lede: "Pick every hub you work in. Clients browse the directory by these." },
  { key: "menu", label: "Menu", title: "Build your menu", lede: "Tap the services you offer, then set your own price and time." },
  { key: "storefront", label: "Link & bio", title: "Claim your link", lede: "This is the page you share in your bio — clients from it cost you {commission} commission." },
  { key: "workspace", label: "Workspace", title: "Where do clients find you?", lede: "Only your postcode sector is ever shown publicly." },
  { key: "hours", label: "Hours", title: "When do you work?", lede: "Clients can only book inside these hours. Change them any time." },
  { key: "lookbook", label: "Lookbook", title: "Show your best work", lede: "Three transformations sell better than any description. Add at least 4 real photos of your own work — that, your Instagram or TikTok and your linked bank make you Portfolio checked." },
  { key: "compliance", label: "Documents", title: "Documents (optional)", lede: "No certificates needed to join. Have insurance, a licence or a certificate? Add it for the optional Verified badge. Offering massage, chemical relaxers or bleaching, lash extensions or cluster lashes, or acrylic or BIAB nails? We recommend UK public liability and treatment insurance — upload it to earn the badge." },
  { key: "payouts", label: "Payouts", title: "Link your bank", lede: "Payments reach you through Stripe, which checks your ID and bank. You can skip this and still go live — your earnings are kept safe until your bank is linked." },
  { key: "review", label: "Go live", title: "Ready when you are", lede: "You go live as soon as the basics are in. Finish the rest to get Portfolio checked." },
] as const;

const WORKSPACES = [
  { value: "HOME_SALON", label: "Home salon", hint: "Clients come to your home studio", icon: House },
  { value: "PRIVATE_ROOM", label: "Private room", hint: "A treatment room you rent", icon: Door },
  { value: "CHAIR", label: "Independent chair", hint: "A chair in someone's salon", icon: Armchair },
  { value: "MOBILE", label: "Mobile only", hint: "You always travel to clients", icon: Car },
] as const;

const DOCUMENT_KINDS = [
  ["INSURANCE", "Public liability insurance"],
  ["LICENCE", "Practitioner / massage licence"],
  ["CERTIFICATE", "Beauty qualification certificate"],
] as const;

const inputClass =
  "mt-1.5 min-h-12 w-full rounded-glam-input border border-line bg-surface px-3.5 text-[15px] text-ink outline-none transition duration-[180ms] ease-glam placeholder:text-ink-muted/70 focus:border-accent-500 focus:ring-4 focus:ring-accent-500/15";

async function send(url: string, method: string, body?: unknown) {
  const response = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error?.message ?? "Could not save.");
  return payload;
}

/**
 * The Vendor onboarding wizard (Directory §C, Flow 3).
 *
 * One question per screen, a progress bar, and a live preview of the
 * storefront beside the form on wide screens, so a vendor watches their page
 * assemble as they answer. Steps slide in from the direction of travel;
 * every animation is switched off under prefers-reduced-motion.
 *
 * Specialties come first because they shape the menu: choosing hubs filters
 * the catalogue to those crafts, and dropping a hub drops its services.
 */
export function OnboardingWizard(props: {
  initialStep: string | null;
  /** A brand-new vendor: open with the welcome instead of step one. */
  welcome?: boolean;
  payoutsNotice: string | null;
  siteOrigin: string;
  /** Own-link commission and card fee in force (admin settings), for the copy. */
  commissionPct: string;
  cardFeePct: string;
  testPayments: boolean;
  uploadsEnabled: boolean;
  /** The optional Verified badge: documents checked and approved by GLAMNET. */
  approved: boolean;
  /** Gone live (listed), verified or not. */
  submitted: boolean;
  gaps: string[];
  /** When the current vendor declaration was accepted (policy §2), or null. */
  declarationAcceptedAt: string | null;
  /** The setup checklist and percentage, as last saved. */
  setup: SetupProgress;
  /** Earnings kept back until the vendor's bank is linked. */
  heldMinor: number;
  profile: Profile;
  catalogue: CatalogueItem[];
  /** The categories an admin has left visible, in their order. */
  categories: { slug: string; name: string; emoji: string; blurb: string; imageUrl: string }[];
  providerId: string;
  menu: MenuEntry[];
  workingHours: { dayOfWeek: number; startMinute: number; endMinute: number }[];
  documents: { id: string; kind: string; fileName: string; status: string }[];
  lookbook: { url: string; fileId: string; caption: string }[];
}) {
  const router = useRouter();
  const start = Math.max(0, STEPS.findIndex((step) => step.key === props.initialStep));
  const [index, setIndex] = useState(start);
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [profile, setProfile] = useState(props.profile);
  const [menu, setMenu] = useState<MenuEntry[]>(props.menu);
  const [week, setWeek] = useState<WorkingDay[]>(() => weekFromWindows(props.workingHours));
  const [hubs, setHubs] = useState<string[]>(() => {
    const fromMenu = new Set(
      props.menu
        .map((entry) => props.catalogue.find((item) => item.id === entry.serviceId)?.category)
        .filter((category): category is string => Boolean(category)),
    );
    return props.categories.map((hub) => hub.name).filter((name) => fromMenu.has(name));
  });
  const [looks, setLooks] = useState<Look[]>(() => [0, 1, 2, 3, 4, 5].map((at) => props.lookbook[at] ?? null));
  const [docKind, setDocKind] = useState<string>("INSURANCE");
  const [area, setArea] = useState<ResolvedPlace | null>(null);
  const [showWelcome, setShowWelcome] = useState(Boolean(props.welcome));
  const [slugState, setSlugState] = useState<"idle" | "checking" | "free" | "taken">(
    props.profile.slug ? "free" : "idle",
  );
  const slugTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when Continue is pressed on an unfinished step; the reason shown then
  // tracks the fields live and disappears once the step is complete.
  const [nudged, setNudged] = useState(false);

  const step = STEPS[index];
  const set = <K extends keyof Profile>(key: K, value: Profile[K]) =>
    setProfile((current) => ({ ...current, [key]: value }));

  const go = (to: number) => {
    setDirection(to >= index ? "forward" : "back");
    setError(null);
    setNudged(false);
    setIndex(Math.max(0, Math.min(to, STEPS.length - 1)));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const run = async (work: () => Promise<unknown>, advance = true) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      // Supply-side funnel: where vendors drop out of onboarding.
      track("vendor_onboarding_step", { step_name: step.key, step_number: index + 1 });
      if (step.key === "review") track("vendor_application_submitted", {});
      router.refresh();
      if (advance) go(index + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  // --- Link availability, checked as they type ------------------------------
  const onSlugChange = (raw: string) => {
    // Shown as typed (a trailing hyphen survives); checked and saved trimmed.
    set("slug", slugDraft(raw));
    const slug = slugify(raw);
    if (slugTimer.current) clearTimeout(slugTimer.current);
    if (!slug) return setSlugState("idle");
    setSlugState("checking");
    slugTimer.current = setTimeout(async () => {
      const payload = await fetch(`/api/provider/slug?slug=${encodeURIComponent(slug)}`)
        .then((response) => response.json())
        .catch(() => null);
      setSlugState(payload?.available ? "free" : "taken");
    }, 350);
  };

  // --- Menu helpers ------------------------------------------------------------
  // Insurance uploaded and not turned down: no need to nudge for it.
  const hasInsuranceOnFile = props.documents.some(
    (document) => document.kind === "INSURANCE" && document.status !== "REJECTED",
  );
  const catalogueFor = (hub: string) => props.catalogue.filter((item) => item.category === hub);
  const entryFor = (id: string) => menu.find((entry) => entry.serviceId === id);
  const toggleService = (id: string) =>
    setMenu((current) =>
      current.some((entry) => entry.serviceId === id)
        ? current.filter((entry) => entry.serviceId !== id)
        : [...current, { serviceId: id, priceMinor: null, durationMinutes: null }],
    );
  const editEntry = (id: string, patch: Partial<MenuEntry>) =>
    setMenu((current) => current.map((entry) => (entry.serviceId === id ? { ...entry, ...patch } : entry)));

  const toggleHub = (name: string) =>
    setHubs((current) => (current.includes(name) ? current.filter((hub) => hub !== name) : [...current, name]));

  const chosenItems = menu
    .map((entry) => {
      const item = props.catalogue.find((candidate) => candidate.id === entry.serviceId);
      return item
        ? {
            ...item,
            priceMinor: entry.priceMinor ?? item.priceMinor,
            durationMinutes: entry.durationMinutes ?? item.durationMinutes,
          }
        : null;
    })
    .filter((item): item is CatalogueItem => item !== null);
  const fromMinor = chosenItems.filter((item) => item.kind !== "ADDON").reduce<number | null>(
    (min, item) => (min === null || item.priceMinor < min ? item.priceMinor : min),
    null,
  );

  // --- Continue -----------------------------------------------------------------
  // What still stops this step, in words. Continue stays clickable and says
  // this out loud: a silently greyed-out button reads as broken.
  const bioShort = Math.max(0, 20 - profile.bio.trim().length);
  const blocker = (() => {
    switch (step.key) {
      case "profile":
        return profile.name.trim().length >= 2 ? null : "Add your name or business name.";
      case "specialties":
        return hubs.length > 0 ? null : "Pick at least one specialty.";
      case "menu":
        return chosenItems.some((item) => item.kind !== "ADDON") ? null : "Add at least one service to your menu.";
      case "workspace":
        if (!formatPostcode(profile.workspacePostcode)) return "Enter the full postcode you work from, like S10 2HN.";
        return profile.workspaceType === "MOBILE" || profile.workspaceAddress.trim().length >= 3
          ? null
          : "Add your workspace's street address, so booked clients can find you.";
      case "hours":
        return weekProblem(week);
      case "storefront":
        if (slugState === "checking") return "Checking your link — one moment.";
        if (slugState !== "free") return "Choose an available storefront link.";
        // A bio counts towards being verified, but doesn't stop going live.
        return null;
      default:
        return null;
    }
  })();
  const canContinue = blocker === null;

  const save = () => {
    switch (step.key) {
      case "profile":
        return run(() =>
          send("/api/provider/profile", "PATCH", {
            name: profile.name,
            phone: profile.phone,
            avatar: profile.avatar,
          }),
        );
      case "specialties": {
        // Dropping a hub drops its services, so the menu never lists a craft
        // the vendor has just said they do not do.
        const allowed = new Set(props.catalogue.filter((item) => hubs.includes(item.category)).map((item) => item.id));
        setMenu((current) => current.filter((entry) => allowed.has(entry.serviceId)));
        return go(index + 1);
      }
      case "menu":
        return run(() => send("/api/provider/menu", "PUT", { items: menu }));
      case "storefront":
        return run(() =>
          send("/api/provider/profile", "PATCH", {
            slug: slugify(profile.slug),
            bio: profile.bio,
            specialisesIn: profile.specialisesIn,
            whatToExpect: profile.whatToExpect,
            howToFindMe: profile.howToFindMe,
            instagramHandle: profile.instagramHandle,
            tiktokHandle: profile.tiktokHandle,
          }),
        );
      case "workspace":
        return run(() =>
          send("/api/provider/profile", "PATCH", {
            workspaceType: profile.workspaceType,
            workspacePostcode: profile.workspacePostcode,
            workspaceAddress: profile.workspaceType === "MOBILE" ? "" : profile.workspaceAddress,
            travelsToClients: profile.workspaceType === "MOBILE" ? true : profile.travelsToClients,
            amenities: profile.amenities,
          }),
        );
      case "hours":
        return run(() =>
          send(`/api/providers/${props.providerId}/working-hours`, "PUT", {
            windows: weekToWindows(week),
          }),
        );
      case "lookbook":
        return run(() =>
          send("/api/provider/lookbook", "PUT", {
            images: looks.filter((look): look is NonNullable<Look> => look !== null),
          }),
        );
      case "review":
        return run(() => send("/api/provider/onboarding", "POST"), false);
      default:
        return go(index + 1);
    }
  };

  const progress = ((index + 1) / STEPS.length) * 100;

  // A tick means the step is actually done, not merely passed — skipping
  // ahead to Documents must not show Documents as finished.
  const done: Record<(typeof STEPS)[number]["key"], boolean> = {
    profile: profile.name.trim().length >= 2,
    specialties: hubs.length > 0,
    menu: chosenItems.some((item) => item.kind !== "ADDON"),
    storefront: Boolean(profile.slug) && profile.bio.trim().length >= 20,
    workspace:
      Boolean(formatPostcode(profile.workspacePostcode)) &&
      (profile.workspaceType === "MOBILE" || profile.workspaceAddress.trim().length >= 3),
    hours: week.some((day) => day.working) && weekProblem(week) === null,
    lookbook: looks.filter((look) => look !== null).length >= PORTFOLIO_MIN_PHOTOS,
    compliance: props.documents.length > 0,
    payouts: profile.payoutsEnabled,
    review: props.submitted || props.approved,
  };

  if (showWelcome) {
    return <WelcomeIntro
        name={profile.name}
        commissionPct={props.commissionPct}
        cardFeePct={props.cardFeePct}
        onStart={() => setShowWelcome(false)}
      />;
  }

  return (
    <div data-page-width="wide" className="mx-auto grid grid-cols-1 gap-10 pb-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <div>
        {/* --- Progress --------------------------------------------------- */}
        <div className="flex items-center justify-between gap-4 text-xs text-ink-muted">
          <span className="font-mono uppercase tracking-[0.18em] text-accent-700">
            {props.approved ? "Your storefront" : "Claim your free storefront"}
          </span>
          <span data-numeric>
            Step {index + 1} of {STEPS.length} ·{" "}
            <span className={props.setup.verified ? "font-semibold text-normal-ink" : "font-semibold text-accent-700"}>
              {props.setup.percent}% set up
            </span>
          </span>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
          <div
            className="h-full rounded-full bg-metal transition-[width] duration-[480ms] ease-glam"
            style={{ width: `${progress}%` }}
          />
        </div>
        <nav aria-label="Steps" className="mt-3 hidden gap-1 overflow-x-auto pb-1 sm:flex">
          {STEPS.map((entry, at) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => go(at)}
              aria-current={at === index ? "step" : undefined}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition duration-[180ms] ease-glam ${
                at === index
                  ? "bg-accent-100 text-accent-700"
                  : done[entry.key]
                    ? "text-ink hover:bg-sunken"
                    : "text-ink-muted hover:bg-sunken"
              }`}
            >
              {done[entry.key] ? <Check size={11} weight="bold" className="mr-1 inline text-normal" aria-hidden /> : null}
              {entry.label}
            </button>
          ))}
        </nav>

        {/* --- The step ----------------------------------------------------- */}
        <form
          key={step.key}
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            if (blocker) return setNudged(true);
            void save();
          }}
          className={`mt-8 ${direction === "forward" ? "step-forward" : "step-back"}`}
        >
          <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-ink sm:text-[2.25rem]">
            {step.title}
          </h1>
          <p className="mt-2 max-w-xl text-[15px] text-ink-muted">{step.lede.replace("{commission}", props.commissionPct)}</p>

          <div className="mt-8">
            {step.key === "profile" ? (
              <div className="max-w-md space-y-5">
                {props.uploadsEnabled ? (
                  <ImageUpload
                    variant="avatar"
                    folder="provider"
                    label="Profile photo"
                    hint="A clear photo of you or your logo. Shown on your storefront and in the directory."
                    value={profile.avatar}
                    onChange={(image) => set("avatar", image)}
                  />
                ) : null}
                <Field label="Your name or business name">
                  <input
                    autoFocus
                    value={profile.name}
                    onChange={(e) => set("name", e.target.value)}
                    autoComplete="name"
                    placeholder="e.g. Grace Braids"
                    className={inputClass}
                  />
                </Field>
                <Field label="Mobile number" hint="Only used by GLAMNET about bookings — never shown to clients.">
                  <input
                    value={profile.phone}
                    onChange={(e) => set("phone", e.target.value)}
                    autoComplete="tel"
                    inputMode="tel"
                    placeholder="07…"
                    className={inputClass}
                  />
                </Field>
              </div>
            ) : null}

            {step.key === "specialties" ? (
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
                {props.categories.map((hub, at) => {
                  const selected = hubs.includes(hub.name);
                  const image = hub.imageUrl ? null : categoryImagePath(hub.name);
                  return (
                    <button
                      key={hub.slug}
                      type="button"
                      role="checkbox"
                      aria-checked={selected}
                      onClick={() => toggleHub(hub.name)}
                      style={{ animationDelay: `${at * 50}ms` }}
                      className={`rise-in group relative overflow-hidden rounded-glam-lg border text-left transition duration-[240ms] ease-glam hover:-translate-y-0.5 ${
                        selected
                          ? "border-accent-500 shadow-raised ring-2 ring-accent-500/40"
                          : "border-line hover:border-accent-500/60"
                      }`}
                    >
                      <span className="relative block aspect-[4/3] overflow-hidden bg-metal sm:aspect-[16/9]">
                        {hub.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded ImageKit tile
                          <img
                            src={`${hub.imageUrl}?tr=w-480,h-270,fo-auto`}
                            alt=""
                            className={`h-full w-full object-cover transition duration-[480ms] ease-glam group-hover:scale-105 ${
                              selected ? "" : "opacity-80 saturate-[.85]"
                            }`}
                          />
                        ) : image ? (
                          <BrandImage
                            path={image}
                            alt=""
                            width={480}
                            height={270}
                            className={`h-full w-full object-cover transition duration-[480ms] ease-glam group-hover:scale-105 ${
                              selected ? "" : "opacity-80 saturate-[.85]"
                            }`}
                          />
                        ) : null}
                        <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-obsidian/70 via-obsidian/10 to-transparent" />
                        <span aria-hidden className="absolute bottom-2 left-3 text-2xl drop-shadow">{hub.emoji}</span>
                        <span
                          aria-hidden
                          className={`absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full transition duration-[240ms] ease-glam ${
                            selected ? "bg-metal text-metal-ink" : "bg-obsidian/60 text-on-obsidian ring-1 ring-white/40"
                          }`}
                        >
                          {selected ? <Check size={15} weight="bold" className="pop-in" /> : <Plus size={14} weight="bold" />}
                        </span>
                      </span>
                      <span className="block bg-surface p-3 sm:p-4">
                        <span className="block font-display text-sm font-bold leading-tight text-ink sm:text-[15px]">{hub.name}</span>
                        <span className="mt-0.5 hidden text-xs text-ink-muted sm:block">{hub.blurb}</span>
                        <span className="mt-1.5 block text-[11px] font-medium text-accent-700 sm:mt-2">
                          {catalogueFor(hub.name).length} services to choose from
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {step.key === "menu" ? (
              <div className="space-y-8">
                {hubs.length === 0 ? (
                  <p className="text-sm text-ink-muted">
                    Choose at least one specialty first.{" "}
                    <button type="button" onClick={() => go(1)} className="font-semibold text-accent-700 hover:underline">
                      Pick specialties
                    </button>
                  </p>
                ) : null}
                {hubs.map((hub) => (
                  <section key={hub}>
                    <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
                      <span aria-hidden>{props.categories.find((entry) => entry.name === hub)?.emoji}</span>
                      {hub}
                    </h2>
                    <ul className="mt-3 grid items-start gap-2.5 sm:grid-cols-2">
                      {catalogueFor(hub).map((item) => {
                        const entry = entryFor(item.id);
                        const price = entry?.priceMinor ?? item.priceMinor;
                        const minutes = entry?.durationMinutes ?? item.durationMinutes;
                        return (
                          <li
                            key={item.id}
                            className={`rounded-glam border bg-surface transition duration-[240ms] ease-glam ${
                              entry ? "border-accent-500 shadow-card" : "border-line hover:border-accent-500/60"
                            }`}
                          >
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={Boolean(entry)}
                              onClick={() => toggleService(item.id)}
                              className="flex w-full items-center gap-3 p-3.5 text-left"
                            >
                              <span
                                aria-hidden
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition duration-[240ms] ease-glam ${
                                  entry ? "bg-metal text-metal-ink" : "ring-1 ring-line"
                                }`}
                              >
                                {entry ? <Check size={13} weight="bold" className="pop-in" /> : null}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                                  {item.name}
                                  {item.kind === "ADDON" ? <Pill>Add-on</Pill> : null}
                                </span>
                                <span className="text-xs text-ink-muted">
                                  Suggested {formatMoney(item.priceMinor)} · {formatDuration(item.durationMinutes)}
                                </span>
                              </span>
                            </button>
                            {entry ? (
                              <div className="rise-in grid grid-cols-2 gap-3 border-t border-line px-3.5 pb-3.5 pt-3">
                                <Stepper
                                  label="Your price"
                                  value={formatMoney(price)}
                                  onDecrease={() => editEntry(item.id, { priceMinor: Math.max(0, price - 500) })}
                                  onIncrease={() => editEntry(item.id, { priceMinor: price + 500 })}
                                />
                                <Stepper
                                  label="Your time"
                                  value={formatDuration(minutes)}
                                  onDecrease={() => editEntry(item.id, { durationMinutes: Math.max(15, minutes - 15) })}
                                  onIncrease={() => editEntry(item.id, { durationMinutes: Math.min(720, minutes + 15) })}
                                />
                                {item.requiresInsurance && !hasInsuranceOnFile ? (
                                  <p className="col-span-2 rounded-glam bg-sunken px-3 py-2 text-xs text-ink-muted">
                                    Licensed treatment: we recommend UK public liability and treatment insurance.
                                    Upload it in Documents to earn your Verified badge. You can still offer this now.
                                  </p>
                                ) : null}
                                {/* Add-ons cannot lead a menu: nobody books
                                    one on its own, so a pinned add-on would
                                    take a slot a bookable service needs. */}
                                {item.kind !== "ADDON" ? (
                                  <label className="col-span-2 inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-ink">
                                    <input
                                      type="checkbox"
                                      checked={entry.isFeatured === true}
                                      onChange={(event) =>
                                        editEntry(item.id, { isFeatured: event.target.checked })
                                      }
                                      className="size-4 accent-[var(--glam-rose-700)]"
                                    />
                                    Show this first on my storefront
                                  </label>
                                ) : null}
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            ) : null}

            {step.key === "storefront" ? (
              <div className="max-w-lg space-y-5">
                <Field label="Your storefront link">
                  <span
                    className={`mt-1.5 flex items-center rounded-glam-input border bg-surface transition duration-[180ms] ease-glam focus-within:ring-4 focus-within:ring-accent-500/15 ${
                      slugState === "taken" ? "border-warning" : "border-line focus-within:border-accent-500"
                    }`}
                  >
                    <span className="pl-3.5 text-sm text-ink-muted">{props.siteOrigin}/pro/</span>
                    <input
                      autoFocus
                      value={profile.slug}
                      onChange={(e) => onSlugChange(e.target.value)}
                      placeholder={slugify(profile.name) || "your-name"}
                      className="min-h-12 flex-1 bg-transparent px-1 text-[15px] text-ink outline-none"
                    />
                    <span className="pr-3.5" aria-live="polite">
                      {slugState === "checking" ? (
                        <span className="block h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent-500" />
                      ) : slugState === "free" ? (
                        <CheckCircle size={20} weight="fill" className="pop-in text-normal" aria-label="Available" />
                      ) : null}
                    </span>
                  </span>
                  <span className={`mt-1.5 block text-xs ${slugState === "taken" ? "text-warning" : "text-ink-muted"}`}>
                    {slugState === "taken"
                      ? "That link is taken or reserved — try another."
                      : slugState === "free"
                        ? "Nice — that link is yours."
                        : "Letters, numbers and hyphens."}
                  </span>
                  {!profile.slug && profile.name ? (
                    <button
                      type="button"
                      onClick={() => onSlugChange(profile.name)}
                      className="mt-1 text-xs font-semibold text-accent-700 hover:underline"
                    >
                      Use {slugify(profile.name)}
                    </button>
                  ) : null}
                </Field>
                <Field
                  label="Introduction"
                  hint={
                    bioShort > 0
                      ? `${bioShort} more ${bioShort === 1 ? "character" : "characters"} to go · at least 20`
                      : `${profile.bio.trim().length}/1000 · looking good`
                  }
                >
                  <textarea
                    value={profile.bio}
                    onChange={(e) => set("bio", e.target.value.slice(0, 1000))}
                    rows={3}
                    placeholder="A line or two about you and your work."
                    className={`${inputClass} py-3`}
                  />
                </Field>

                {/* The rest of the About, as three questions rather than one
                    blank box. A vendor answering "what happens at an
                    appointment?" writes something useful; the same vendor
                    facing an empty Bio field writes a fragment or nothing. */}
                <div className="space-y-3">
                  <p className="text-sm font-semibold text-ink">
                    Answer these and your About page writes itself
                  </p>
                  {aboutPrompts().map((prompt) => (
                    <Field key={prompt.key} label={prompt.prompt} hint="Optional">
                      <textarea
                        value={profile[prompt.key]}
                        onChange={(e) => set(prompt.key, e.target.value.slice(0, 600))}
                        rows={2}
                        placeholder={prompt.example}
                        className={`${inputClass} py-3`}
                      />
                    </Field>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Instagram">
                    <span className="relative block">
                      <InstagramLogo size={16} className="absolute left-3.5 top-[calc(50%+3px)] -translate-y-1/2 text-ink-muted" aria-hidden />
                      <input value={profile.instagramHandle} onChange={(e) => set("instagramHandle", e.target.value)} placeholder="@handle" className={`${inputClass} pl-9`} />
                    </span>
                  </Field>
                  <Field label="TikTok">
                    <span className="relative block">
                      <TiktokLogo size={16} className="absolute left-3.5 top-[calc(50%+3px)] -translate-y-1/2 text-ink-muted" aria-hidden />
                      <input value={profile.tiktokHandle} onChange={(e) => set("tiktokHandle", e.target.value)} placeholder="@handle" className={`${inputClass} pl-9`} />
                    </span>
                  </Field>
                </div>
              </div>
            ) : null}

            {step.key === "workspace" ? (
              <div className="max-w-2xl space-y-6">
                <div role="radiogroup" aria-label="Where you work" className="grid gap-3 sm:grid-cols-2">
                  {WORKSPACES.map(({ value, label, hint, icon: Icon }) => {
                    const selected = profile.workspaceType === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => set("workspaceType", value)}
                        className={`flex items-center gap-4 rounded-glam border p-4 text-left transition duration-[240ms] ease-glam hover:-translate-y-0.5 ${
                          selected ? "border-accent-500 bg-accent-100/40 shadow-card" : "border-line bg-surface hover:border-accent-500/60"
                        }`}
                      >
                        <span
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition duration-[240ms] ease-glam ${
                            selected ? "bg-metal text-metal-ink" : "bg-sunken text-ink-muted"
                          }`}
                        >
                          <Icon size={20} weight={selected ? "fill" : "regular"} aria-hidden />
                        </span>
                        <span>
                          <span className="block text-[15px] font-semibold text-ink">{label}</span>
                          <span className="block text-xs text-ink-muted">{hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <PostcodeField
                    label={profile.workspaceType === "MOBILE" ? "The postcode you travel from" : "Your workspace postcode"}
                    value={profile.workspacePostcode}
                    onChange={(value) => set("workspacePostcode", value)}
                    onResolved={setArea}
                    allowLocate={false}
                    hint="Anywhere in the UK. Clients only see your area, like S10."
                  />
                  {profile.workspaceType !== "MOBILE" ? (
                    <div className="flex items-end">
                      <Toggle
                        checked={profile.travelsToClients}
                        onChange={(checked) => set("travelsToClients", checked)}
                        label="I also travel to clients"
                      />
                    </div>
                  ) : null}
                </div>
                {profile.workspaceType !== "MOBILE" ? (
                  <StreetField
                    label="Street address"
                    value={profile.workspaceAddress}
                    onChange={(value) => set("workspaceAddress", value)}
                    near={area}
                    maxLength={200}
                    autoComplete="address-line1"
                    placeholder="e.g. Flat 2, 14 Ecclesall Road"
                    hint="Private. Only a client with a paid booking at your workspace sees it, with a map pin."
                    labelClassName="block text-sm font-semibold text-ink"
                    inputClassName={inputClass}
                  />
                ) : null}
                <fieldset>
                  <legend className="text-sm font-semibold text-ink">
                    What should clients know?
                  </legend>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Optional. These show on your storefront and clients can
                    filter by them — only tick what is actually true.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {VENDOR_AMENITIES.map(({ value, label }) => {
                      const on = profile.amenities.includes(value);
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={on}
                          onClick={() =>
                            set(
                              "amenities",
                              on
                                ? profile.amenities.filter((tag) => tag !== value)
                                : [...profile.amenities, value],
                            )
                          }
                          className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition duration-[180ms] ease-glam ${
                            on
                              ? "border-accent-500 bg-accent-100/40 text-ink"
                              : "border-line bg-surface text-ink-muted hover:border-accent-500/60"
                          }`}
                        >
                          {on ? <Check size={14} weight="bold" aria-hidden /> : null}
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {area ? (
                  <div className="rise-in">
                    <MapView
                      label="Your area"
                      center={area}
                      zoom={13}
                      area={{ lat: area.lat, lng: area.lng, radiusM: 900 }}
                      className="h-56"
                    />
                    <p className="mt-2 text-xs text-ink-muted">
                      This is roughly what clients see: {area.city}, {area.outcode}. Your exact address is only shared
                      with a client once they have booked.
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}

            {step.key === "hours" ? (
              <div className="max-w-xl space-y-3">
                {/* Pre-ticked Monday to Saturday: an ordinary week is one tap,
                    and anyone else changes the days that differ. */}
                <ul className="divide-y divide-line rounded-glam border border-line bg-surface">
                  {week.map((day) => (
                    <li
                      key={day.dayOfWeek}
                      className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3"
                    >
                      <Toggle
                        checked={day.working}
                        onChange={(working) =>
                          setWeek((current) =>
                            current.map((entry) =>
                              entry.dayOfWeek === day.dayOfWeek ? { ...entry, working } : entry,
                            ),
                          )
                        }
                        label={day.label}
                      />

                      {day.working ? (
                        <span className="flex items-center gap-2">
                          <label className="sr-only" htmlFor={`start-${day.dayOfWeek}`}>
                            {day.label} start
                          </label>
                          <input
                            id={`start-${day.dayOfWeek}`}
                            type="time"
                            value={day.start}
                            step={900}
                            onChange={(e) =>
                              setWeek((current) =>
                                current.map((entry) =>
                                  entry.dayOfWeek === day.dayOfWeek
                                    ? { ...entry, start: e.target.value }
                                    : entry,
                                ),
                              )
                            }
                            className="min-h-11 rounded-glam-input border border-line bg-surface px-2.5 text-[15px] text-ink outline-none transition duration-[180ms] focus:border-accent-500"
                          />
                          <span aria-hidden className="text-ink-muted">
                            –
                          </span>
                          <label className="sr-only" htmlFor={`end-${day.dayOfWeek}`}>
                            {day.label} finish
                          </label>
                          <input
                            id={`end-${day.dayOfWeek}`}
                            type="time"
                            value={day.end}
                            step={900}
                            onChange={(e) =>
                              setWeek((current) =>
                                current.map((entry) =>
                                  entry.dayOfWeek === day.dayOfWeek
                                    ? { ...entry, end: e.target.value }
                                    : entry,
                                ),
                              )
                            }
                            className="min-h-11 rounded-glam-input border border-line bg-surface px-2.5 text-[15px] text-ink outline-none transition duration-[180ms] focus:border-accent-500"
                          />
                        </span>
                      ) : (
                        <span className="text-sm text-ink-muted">Closed</span>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-ink-muted">
                  These are the hours you are open, not the slots you are free —
                  bookings and time off are taken off them automatically. Split
                  days and holidays live in your calendar once you are live.
                </p>
              </div>
            ) : null}

            {step.key === "lookbook" ? (
              props.uploadsEnabled ? (
                <div className="grid gap-4 sm:grid-cols-3">
                  {looks.map((look, at) => (
                    <div key={at} className="rise-in space-y-2" style={{ animationDelay: `${at * 60}ms` }}>
                      <ImageUpload
                        variant="portrait"
                        folder="lookbook"
                        label={`Look ${at + 1}`}
                        value={look}
                        onChange={(image) =>
                          setLooks((current) =>
                            current.map((entry, position) =>
                              position === at ? (image ? { ...image, caption: entry?.caption ?? "" } : null) : entry,
                            ),
                          )
                        }
                      />
                      {look ? (
                        <input
                          value={look.caption}
                          maxLength={120}
                          placeholder="Caption (optional)"
                          onChange={(e) =>
                            setLooks((current) =>
                              current.map((entry, position) => (position === at && entry ? { ...entry, caption: e.target.value } : entry)),
                            )
                          }
                          className={inputClass}
                        />
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <Notice icon={<Images size={20} />}>Photo uploads are not switched on yet. Skip this step and add your looks later.</Notice>
              )
            ) : null}

            {step.key === "compliance" ? (
              <div className="max-w-lg space-y-4">
                {props.documents.length > 0 ? (
                  <ul className="space-y-2">
                    {props.documents.map((document) => (
                      <li key={document.id} className="rise-in flex items-center justify-between gap-3 rounded-glam border border-line bg-surface p-3.5 text-sm">
                        <span className="flex min-w-0 items-center gap-3">
                          <IdentificationCard size={20} className="shrink-0 text-accent-700" aria-hidden />
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-ink">{document.fileName || document.kind}</span>
                            <span className="text-xs text-ink-muted">{DOCUMENT_KINDS.find(([kind]) => kind === document.kind)?.[1]}</span>
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          <Pill tone={document.status === "APPROVED" ? "positive" : "neutral"}>{document.status.toLowerCase()}</Pill>
                          {document.status !== "APPROVED" ? (
                            <button
                              type="button"
                              aria-label="Remove document"
                              onClick={() => run(() => send(`/api/provider/documents/${document.id}`, "DELETE"), false)}
                              className="tap-44 text-ink-muted hover:text-ink"
                            >
                              <Trash size={16} />
                            </button>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="text-sm text-ink-muted">
                  Optional, and never needed to join. If you have them, add your public liability insurance, a
                  practitioner licence or a beauty qualification certificate for the Verified badge — pick which one
                  you&rsquo;re uploading, then add the file. Offer licensed treatments (massage, chemical relaxers and
                  bleaching, lash extensions and cluster lashes, acrylic and BIAB nails)? We strongly recommend UK public
                  liability and treatment insurance — you can list them straight away, and uploading it earns your Verified badge.
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="What are you uploading?">
                  {DOCUMENT_KINDS.map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setDocKind(kind)}
                      aria-pressed={docKind === kind}
                      className={`min-h-10 rounded-full px-3.5 text-xs font-semibold transition duration-[180ms] ease-glam ${
                        docKind === kind ? "bg-accent-100 text-accent-700 ring-1 ring-accent-500" : "text-ink-muted ring-1 ring-line hover:text-ink"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {props.uploadsEnabled ? (
                  <DocumentUpload
                    disabled={busy}
                    onUploaded={(document) => run(() => send("/api/provider/documents", "POST", { kind: docKind, ...document }), false)}
                  />
                ) : (
                  <Notice icon={<IdentificationCard size={20} />}>Uploads are not switched on yet on this site.</Notice>
                )}
                <p className="text-xs text-ink-muted">Photos or PDFs, stored privately. Only GLAMNET&rsquo;s admin team can open them.</p>
              </div>
            ) : null}

            {step.key === "payouts" ? (
              <div className="max-w-lg space-y-4">
                <div className={`flex items-center gap-4 rounded-glam border p-4 ${profile.payoutsEnabled ? "border-normal/50 bg-normal-soft" : "border-line bg-surface"}`}>
                  <span className={`flex h-11 w-11 items-center justify-center rounded-full ${profile.payoutsEnabled ? "bg-normal text-on-emergency" : "bg-sunken text-ink-muted"}`}>
                    {profile.payoutsEnabled ? <Check size={20} weight="bold" className="pop-in" /> : <Bank size={20} />}
                  </span>
                  <span>
                    <span className="block text-[15px] font-semibold text-ink">
                      {profile.payoutsEnabled ? "Bank account linked" : "No bank account linked yet"}
                    </span>
                    <span className="block text-xs text-ink-muted">Secured by Stripe — GLAMNET never sees your bank details.</span>
                  </span>
                </div>
                {props.payoutsNotice === "unavailable" ? (
                  <p role="alert" className="rise-in rounded-glam border-l-4 border-warning bg-sunken p-3 text-sm text-ink">
                    Bank linking isn&rsquo;t available right now — our payments setup is still being
                    finished. You can carry on and submit your storefront; we&rsquo;ll email you as
                    soon as you can link your bank.
                  </p>
                ) : null}
                {props.payoutsNotice === "incomplete" ? (
                  <p className="text-sm text-warning">Stripe still needs a few details. Pick up where you left off.</p>
                ) : null}
                <a
                  href="/api/provider/payouts"
                  className="inline-flex min-h-12 items-center gap-2 rounded-full bg-metal px-6 text-sm font-bold text-metal-ink transition duration-[180ms] ease-glam hover:brightness-105 active:scale-[0.98]"
                >
                  <Bank size={16} weight="bold" aria-hidden />
                  {profile.payoutsEnabled ? "Update payout details" : "Link my bank with Stripe"}
                </a>
                {props.testPayments ? (
                  <p className="text-xs text-ink-muted">Test mode: no Stripe account is configured, so this links instantly.</p>
                ) : null}
              </div>
            ) : null}

            {step.key === "review" ? (
              <div className="max-w-lg space-y-5">
                {/* Each unfinished item is a shortcut straight to the step that
                    finishes it. */}
                <SetupMeter setup={props.setup} heldMinor={props.heldMinor} live={props.submitted} />
                {/* Each unfinished item is a shortcut straight to the step that
                    finishes it. The basics come first: they're what going
                    live needs. */}
                <ul className="space-y-2">
                  {props.setup.items.map((item, at) => {
                    const finished = item.done;
                    const row = (
                      <>
                        {finished ? (
                          <CheckCircle size={20} weight="fill" className="pop-in shrink-0 text-normal" aria-hidden />
                        ) : (
                          <Circle size={20} className="shrink-0 text-accent-500" aria-hidden />
                        )}
                        <span className={`flex-1 ${finished ? "text-ink" : "text-ink-muted"}`}>
                          {item.label}
                          {!finished && item.requiredToList ? (
                            <span className="ml-2 rounded-full bg-accent-100 px-2 py-0.5 text-[11px] font-semibold text-accent-700">Needed to go live</span>
                          ) : null}
                        </span>
                        {finished || item.key === "approval" ? null : (
                          <span className="flex items-center gap-1 text-xs font-semibold text-accent-700 transition duration-[180ms] ease-glam group-hover:translate-x-0.5">
                            Finish <ArrowRight size={12} weight="bold" aria-hidden />
                          </span>
                        )}
                      </>
                    );
                    const base = "rise-in flex w-full items-center gap-3 rounded-glam border bg-surface p-3.5 text-left text-sm";
                    return (
                      <li key={item.key} style={{ animationDelay: `${at * 50}ms` }}>
                        {finished || item.key === "approval" ? (
                          <div className={`${base} border-line`}>{row}</div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => go(STEPS.findIndex((candidate) => candidate.key === item.step))}
                            className={`group ${base} border-accent-500/40 transition duration-[180ms] ease-glam hover:-translate-y-0.5 hover:border-accent-500 hover:shadow-card`}
                          >
                            {row}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {props.gaps.length > 0 && !props.submitted ? (
                  <p className="text-sm text-warning">
                    {props.gaps.length === 1 ? "One thing" : `${props.gaps.length} things`} left before you can
                    go live — tap an item marked &ldquo;Needed to go live&rdquo;.
                  </p>
                ) : null}
                {props.declarationAcceptedAt ? (
                  <p className="flex items-start gap-3 rounded-glam border border-line bg-surface p-3.5 text-sm text-ink-muted">
                    <CheckCircle size={20} weight="fill" className="shrink-0 text-normal" aria-hidden />
                    <span>
                      You accepted the vendor declaration on{" "}
                      {new Date(props.declarationAcceptedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.{" "}
                      <Link href="/terms" target="_blank" className="font-semibold text-accent-700 hover:underline">
                        Terms &amp; Conditions
                      </Link>
                    </span>
                  </p>
                ) : (
                  <label className="flex items-start gap-3 rounded-glam border border-accent-500/40 bg-surface p-3.5 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={false}
                      disabled={busy}
                      onChange={(event) => {
                        if (event.target.checked) void run(() => send("/api/provider/declaration", "POST"), false);
                      }}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--glam-gold)]"
                    />
                    <span>
                      {VENDOR_DECLARATION_TEXT}{" "}
                      <Link href="/terms" target="_blank" className="font-semibold text-accent-700 hover:underline">
                        Read the Terms &amp; Conditions
                      </Link>
                    </span>
                  </label>
                )}
                {profile.slug ? <BioLink
                    origin={props.siteOrigin}
                    slug={profile.slug}
                    commissionPct={props.commissionPct}
                    cardFeePct={props.cardFeePct}
                  /> : null}
                <p className="text-sm text-ink-muted">
                  {props.approved
                    ? "You're live and Verified. Changes you save here show on your storefront straight away."
                    : props.submitted
                      ? props.setup.complete
                        ? "You're live and Portfolio checked. Have insurance or a certificate? Add it in Documents for the optional Verified badge."
                        : `You're live — clients can book you now. Add ${PORTFOLIO_MIN_PHOTOS} photos of your own work, your Instagram or TikTok, and link your bank to be shown as Portfolio checked.`
                      : "Finish the items marked “Needed to go live” and you're listed straight away — no certificates, no waiting for us. Your earnings are paid to your bank once it's linked through Stripe."}
                </p>
              </div>
            ) : null}
          </div>

          {error || (nudged && blocker) ? (
            <p role="alert" className="rise-in mt-6 rounded-glam border-l-4 border-warning bg-sunken p-3 text-sm text-ink">
              {error ?? blocker}
            </p>
          ) : null}

          {/* --- Navigation --------------------------------------------------- */}
          {/* Pinned to the bottom of the screen on phones, so Continue is
              always in reach however long the step is. */}
          <div className="safe-bottom sticky bottom-0 z-10 -mx-4 mt-10 flex items-center justify-between gap-3 border-t border-line bg-canvas/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:bg-transparent sm:px-0 sm:pb-0 sm:pt-5 sm:backdrop-blur-none">
            <button
              type="button"
              onClick={() => go(index - 1)}
              disabled={index === 0 || busy}
              className="inline-flex min-h-12 items-center gap-2 rounded-full px-4 text-sm font-semibold text-ink-muted transition duration-[180ms] ease-glam hover:text-ink disabled:invisible"
            >
              <ArrowLeft size={16} weight="bold" aria-hidden />
              Back
            </button>
            {step.key === "review" && (props.approved || props.submitted) ? (
              <Link
                href="/provider"
                className="inline-flex min-h-12 items-center gap-2 rounded-full bg-metal px-7 text-sm font-bold text-metal-ink transition duration-[180ms] ease-glam hover:brightness-105"
              >
                Go to my dashboard <ArrowRight size={16} weight="bold" aria-hidden />
              </Link>
            ) : (
              <button
                type="submit"
                disabled={busy || (step.key === "review" && props.gaps.length > 0)}
                aria-disabled={!canContinue}
                className={`inline-flex min-h-12 items-center gap-2 rounded-full bg-metal px-7 text-sm font-bold text-metal-ink shadow-card transition duration-[180ms] ease-glam hover:brightness-105 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
                  canContinue ? "" : "opacity-60"
                }`}
              >
                {busy ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-metal-ink/30 border-t-metal-ink" aria-hidden />
                ) : null}
                {step.key === "review"
                  ? busy
                    ? "Going live…"
                    : "Go live"
                  : step.key === "lookbook" && looks.every((look) => look === null)
                    ? "Skip for now"
                    : busy
                      ? "Saving…"
                      : "Continue"}
                {!busy && step.key !== "review" ? <ArrowRight size={16} weight="bold" aria-hidden /> : null}
              </button>
            )}
          </div>
        </form>
      </div>

      {/* --- Live storefront preview ------------------------------------------ */}
      <aside aria-label="Storefront preview" className="hidden lg:sticky lg:top-24 lg:block">
        <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">Live preview</p>
        <div className="overflow-hidden rounded-glam-lg border border-line bg-surface shadow-raised">
          <div className="relative grid aspect-[16/9] grid-cols-3 gap-0.5 bg-metal">
            {looks.map((look, at) =>
              look ? (
                // eslint-disable-next-line @next/next/no-img-element -- a just-uploaded preview
                <img key={at} src={`${look.url}?tr=w-240,h-270,fo-auto`} alt="" className="pop-in h-full w-full object-cover" />
              ) : (
                <span key={at} className="flex items-center justify-center text-metal-ink/35">
                  <Images size={22} aria-hidden />
                </span>
              ),
            )}
          </div>
          <div className="relative p-5 pt-12">
            <span className="absolute -top-9 left-5 flex h-[72px] w-[72px] items-center justify-center overflow-hidden rounded-full bg-sunken ring-4 ring-surface">
              {profile.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element -- a just-uploaded preview
                <img src={`${profile.avatar.url}?tr=w-144,h-144,fo-face`} alt="" className="pop-in h-full w-full object-cover" />
              ) : (
                <span className="font-display text-2xl font-bold text-ink-muted">
                  {(profile.name.trim()[0] ?? "G").toUpperCase()}
                </span>
              )}
            </span>
            <p className="flex items-center gap-1.5 font-display text-xl font-bold text-ink">
              <span className="truncate">{profile.name || "Your name"}</span>
              <VerifiedBadge verified={props.approved} portfolioChecked={props.setup.portfolioChecked} size={18} />
            </p>
            <p className="mt-1 truncate font-mono text-xs text-accent-700">
              {props.siteOrigin}/pro/{profile.slug || "your-link"}
            </p>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-muted">
              <MapPin size={12} aria-hidden />
              {WORKSPACES.find((entry) => entry.value === profile.workspaceType)?.label}
              {profile.workspacePostcode ? ` · ${profile.workspacePostcode.split(" ")[0]}` : ""}
            </p>
            {profile.bio ? <p className="mt-3 line-clamp-3 text-sm text-ink-muted">{profile.bio}</p> : null}
            {hubs.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {hubs.map((hub) => (
                  <span key={hub} className="pop-in rounded-full bg-sunken px-2.5 py-1 text-[11px] font-medium text-ink ring-1 ring-line">
                    {props.categories.find((entry) => entry.name === hub)?.emoji} {hub}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="mt-4 border-t border-line pt-3">
              {chosenItems.length === 0 ? (
                <p className="text-xs text-ink-muted">Your menu appears here.</p>
              ) : (
                <ul className="space-y-1.5">
                  {chosenItems.slice(0, 5).map((item) => (
                    <li key={item.id} className="rise-in flex justify-between gap-3 text-sm">
                      <span className="truncate text-ink">{item.name}</span>
                      <span data-numeric className="shrink-0 font-semibold text-ink">{formatMoney(item.priceMinor)}</span>
                    </li>
                  ))}
                  {chosenItems.length > 5 ? (
                    <li className="text-xs text-ink-muted">+{chosenItems.length - 5} more</li>
                  ) : null}
                </ul>
              )}
              {fromMinor !== null ? (
                <p className="mt-3 flex items-center justify-between text-xs text-ink-muted">
                  <span className="flex items-center gap-1"><Storefront size={13} aria-hidden /> Bookable online</span>
                  <span>from <span className="font-bold text-accent-700">{formatMoney(fromMinor)}</span></span>
                </p>
              ) : null}
            </div>
          </div>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-muted">
          <Sparkle size={12} weight="fill" className="text-accent-500" aria-hidden />
          This is how clients will see your storefront.
        </p>
      </aside>
    </div>
  );
}

/* ---- Small building blocks -------------------------------------------------- */

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-ink">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-xs text-ink-muted">{hint}</span> : null}
    </label>
  );
}

function Stepper({
  label,
  value,
  onDecrease,
  onIncrease,
}: {
  label: string;
  value: string;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  return (
    <div>
      <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">{label}</span>
      <div className="mt-1 flex items-center justify-between rounded-full bg-sunken p-1 ring-1 ring-line">
        <button type="button" onClick={onDecrease} aria-label={`Lower ${label.toLowerCase()}`} className="flex h-8 w-8 items-center justify-center rounded-full text-ink transition duration-[120ms] ease-glam hover:bg-surface active:scale-90">
          <Minus size={13} weight="bold" />
        </button>
        <span data-numeric className="text-sm font-bold text-ink" aria-live="polite">{value}</span>
        <button type="button" onClick={onIncrease} aria-label={`Raise ${label.toLowerCase()}`} className="flex h-8 w-8 items-center justify-center rounded-full text-ink transition duration-[120ms] ease-glam hover:bg-surface active:scale-90">
          <Plus size={13} weight="bold" />
        </button>
      </div>
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-12 items-center gap-3 text-sm font-medium text-ink"
    >
      <span className={`relative h-7 w-12 rounded-full transition duration-[240ms] ease-glam ${checked ? "bg-metal" : "bg-sunken ring-1 ring-line"}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full shadow-card transition-all duration-[240ms] ease-glam ${checked ? "left-6 bg-obsidian" : "left-1 bg-ink-muted"}`} />
      </span>
      {label}
    </button>
  );
}

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex max-w-lg items-center gap-3 rounded-glam border border-dashed border-line bg-surface p-4 text-sm text-ink-muted">
      <span className="text-accent-700">{icon}</span>
      {children}
    </p>
  );
}
