"use client";

import { useEffect, useEffectEvent } from "react";

/**
 * The vendor pages' shared refresh signal. Pull-to-refresh, the refresh
 * button and coming back to the tab all ask for fresh data the same way, and
 * every live panel on screen (the calendar and the rest) reloads itself —
 * none of them has to know which others are mounted.
 */
const REFRESH = "glamnet:vendor-refresh";

export function requestVendorRefresh() {
  window.dispatchEvent(new Event(REFRESH));
}

/**
 * Run `onRefresh` whenever a refresh is asked for, and when the vendor comes
 * back to the tab — usually by tapping a booking notification, after the
 * page has sat in the background for hours.
 */
export function useVendorRefresh(onRefresh: () => void) {
  const handle = useEffectEvent(onRefresh);

  useEffect(() => {
    const onRequest = () => handle();
    const onVisible = () => {
      if (document.visibilityState === "visible") handle();
    };
    window.addEventListener(REFRESH, onRequest);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(REFRESH, onRequest);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
}
