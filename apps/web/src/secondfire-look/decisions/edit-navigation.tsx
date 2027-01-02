import type { ContextType, ReactNode, RefObject } from "react";
import { createContext, use, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Navigator } from "react-router-dom";
import {
  UNSAFE_LocationContext as Page,
  UNSAFE_NavigationContext as Routes,
} from "react-router-dom";

type Leave = () => void;
type Ask = (leave: Leave) => void;
type Origin = { page: ContextType<typeof Page>; index: number };
export const PendingEdit = createContext<RefObject<Ask | null> | null>(null);
const KeepPage = createContext<((origin: Origin | null) => void) | null>(null);

/**
 * BrowserRouter has no data-router blocker. Keep the current route mounted until
 * the editor releases it. A popstate listener installed by the editor is too late
 * in Chromium, where the router can unmount the page before that listener runs.
 */
export function EditNavigation({ children }: { children: ReactNode }) {
  const routes = use(Routes);
  const page = use(Page);
  const pending = useRef<Ask | null>(null);
  const [origin, keep] = useState<Origin | null>(null);
  const retry = useRef<Leave | null>(null);
  const guarded = useMemo(() => {
    const next = routes.navigator;
    const run = (action: Leave) => (pending.current ? pending.current(action) : action());
    const navigator: Navigator = {
      ...next,
      push: (...args) => run(() => next.push(...args)),
      replace: (...args) => run(() => next.replace(...args)),
    };
    return { ...routes, navigator };
  }, [routes]);

  useLayoutEffect(() => {
    if (!origin || !pending.current) {
      retry.current = null;
      return;
    }
    const here = origin.page.location;
    const to = page.location;
    const delta = window.history.state?.idx - origin.index;
    if (Number.isInteger(delta) && delta !== 0) {
      // Restore the original index before asking, preserving Back and Forward.
      retry.current = () => routes.navigator.go(delta);
      routes.navigator.go(-delta);
      return;
    }
    if (to.pathname !== here.pathname || to.search !== here.search || to.hash !== here.hash) {
      // An in-page anchor can have no router index.
      retry.current = () => routes.navigator.replace(to, to.state);
      routes.navigator.replace(here, here.state);
      return;
    }
    const leave = retry.current;
    retry.current = null;
    if (leave) pending.current(leave);
  }, [origin, page, routes]);

  return (
    <KeepPage value={keep}>
      <PendingEdit value={pending}>
        <Routes value={origin ? guarded : routes}>
          <Page value={origin?.page ?? page}>{children}</Page>
        </Routes>
      </PendingEdit>
    </KeepPage>
  );
}

export function useEditGuard(changed: boolean, ask: Ask) {
  const pending = use(PendingEdit);
  const keep = use(KeepPage);
  const page = use(Page);
  useLayoutEffect(() => {
    if (!changed || !pending || !keep) return;
    const block: Ask = (leave) =>
      ask(() => {
        if (pending.current !== block) return;
        pending.current = null;
        keep(null);
        leave();
      });
    pending.current = block;
    keep({ page, index: window.history.state?.idx });
    return () => {
      if (pending.current === block) {
        pending.current = null;
        keep(null);
      }
    };
  }, [ask, changed, keep, page, pending]);
}
