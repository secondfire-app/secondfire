import type { ReactElement } from "react";
import { Route } from "react-router-dom";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { LookFailed } from "../frame/frame-slot";
import { HomePage } from "../look-parts";

/** Home at the app's bare address, with an open call kept over it as on every other page. */
export const homeRoute = (calls: ReactElement) => (
  <Route element={calls}>
    <Route
      path="/app"
      element={
        <ErrorBoundary fallback={<LookFailed />}>
          <HomePage />
        </ErrorBoundary>
      }
    />
  </Route>
);
