-- A login that nobody knows to have got in is no refusal, so it does not end the yes for good. Two jobs in a row of
-- them do, before the site locks the account. Purely additive: the previous release neither reads nor writes these.
-- The name leaves the brand out for the reason given in 20270313000000_pilot_work.
ALTER TABLE pilot_logins
  -- The job where the site asked for the password again. None once the login surely got in.
  ADD COLUMN doubted_by text,
  -- Of the last login: the seal of the address that the site had turned away before it, then `held` once a later job
  -- got that very page with what was kept.
  ADD COLUMN proof text;
