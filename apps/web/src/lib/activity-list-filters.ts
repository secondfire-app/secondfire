import type { RunActivityRow } from "@secondfire/contracts";
import type { ActivityListFilters } from "@secondfire/core/activity-filters";
import {
  filterActivityRuns as filterRuns,
  runMatchesActivityFilters as matchesFilters,
} from "@secondfire/core/activity-filters";
import { activityPreview } from "@secondfire/i18n/activity";

export type { ActivityListFilters, ActivityStatusFilter } from "@secondfire/core/activity-filters";
export {
  activityFiltersActive,
  clearActivityFilterField,
  emptyActivityFilters,
} from "@secondfire/core/activity-filters";

export function runMatchesActivityFilters(run: RunActivityRow, filters: ActivityListFilters) {
  return matchesFilters(run, filters, activityPreview);
}

export function filterActivityRuns(runs: RunActivityRow[], filters: ActivityListFilters) {
  return filterRuns(runs, filters, activityPreview);
}
