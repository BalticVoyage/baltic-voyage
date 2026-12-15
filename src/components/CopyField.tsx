"use client";
import { useState } from "react";

export function CopyField({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState(!secret);
  return (
    <div className="rounded-2xl bg-white p-3 border border-rule">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-all font-mono text-sm text-slate-800">{shown ? value : "•".repeat(24)}</p>
      <div className="mt-2 flex gap-2">
        <button
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="rounded-lg bg-sky-800 px-3 py-1.5 text-sm text-white"
        >
          {copied ? "✓" : "Copy"}
        </button>
        {secret && (
          <button onClick={() => setShown(!shown)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">
            {shown ? "Hide" : "Show"}
          </button>
        )}
      </div>
    </div>
  );
}
