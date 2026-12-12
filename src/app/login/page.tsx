import { getMessages } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { sendLoginLink } from "./actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { sent, error } = await searchParams;
  const { locale, t } = await getMessages();
  return (
    <main className="flex min-h-dvh items-center justify-center bg-sky-50 p-6">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-sm">
        <div className="mb-4 flex justify-end">
          <LanguageSwitcher current={locale} />
        </div>
        <h1 className="text-2xl font-semibold text-sky-950">{t.loginTitle}</h1>
        <p className="mt-2 text-sm text-slate-600">{t.loginIntro}</p>
        {sent ? (
          <p className="mt-6 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{t.linkSent}</p>
        ) : (
          <form action={sendLoginLink} className="mt-6 space-y-3">
            <label className="block text-sm font-medium text-slate-700" htmlFor="email">
              {t.email}
            </label>
            <input id="email" name="email" type="email" required autoComplete="email" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            {error && <p className="text-sm text-red-700">{t.loginFailed}</p>}
            <button className="w-full rounded-lg bg-sky-800 px-3 py-2 font-medium text-white hover:bg-sky-900">{t.sendLink}</button>
          </form>
        )}
      </div>
    </main>
  );
}
