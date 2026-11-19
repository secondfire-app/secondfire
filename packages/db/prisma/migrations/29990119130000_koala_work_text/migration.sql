-- Schema only. The operator previews and runs existing-content encryption separately.
BEGIN;
ALTER TABLE koala_checks ADD COLUMN "ruleRemembered" boolean, ADD COLUMN "ruleTimezone" text;
ALTER TABLE koala_checks DROP CONSTRAINT "koala_checks_situation_check",
  ADD CONSTRAINT "koala_checks_situation_check" CHECK (char_length(btrim("situation")) BETWEEN 1 AND 2000
    OR ("situation" ~ '^rkz1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$' AND octet_length("situation") <= 12150));
ALTER TABLE koala_checks DROP CONSTRAINT "koala_checks_expectedRule_check",
  ADD CONSTRAINT "koala_checks_expectedRule_check" CHECK (char_length(btrim("expectedRule")) BETWEEN 1 AND 1000
    OR ("expectedRule" ~ '^rkz1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$' AND octet_length("expectedRule") <= 6150));
ALTER TABLE koala_check_results DROP CONSTRAINT "koala_check_results_reason_check",
  ADD CONSTRAINT "koala_check_results_reason_check" CHECK (char_length("reason") BETWEEN 0 AND 500
    OR ("reason" ~ '^rkz1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$' AND octet_length("reason") <= 3150));
ALTER TABLE koala_check_results DROP CONSTRAINT "koala_check_results_response_check",
  ADD CONSTRAINT "koala_check_results_response_check" CHECK (char_length("response") BETWEEN 0 AND 8000
    OR ("response" ~ '^rkz1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$' AND octet_length("response") <= 48150));
ALTER TABLE koala_consultant_comments DROP CONSTRAINT "koala_consultant_comments_text_check",
  ADD CONSTRAINT "koala_consultant_comments_text_check" CHECK (char_length("text") BETWEEN 1 AND 4000
    OR ("text" ~ '^rkz1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$' AND octet_length("text") <= 24150));
ALTER TABLE koala_chats DROP CONSTRAINT "koala_chats_title_check",
  ADD CONSTRAINT "koala_chats_title_check" CHECK (char_length("title") BETWEEN 0 AND 160
    OR ("title" ~ '^rkz1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$' AND octet_length("title") <= 1110));
COMMIT;
