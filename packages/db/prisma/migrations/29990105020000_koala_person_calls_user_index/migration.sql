-- Koala fork: user deletion must find both read and unread calls without scanning all calls.
CREATE INDEX IF NOT EXISTS koala_person_calls_user_idx ON koala_person_calls("userId");
