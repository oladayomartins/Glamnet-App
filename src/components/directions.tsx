"use client";

import { useState, useSyncExternalStore } from "react";
import { Copy, Check, NavigationArrow } from "@phosphor-icons/react";

type Platform = "ios" | "android" | "other";

/**
 * Links that hand an address to the phone's own map apps.
 *
 * The main button goes to whatever the phone treats as its maps app: Apple
 * Maps on an iPhone, and on Android a `geo:` link, which asks which installed
 * app to use. Everywhere else it opens Google Maps in the browser. The
 * smaller links name each app outright, for someone who prefers another.
 *
 * The server render (and a phone without JavaScript) gets Google Maps — a
 * link that works anywhere; the browser swaps in the phone's own app.
 */
export function directionLinks(address: string) {
  const q = encodeURIComponent(address);
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${q}`,
    apple: `https://maps.apple.com/?daddr=${q}`,
    waze: `https://waze.com/ul?q=${q}&navigate=yes`,
    geo: `geo:0,0?q=${q}`,
  };
}

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; a touch screen gives it away.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/.test(ua)) return "android";
  return "other";
}

const noSubscribe = () => () => {};

export function Directions({ address }: { address: string }) {
  // The user agent never changes, so there is nothing to subscribe to.
  const platform = useSyncExternalStore(noSubscribe, detectPlatform, () => "other" as Platform);
  const [copied, setCopied] = useState(false);

  const links = directionLinks(address);
  const primary = platform === "ios" ? links.apple : platform === "android" ? links.geo : links.google;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (an old browser, or permission refused): the address is
      // on screen to select by hand.
    }
  };

  const secondary =
    "inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-medium text-ink transition duration-[180ms] hover:bg-sunken active:scale-[0.98]";

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        <a
          href={primary}
          target={platform === "other" ? "_blank" : undefined}
          rel="noreferrer"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-brand-700 px-5 text-sm font-bold text-on-brand transition duration-[180ms] hover:brightness-110 active:scale-[0.98]"
        >
          <NavigationArrow size={16} weight="fill" aria-hidden />
          Open in Maps
        </a>
        <button type="button" onClick={copy} className={`${secondary} gap-1.5`}>
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {copied ? "Copied" : "Copy address"}
        </button>
      </div>
      <p className="text-xs text-ink-muted">
        Or open in{" "}
        <a href={links.google} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 hover:underline">
          Google Maps
        </a>
        ,{" "}
        <a href={links.apple} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 hover:underline">
          Apple Maps
        </a>{" "}
        or{" "}
        <a href={links.waze} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 hover:underline">
          Waze
        </a>
        .
      </p>
    </div>
  );
}
