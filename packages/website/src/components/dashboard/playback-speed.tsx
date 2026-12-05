"use client";

import { createContext, useState, type ReactNode } from "react";

export const PlaybackSpeed = createContext<
  readonly [number, (rate: number) => void] | null
>(null);

/** A reload or a change of workspace session starts a new listening visit. */
export function PlaybackSpeedProvider({ children }: { children: ReactNode }) {
  const speed = useState(1);
  return (
    <PlaybackSpeed.Provider value={speed}>{children}</PlaybackSpeed.Provider>
  );
}
