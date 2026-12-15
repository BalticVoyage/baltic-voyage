import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { Composer } from "@/components/journal/Composer";

export default async function NewPostPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const sp = await searchParams;
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : undefined;
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", auth.user?.id ?? "").maybeSingle();
  if (me?.role !== "crew") redirect("/journal");

  return (
    <main className="with-tabs flex min-h-dvh flex-col">
      <Header t={t} locale={locale} active="journal" />
      <div className="mx-auto w-full max-w-2xl space-y-2 p-3">
        {day && (
          <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">
            {t.storyForDay.replace("{d}", new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }))}
          </p>
        )}
        <Composer
          day={day}
          labels={{
            placeholder: t.writePlaceholder,
            addPhotos: t.addPhotos,
            crewOnly: t.crewOnly,
            publish: t.publish,
            uploading: t.uploading,
            remove: t.remove,
            error: t.error,
          }}
        />
      </div>
    </main>
  );
}
