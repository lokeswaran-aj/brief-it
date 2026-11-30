"use client";

import { useSyncExternalStore } from "react";

const CLOCK_REFRESH_INTERVAL_MS = 60_000;

function subscribeToLocalClock(onStoreChange: () => void): () => void {
  const intervalId = window.setInterval(
    onStoreChange,
    CLOCK_REFRESH_INTERVAL_MS,
  );

  function handleVisibilityOrFocus() {
    if (document.visibilityState === "visible") {
      onStoreChange();
    }
  }

  document.addEventListener("visibilitychange", handleVisibilityOrFocus);
  window.addEventListener("focus", handleVisibilityOrFocus);

  return () => {
    window.clearInterval(intervalId);
    document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    window.removeEventListener("focus", handleVisibilityOrFocus);
  };
}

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
    subscribeToLocalClock,
    getLocalGreeting,
    () => "Welcome",
  );
  return <>{greeting}</>;
}

export function LocalTodayDate() {
  const dateLabel = useSyncExternalStore(
    subscribeToLocalClock,
    getLocalDateLabel,
    () => "",
  );
  return (
    <span className="text-[14px] leading-[1.2] text-muted-foreground">
      {dateLabel}
    </span>
  );
}
