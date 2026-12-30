-- deferred
-- The previous release writes status. Require an updated writer before a hold can be offered.
ALTER TABLE external_effects
  ADD CONSTRAINT home_send_before_approval CHECK ("homeSendId" IS NULL OR status <> 'approved') NOT VALID;
