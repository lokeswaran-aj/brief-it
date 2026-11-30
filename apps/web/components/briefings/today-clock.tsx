"use client";

import { useSyncExternalStore } from "react";

const subscribeNoop = () => () => {};

function getLocalGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) {
    return "Good morning";
  }
  if (hour < 17) {
    return "Good afternoon";
  }
  return "Good evening";
}

function getLocalDateLabel(): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());
}

export function LocalGreeting() {
  const greeting = useSyncExternalStore(
    subscribeNoop,
    getLocalGreeting,
    () => "Welcome",
  );
  return <>{greeting}</>;
}

export function LocalTodayDate() {
  const dateLabel = useSyncExternalStore(
    subscribeNoop,
    getLocalDateLabel,
    () => "",
  );
  return (
    <span className="text-[14px] leading-[1.2] text-muted-foreground">
      {dateLabel}
    </span>
  );
}
