import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "./lib/errors.ts";

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  reload: () => Promise<void>;
}

/** Loads something, and loads it again every `everyMs` while the page is visible. */
export function useLoaded<T>(load: () => Promise<T>, deps: unknown[], everyMs = 5000): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  // The caller lists what `load` depends on, as with useEffect.
  const run = useCallback(load, deps);

  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const next = await run();
      if (turn !== latest.current) return; // A newer load has started.
      setData(next);
      setError(null);
    } catch (problem) {
      if (turn === latest.current) setError(messageOf(problem));
    }
  }, [run]);

  useEffect(() => {
    void reload();
    const timer = setInterval(() => {
      if (document.visibilityState !== "hidden") void reload();
    }, everyMs);
    return () => {
      clearInterval(timer);
      latest.current++;
    };
  }, [reload, everyMs]);

  return { data, error, reload };
}

export interface Action {
  /** What is running now, or null. */
  busy: string | null;
  error: string | null;
  done: string | null;
  run: (label: string, work: () => Promise<string | void>) => Promise<boolean>;
}

/** Runs one thing at a time and keeps its outcome for the page to show. */
export function useAction(): Action {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const running = useRef(false);

  const run = useCallback(async (label: string, work: () => Promise<string | void>) => {
    if (running.current) return false;
    running.current = true;
    setBusy(label);
    setError(null);
    setDone(null);
    try {
      setDone((await work()) ?? null);
      return true;
    } catch (problem) {
      setError(messageOf(problem));
      return false;
    } finally {
      running.current = false;
      setBusy(null);
    }
  }, []);

  return { busy, error, done, run };
}
