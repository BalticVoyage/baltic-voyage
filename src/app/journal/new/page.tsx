import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMessages } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { Composer } from "@/components/journal/Composer";

export default async function NewPostPage() {
  const { locale, t } = await getMessages();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", auth.user?.id ?? "").maybeSingle();
  if (me?.role !== "crew") redirect("/journal");

  return (
    <main className="flex min-h-dvh flex-col">
      <Header t={t} locale={locale} active="journal" />
      <div className="mx-auto w-full max-w-2xl p-3">
        <Composer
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
