"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

import { ApiError, api } from "./api";

const KEY = "rippleops.currentEvent";

interface CurrentEventCtx {
  eventId: string | null;
  /** False until the remembered event has been restored and checked, so pages don't flash "no event". */
  ready: boolean;
  setEventId: (id: string | null) => void;
  /** Product currently open in a detail panel, so the assistant can use it as context. */
  productInView: string | null;
  setProductInView: (id: string | null) => void;
}

const Ctx = createContext<CurrentEventCtx>({
  eventId: null,
  ready: false,
  setEventId: () => {},
  productInView: null,
  setProductInView: () => {},
});

/** Remembers which change event the user is working on across pages. */
export function CurrentEventProvider({ children }: { children: ReactNode }) {
  const [eventId, setState] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [productInView, setProductInView] = useState<string | null>(null);

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(KEY);
    } catch {
      /* storage unavailable: stay in-memory */
    }
    if (!saved) {
      // Restoring browser-only state after hydration.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setReady(true);
      return;
    }
    // Forget an event that no longer exists (for example after Reset Demo elsewhere).
    api.event(saved)
      .then(() => setState(saved))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) {
          try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
        } else setState(saved);
      })
      .finally(() => setReady(true));
  }, []);

  const setEventId = useCallback((id: string | null) => {
    setState(id);
    try {
      if (id) window.localStorage.setItem(KEY, id);
      else window.localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }, []);

  return (
    <Ctx.Provider value={{ eventId, ready, setEventId, productInView, setProductInView }}>{children}</Ctx.Provider>
  );
}

export const useCurrentEvent = () => useContext(Ctx);
