import type { CSSProperties } from "react";
import { Figtree, Instrument_Serif } from "next/font/google";
import { cookies } from "next/headers";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ColophonMark } from "@/components/brand/colophon-mark";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { requireSession } from "@/lib/auth-session";
import { getUserBriefings } from "@/lib/briefings/queries";
import { cn } from "@/lib/utils";
import { AppSidebar } from "./app-sidebar";

const instrumentSerif = Instrument_Serif({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-instrument-serif",
});

const figtree = Figtree({
  subsets: ["latin"],
  variable: "--font-figtree",
});

export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [{ user }, cookieStore] = await Promise.all([
    requireSession(),
    cookies(),
  ]);
  const userBriefings = await getUserBriefings(user.id);
  const sidebarCookie = cookieStore.get("sidebar_state")?.value;
  const defaultOpen = sidebarCookie !== "false";

  return (
    <div
      className={cn(
        instrumentSerif.variable,
        figtree.variable,
        "min-h-screen bg-background font-editorial-sans text-foreground",
      )}
    >
      <SidebarProvider
        defaultOpen={defaultOpen}
        style={{ "--sidebar-width": "14.5rem" } as CSSProperties}
      >
        <AppSidebar
          user={{
            name: user.name,
            email: user.email,
            image: user.image,
          }}
          briefings={userBriefings.map((item) => ({
            id: item.id,
            title: item.title,
            coverTheme: item.coverTheme,
            isPaused: item.schedule?.status === "paused",
          }))}
        />

        <SidebarInset className="bg-background">
          <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur-sm md:hidden">
            <div className="flex items-center gap-2.5">
              <SidebarTrigger className="-ml-1 text-foreground" />
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 text-foreground"
              >
                <ColophonMark className="size-6" />
                <span className="font-serif text-[20px] leading-none tracking-[-0.01em]">
                  Brief-it
                </span>
              </Link>
            </div>

            <Link
              href="/briefings/new"
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>New</span>
            </Link>
          </header>

          <main className="flex-1 px-5 py-7 sm:px-8 md:px-12 md:py-12">
            <div className="mx-auto w-full max-w-[1040px]">{children}</div>
          </main>
        </SidebarInset>
      </SidebarProvider>
    </div>
  );
}
