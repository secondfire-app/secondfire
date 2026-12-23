BEGIN;

-- Keep the four-column conflict target used by the previous release. Each browser
-- action can have several exact origins. An empty set grants no browser access.
ALTER TABLE secondfire_freefall_allow_rules
  ADD COLUMN sites text[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT secondfire_freefall_browser_sites CHECK (
    action_kind IN ('browser_act', 'browser_navigate') OR cardinality(sites) = 0
  );

-- Older workers would mistake a scoped rule for blanket permission. Keep the
-- existing forced tenant and system policies and narrow them for those clients.
CREATE POLICY secondfire_freefall_site_aware ON secondfire_freefall_allow_rules
  AS RESTRICTIVE USING (
    action_kind NOT IN ('browser_act', 'browser_navigate')
    OR current_setting('app.freefall_site_aware', true) = '1'
  ) WITH CHECK (true);

ALTER TABLE runs
  ADD COLUMN secondfire_external_read boolean NOT NULL DEFAULT false,
  ADD COLUMN secondfire_non_web_read boolean NOT NULL DEFAULT false,
  ADD COLUMN secondfire_redirect_pending boolean NOT NULL DEFAULT false;

COMMIT;
