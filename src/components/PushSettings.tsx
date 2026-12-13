"use client";
import { useEffect, useState, useTransition } from "react";
import { getPushPrefs, subscribePush, testPush, unsubscribePush, updatePushPrefs, type Prefs } from "@/app/weather/actions";

type Labels = { title: string; enable: string; on: string; off: string; ios: string; unsupported: string; denied: string; verdict: string; wind: string; morning: string; test: string };
type Support = "checking" | "unsupported" | "ios-home" | "denied" | "ok";

const keyBytes = (b64: string) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

export function PushSettings({ publicKey, labels }: { publicKey: string; labels: Labels }) {
  const [support, setSupport] = useState<Support>("checking");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs>({ verdict: true, wind: true, morning: false });
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone = (navigator as { standalone?: boolean }).standalone || matchMedia("(display-mode: standalone)").matches;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setSupport(ios && !standalone ? "ios-home" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") return setSupport("denied");
      setSupport("ok");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        setEndpoint(sub.endpoint);
        const p = await getPushPrefs(sub.endpoint);
        if (p) setPrefs(p);
        else await subscribePush(sub.toJSON() as never, prefs); // known to the phone but not to us: register again
      }
    })().catch(() => setSupport("unsupported"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const enable = () =>
    start(async () => {
      setMsg(null);
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setSupport("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      const res = await subscribePush(sub.toJSON() as never, prefs);
      if ("error" in res) setMsg(res.error ?? null);
      else setEndpoint(sub.endpoint);
    });
  const disable = () =>
    start(async () => {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      await sub?.unsubscribe();
      if (endpoint) await unsubscribePush(endpoint);
      setEndpoint(null);
    });
  const change = (k: keyof Prefs, v: boolean) => {
    const next = { ...prefs, [k]: v };
    setPrefs(next);
    if (endpoint) start(async () => void (await updatePushPrefs(endpoint, next)));
  };

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <h2 className="font-semibold text-slate-900">🔔 {labels.title}</h2>
      {support === "ios-home" && <p className="text-slate-700">{labels.ios}</p>}
      {support === "unsupported" && <p className="text-slate-600">{labels.unsupported}</p>}
      {support === "denied" && <p className="text-amber-800">{labels.denied}</p>}
      {support === "ok" && (
        <>
          {(["verdict", "wind", "morning"] as const).map((k) => (
            <label key={k} className="flex min-h-10 items-center gap-3">
              <input type="checkbox" checked={prefs[k]} onChange={(e) => change(k, e.target.checked)} className="h-5 w-5 accent-sky-900" />
              {labels[k]}
            </label>
          ))}
          {endpoint ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-emerald-800">✓ {labels.on}</span>
              <button type="button" disabled={pending} onClick={() => start(async () => setMsg(JSON.stringify(await testPush(endpoint)) === '{"ok":true}' ? "✓" : "✗"))} className="min-h-10 rounded-lg border border-sky-900 px-3 text-sky-900">
                {labels.test}
              </button>
              <button type="button" disabled={pending} onClick={disable} className="min-h-10 rounded-lg px-3 text-slate-600 underline">
                {labels.off}
              </button>
            </div>
          ) : (
            <button type="button" disabled={pending} onClick={enable} className="min-h-11 rounded-lg bg-sky-900 px-4 font-semibold text-white">
              {labels.enable}
            </button>
          )}
          {msg && <p className="text-xs text-slate-600">{msg}</p>}
        </>
      )}
    </section>
  );
}
