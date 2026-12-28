-- A login that goes by a yes for good leaves one at a time, whichever job or computer sends it, and one that was cut
-- off counts as a doubt. Purely additive: the previous release neither reads nor writes this.
-- The name leaves the brand out for the reason given in 20270313000000_pilot_work.
ALTER TABLE pilot_logins
  -- The job that is sending the login now, from right before it leaves until what came of it is written.
  ADD COLUMN trying text;
