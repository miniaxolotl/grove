"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { useClerk } from "@clerk/nextjs";
import { WorkspaceCache } from "@/lib/workspace-cache";
import { createSessionApi } from "@/lib/dashboard-session";
import { WorkspaceNavigationState } from "./workspace-navigation-state";
import { PlaybackSpeedProvider } from "./playback-speed";

const Context = createContext<WorkspaceCache | null>(null);
export function WorkspaceCacheProvider({
  account,
  sessionId,
  children,
}: {
  account: string;
  sessionId: string;
  children: ReactNode;
}) {
  const clerk = useClerk();
  const [denied, setDenied] = useState(false);
  const [cache] = useState(
    () =>
      new WorkspaceCache(
        createSessionApi({
          getToken: (options) => clerk.session!.getToken(options),
          isCurrent: () =>
            clerk.user?.id === account && clerk.session?.id === sessionId,
        }),
        () => setDenied(true),
      ),
  );
  useEffect(() => {
    cache.start(account);
    return () => cache.dispose();
  }, [cache, account]);
  if (denied)
    return (
      <main id="main" className="app-opening">
        <p role="alert">Your session has ended.</p>
        <a href="/app">Sign in again</a>
      </main>
    );
  return (
    <Context.Provider value={cache}>
      <QueryClientProvider client={cache.client}>
        <WorkspaceNavigationState key={account} account={account}>
          <PlaybackSpeedProvider>{children}</PlaybackSpeedProvider>
        </WorkspaceNavigationState>
      </QueryClientProvider>
    </Context.Provider>
  );
}
export function useWorkspaceCache() {
  const cache = useContext(Context);
  if (!cache)
    throw new Error("Workspace queries need an authenticated cache provider");
  return cache;
}
/** Public Markdown must never require or manufacture a private query owner. */
export const useOptionalWorkspaceCache = () => useContext(Context);
export const useWorkspaceApi = () => useWorkspaceCache().api;

export function noteListWarmup(
  cache: WorkspaceCache,
  status: "active" | "archived",
) {
  const warm = () => {
    if (
      (navigator as Navigator & { connection?: { saveData?: boolean } })
        .connection?.saveData
    )
      return;
    // Only warm the default list. Scoped notebook reads may record visits.
    const options = cache.notes({ status });
    if (cache.client.getQueryData(options.queryKey) === undefined)
      void cache.client.prefetchInfiniteQuery(options);
  };
  return {
    onFocus: warm,
    onPointerEnter: (event: PointerEvent<HTMLAnchorElement>) => {
      if (event.pointerType === "mouse") warm();
    },
  };
}
