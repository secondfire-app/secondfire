import { collections as original } from "../content.config";

// Astro checks both sites together. Keep the guide types without reading pages or fetching releases.
export const collections = {
  docs: { ...original.docs, loader: async () => [] },
  changelog: { ...original.changelog, loader: async () => [] },
};
