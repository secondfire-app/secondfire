import type { ComponentProps } from "react";
import { useCallback } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { MemorySheetStep } from "./MemoryPage";
import { MemoryPage } from "./MemoryPage";

const SHEET_PARAM = "sheet";
type OpenedState = { koalaSheetOpened?: boolean } | null;

/**
 * Memory with the open sheet in the address (`/app/memory?sheet=…`). Opening a sheet from the list
 * adds a history step, so the browser's Back returns to the list instead of leaving Memory; the
 * page's own "Sheets" arrow takes the same step back.
 */
export function MemoryRoutePage(
  props: Omit<ComponentProps<typeof MemoryPage>, "sheetPath" | "onSheetPath">,
) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const opened = (location.state as OpenedState)?.koalaSheetOpened === true;
  const onSheetPath = useCallback(
    (path: string | null, step: MemorySheetStep) => {
      // Only a sheet this page opened has a step behind it to go back to.
      if (step === "back" && opened) {
        navigate(-1);
        return;
      }
      const next = new URLSearchParams(params);
      if (path) next.set(SHEET_PARAM, path);
      else next.delete(SHEET_PARAM);
      setParams(next, {
        replace: step !== "push",
        state: path ? { koalaSheetOpened: step === "push" || opened } : null,
      });
    },
    [navigate, opened, params, setParams],
  );
  return <MemoryPage {...props} sheetPath={params.get(SHEET_PARAM)} onSheetPath={onSheetPath} />;
}
