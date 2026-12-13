"use client";
import { useTransition } from "react";
import { makeActive } from "@/app/plan/actions";

export function MakeActiveButton({ planId, label }: { planId: string; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button disabled={pending} onClick={() => start(() => makeActive(planId))} className="rounded-lg bg-sky-800 px-3 py-1.5 text-sm text-white disabled:opacity-50">
      {label}
    </button>
  );
}
