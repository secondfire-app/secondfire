CREATE OR REPLACE FUNCTION koala_johnny_latest_status(kind text, chat text)
RETURNS TABLE ("createdAt" timestamptz, "deliveredAt" timestamptz, note text, "noteAt" timestamptz,
  "closedAt" timestamptz, "bridgeUntil" timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.created_at, c.delivered_at, c.note, c.note_at, c.closed_at,
    (SELECT max(p.expires_at) FROM public.koala_johnny_connections p WHERE p.space_id = c.space_id)
  FROM public.koala_johnny_cases c
  WHERE c.space_id = public.koala_pilot_actor_space()
    AND public.koala_johnny_chat_reader($1, $2)
    AND CASE WHEN $1 = 'room' THEN c.room_id::text ELSE c.thread_id END = $2
  ORDER BY c.created_at DESC, c.id DESC LIMIT 1
$$;
