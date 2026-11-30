import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BriefingForm } from "@/components/briefings/briefing-form";
import { requireSession } from "@/lib/auth-session";
import { getUserBriefingById } from "@/lib/briefings/queries";

export const metadata: Metadata = {
  title: "Edit briefing · Brief-it",
};

export default async function EditBriefingPage({
  params,
}: PageProps<"/briefings/[id]/edit">) {
  const [{ user }, { id }] = await Promise.all([requireSession(), params]);
  const briefing = await getUserBriefingById(user.id, id);

  if (!briefing) {
    notFound();
  }

  return (
    <BriefingForm
      mode="edit"
      briefing={{
        id: briefing.id,
        title: briefing.title,
        prompt: briefing.prompt,
        language: briefing.language,
        schedule: briefing.schedule
          ? {
              frequency: briefing.schedule.frequency,
              daysOfWeek: briefing.schedule.daysOfWeek,
              dayOfMonth: briefing.schedule.dayOfMonth,
              timeOfDay: briefing.schedule.timeOfDay,
              timezone: briefing.schedule.timezone,
              status: briefing.schedule.status,
            }
          : null,
      }}
    />
  );
}
