"use client";

import { Plus, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ColophonMark } from "@/components/brand/colophon-mark";
import { BriefingSwatch } from "@/components/briefings/cover-sleeve";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import type { BriefingCoverTheme } from "@/lib/db/briefing-schema";
import { cn, getUserInitials } from "@/lib/utils";
import { useActiveBriefingId } from "./active-briefing-context";
import { SignOutButton } from "./sign-out-button";

export interface SidebarBriefingItem {
  id: string;
  title: string;
  coverTheme: BriefingCoverTheme;
  isPaused: boolean;
}

interface AppSidebarProps {
  user: {
    name: string;
    email: string;
    image?: string | null;
  };
  briefings: SidebarBriefingItem[];
}

const navButtonClasses =
  "h-9 rounded-lg px-2.5 text-[14px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-foreground data-active:border data-active:border-sidebar-border data-active:bg-sidebar-accent data-active:font-medium data-active:text-sidebar-foreground data-active:shadow-none";

export function AppSidebar({ user, briefings }: AppSidebarProps) {
  const pathname = usePathname();
  const activeBriefingId = useActiveBriefingId();
  const { setOpenMobile } = useSidebar();
  const initials = getUserInitials(user.name, user.email);

  function handleNavigate() {
    setOpenMobile(false);
  }

  return (
    <Sidebar
      collapsible="icon"
      className="border-r border-sidebar-border font-editorial-sans"
    >
      <SidebarHeader className="px-3.5 pb-2 pt-5 group-data-[collapsible=icon]:px-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              render={<Link href="/dashboard" onClick={handleNavigate} />}
              tooltip="Brief-it"
              className="h-9 px-1.5 hover:bg-transparent active:bg-transparent"
            >
              <ColophonMark className="size-[26px] shrink-0" />
              <span className="font-serif text-[22px] leading-none tracking-[-0.01em] text-sidebar-foreground">
                Brief-it
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="px-1.5">
        <SidebarGroup className="py-1.5">
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              <SidebarMenuItem>
                <SidebarMenuButton
                  render={<Link href="/dashboard" onClick={handleNavigate} />}
                  isActive={pathname === "/dashboard"}
                  tooltip="Today"
                  className={navButtonClasses}
                >
                  <Sun
                    className={cn(
                      "size-4 shrink-0",
                      pathname === "/dashboard"
                        ? "text-primary"
                        : "text-muted-foreground",
                    )}
                    aria-hidden="true"
                  />
                  <span>Today</span>
                </SidebarMenuButton>
              </SidebarMenuItem>

              <SidebarMenuItem>
                <SidebarMenuButton
                  render={
                    <Link href="/briefings/new" onClick={handleNavigate} />
                  }
                  isActive={pathname === "/briefings/new"}
                  tooltip="New briefing"
                  className={navButtonClasses}
                >
                  <Plus
                    className={cn(
                      "size-4 shrink-0",
                      pathname === "/briefings/new"
                        ? "text-primary"
                        : "text-muted-foreground",
                    )}
                    aria-hidden="true"
                  />
                  <span>New briefing</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {briefings.length > 0 ? (
          <>
            <SidebarSeparator className="mx-3 my-1.5 bg-sidebar-border" />
            <SidebarGroup className="py-1.5">
              <SidebarGroupLabel className="px-2.5 text-[11px] font-medium tracking-wider text-muted-foreground/80 uppercase">
                Briefings
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu className="gap-0.5">
                  {briefings.map((briefing) => {
                    const isCurrent =
                      pathname === `/briefings/${briefing.id}` ||
                      pathname === `/briefings/${briefing.id}/edit` ||
                      (pathname.startsWith("/episodes/") &&
                        activeBriefingId === briefing.id);

                    return (
                      <SidebarMenuItem key={briefing.id}>
                        <SidebarMenuButton
                          render={
                            <Link
                              href={`/briefings/${briefing.id}`}
                              onClick={handleNavigate}
                            />
                          }
                          isActive={isCurrent}
                          tooltip={briefing.title}
                          className={cn(
                            "h-[34px] rounded-md px-2.5 text-[14px] transition-colors hover:bg-sidebar-accent/70 data-active:border data-active:border-sidebar-border data-active:bg-sidebar-accent data-active:font-medium data-active:text-sidebar-foreground data-active:shadow-none",
                            briefing.isPaused && !isCurrent
                              ? "text-muted-foreground/80"
                              : "text-sidebar-foreground",
                          )}
                        >
                          <BriefingSwatch
                            theme={briefing.coverTheme}
                            muted={briefing.isPaused}
                          />
                          <span className="truncate">{briefing.title}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        ) : null}
      </SidebarContent>

      <SidebarSeparator className="mx-3 bg-sidebar-border" />

      <SidebarFooter className="gap-2.5 p-3.5">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <Avatar size="sm" className="size-8 shrink-0">
            {user.image ? (
              <AvatarImage
                src={user.image}
                alt={user.name}
                referrerPolicy="no-referrer"
              />
            ) : null}
            <AvatarFallback className="bg-primary text-[12px] font-semibold text-primary-foreground">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
            <p className="truncate text-[13.5px] font-medium text-sidebar-foreground">
              {user.name}
            </p>
            <p className="truncate text-[11.5px] text-muted-foreground">
              {user.email}
            </p>
          </div>
        </div>
        <div className="group-data-[collapsible=icon]:hidden">
          <SignOutButton />
        </div>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
