import { cookies } from "next/headers";
import { getMessages } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { otherEmail, sendLoginLink, verifyLoginCode } from "./actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { sent, error } = await searchParams;
  const { locale, t } = await getMessages();
  const pending = (await cookies()).get("login_email")?.value;
  const askCode = Boolean(sent && pending);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-sky-50 p-6">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 border border-rule">
        <div className="mb-4 flex justify-end">
          <LanguageSwitcher current={locale} />
        </div>
        <h1 className="text-2xl font-semibold text-sky-950">{t.loginTitle}</h1>
        {askCode ? (
          <>
            <p className="mt-2 text-sm text-slate-600">{t.codeSent.replace("{email}", pending!)}</p>
            <form action={verifyLoginCode} className="mt-5 space-y-3">
              <label className="block text-sm font-medium text-slate-700" htmlFor="code">
                {t.codeLabel}
              </label>
              <input
                id="code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]{6,8}"
                maxLength={8}
                required
                autoFocus
                className="w-full rounded-lg border border-slate-300 px-3 py-3 text-center font-mono text-2xl tracking-[0.4em]"
                placeholder="••••••"
              />
              {error === "code" && <p className="text-sm text-red-700">{t.codeFailed}</p>}
              <button className="min-h-11 w-full rounded-lg bg-sky-800 px-3 py-2 font-medium text-white hover:bg-sky-900">{t.codeButton}</button>
            </form>
            <p className="mt-3 text-xs text-slate-500">{t.codeHint}</p>
            <div className="mt-4 flex justify-between gap-3 text-sm">
              <form action={sendLoginLink}>
                <input type="hidden" name="email" value={pending} />
                <button className="text-sky-800 underline">{t.codeResend}</button>
              </form>
              <form action={otherEmail}>
                <button className="text-sky-800 underline">{t.codeOtherEmail}</button>
              </form>
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm text-slate-600">{t.loginIntro}</p>
            <form action={sendLoginLink} className="mt-6 space-y-3">
              <label className="block text-sm font-medium text-slate-700" htmlFor="email">
                {t.email}
              </label>
              <input id="email" name="email" type="email" required autoComplete="email" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              {error && <p className="text-sm text-red-700">{t.loginFailed}</p>}
              <button className="min-h-11 w-full rounded-lg bg-sky-800 px-3 py-2 font-medium text-white hover:bg-sky-900">{t.sendLink}</button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
