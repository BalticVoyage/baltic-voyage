"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// The address waiting for its code, so the code form does not ask for it again.
const PENDING = "login_email";

export async function sendLoginLink(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email) redirect("/login?error=1");
  const h = await headers();
  const origin = process.env.SITE_URL ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const supabase = await createClient();
  // Invite-only: never create accounts from the login form.
  // The email carries both a 6-digit code (typed into the app, which also works in the iPhone
  // home-screen app) and a link (opens in the default browser).
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/callback` },
  });
  if (error) redirect("/login?error=1");
  (await cookies()).set(PENDING, email, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 3600, path: "/login" });
  redirect("/login?sent=1");
}

export async function verifyLoginCode(formData: FormData) {
  const email = (await cookies()).get(PENDING)?.value;
  const token = String(formData.get("code") ?? "").replace(/\D/g, "");
  if (!email) redirect("/login");
  if (token.length < 6) redirect("/login?sent=1&error=code");
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) redirect("/login?sent=1&error=code");
  (await cookies()).delete({ name: PENDING, path: "/login" });
  redirect("/");
}

export async function otherEmail() {
  (await cookies()).delete({ name: PENDING, path: "/login" });
  redirect("/login");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
