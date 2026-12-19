"use client";
import { useEffect } from "react";

const EVERY_MS = 30 * 60_000;

/** Registers the service worker and has it refresh the offline copy of "Where can we go?" now and then. */
export function OfflineReady() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js")
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        const last = Number(localStorage.getItem("offline-refreshed") || 0);
        if (!navigator.onLine || Date.now() - last < EVERY_MS) return;
        localStorage.setItem("offline-refreshed", String(Date.now()));
        reg.active?.postMessage({ type: "refresh-offline" });
      })
      .catch(() => {});
  }, []);
  return null;
}
