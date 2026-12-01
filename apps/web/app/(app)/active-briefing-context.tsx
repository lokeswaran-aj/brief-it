"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

interface ActiveBriefingContextValue {
  activeBriefingId: string | null;
  setActiveBriefingId: (id: string | null) => void;
}

const ActiveBriefingContext = createContext<ActiveBriefingContextValue>({
  activeBriefingId: null,
  setActiveBriefingId: () => {},
});

export function ActiveBriefingProvider({ children }: { children: ReactNode }) {
  const [activeBriefingId, setActiveBriefingId] = useState<string | null>(null);
  const value = useMemo(
    () => ({ activeBriefingId, setActiveBriefingId }),
    [activeBriefingId],
  );

  return (
    <ActiveBriefingContext.Provider value={value}>
      {children}
    </ActiveBriefingContext.Provider>
  );
}

export function useActiveBriefingId(): string | null {
  return useContext(ActiveBriefingContext).activeBriefingId;
}

export function ActiveBriefingSync({ briefingId }: { briefingId: string }) {
  const { setActiveBriefingId } = useContext(ActiveBriefingContext);

  useEffect(() => {
    setActiveBriefingId(briefingId);
    return () => {
      setActiveBriefingId(null);
    };
  }, [briefingId, setActiveBriefingId]);

  return null;
}
