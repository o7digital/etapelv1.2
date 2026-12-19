-- Install once after olivia.sql. Set a separate random password at provisioning.
BEGIN;
CREATE ROLE etapel_studio_operator LOGIN CONNECTION LIMIT 4;
GRANT USAGE ON SCHEMA etapel_studio TO etapel_studio_operator;

CREATE VIEW etapel_studio.web_chats WITH (security_barrier = true) AS
  SELECT i.id, i.name, i.email, i.phone, i.language, i.status, i.page, i."receivedAt",
         c.assigned_operator_id AS advisor, i.messages,
         (SELECT left(m.content, 220) FROM public.messages m
          WHERE m.conversation_id = c.id AND m.role IN ('visitor','ai','operator')
          ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS preview
  FROM etapel_studio.inbox i JOIN public.conversations c ON c.id = i.id
  WHERE c.client_code = 'etapel' AND c.source = 'website'
    AND c.visitor_id ~ '^etapel:[0-9a-f]{24}$';
GRANT SELECT ON etapel_studio.web_chats TO etapel_studio_operator;

-- Only these transitions are possible. Lock against website writes and other
-- advisors, and recheck ownership for every message and release.
CREATE FUNCTION etapel_studio.operate(chat uuid, actor uuid, action text, body text, nonce uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  advisor text := 'studio:' || actor::text;
  current_chat record;
  note text;
BEGIN
  IF actor IS NULL OR action IS NULL OR action NOT IN ('manual','reply','ai') THEN RETURN 'invalid'; END IF;
  SELECT c.status, c.assigned_operator_id INTO current_chat
    FROM public.conversations c WHERE c.id = chat AND c.client_code = 'etapel'
    AND c.source = 'website' AND c.visitor_id ~ '^etapel:[0-9a-f]{24}$' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;

  IF action = 'manual' THEN
    IF current_chat.status = 'manual' THEN
      RETURN CASE WHEN current_chat.assigned_operator_id = advisor THEN 'ok' ELSE 'busy' END;
    END IF;
    note := 'Manual takeover enabled. AI replies are paused.';
  ELSE
    IF current_chat.status <> 'manual' OR current_chat.assigned_operator_id IS DISTINCT FROM advisor
      THEN RETURN 'busy'; END IF;
    IF action = 'reply' THEN
      IF nonce IS NULL OR body IS NULL OR length(body) > 4000 OR body !~ '[^[:space:]]' THEN RETURN 'invalid'; END IF;
      IF EXISTS (SELECT 1 FROM public.messages WHERE conversation_id = chat AND role = 'operator'
        AND metadata->>'operatorId' = advisor AND metadata->>'studioRequestId' = nonce::text)
        THEN RETURN 'ok'; END IF;
      INSERT INTO public.messages (conversation_id, role, content, metadata)
        VALUES (chat, 'operator', body, jsonb_build_object('operatorId',advisor,'studioRequestId',nonce));
      UPDATE public.conversations SET updated_at = clock_timestamp() WHERE id = chat;
      RETURN 'ok';
    END IF;
    note := 'AI replies enabled.';
  END IF;

  UPDATE public.conversations SET status = action,
    assigned_operator_id = CASE WHEN action = 'manual' THEN advisor ELSE NULL END,
    updated_at = clock_timestamp() WHERE id = chat;
  INSERT INTO public.messages (conversation_id, role, content, metadata)
    VALUES (chat, 'system', note, jsonb_build_object('operatorId',advisor));
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION etapel_studio.operate(uuid,uuid,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION etapel_studio.operate(uuid,uuid,text,text,uuid) TO etapel_studio_operator;
COMMIT;
