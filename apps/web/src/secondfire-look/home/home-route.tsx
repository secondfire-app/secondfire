import { Route } from "react-router-dom";
import { CallLayout } from "../../components/call/CallLayout";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { LookFailed } from "../frame/frame-slot";
import { HomePage } from "../look-parts";

/** Home at the app's bare address, with an open call kept over it as on every other page. */
export const homeRoute = (
  <Route element={<CallLayout />}>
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
