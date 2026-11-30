import type { Metadata } from "next";
import { BriefingForm } from "@/components/briefings/briefing-form";
import { requireSession } from "@/lib/auth-session";
import { TOPIC_EXAMPLES } from "@/lib/briefings/validation";

export const metadata: Metadata = {
  title: "New briefing · Brief-it",
};

export default async function NewBriefingPage({
  searchParams,
}: PageProps<"/briefings/new">) {
  await requireSession();
  const params = await searchParams;
  const presetParam = Array.isArray(params.preset)
    ? params.preset[0]
    : params.preset;
  const initialPreset =
    TOPIC_EXAMPLES.find((item) => item.id === presetParam) ?? null;

  return <BriefingForm mode="create" initialPreset={initialPreset} />;
}
