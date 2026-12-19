-- Apply once on the Channel Manager, with a dedicated login set separately.
BEGIN;
CREATE ROLE etapel_studio_reader LOGIN CONNECTION LIMIT 4;
CREATE SCHEMA etapel_studio;
CREATE VIEW etapel_studio.inbox WITH (security_barrier = true) AS
  SELECT c.id, c.visitor_name AS name, c.email, c.phone, c.language, c.status,
         c.metadata->>'page' AS page, c.metadata->>'need' AS need,
         c.metadata->>'preferredContactMethod' AS method,
         c.updated_at AS "receivedAt",
         (SELECT jsonb_agg(jsonb_build_object('role', m.role, 'content', m.content,
                                               'at', m.created_at) ORDER BY m.created_at, m.id)
          FROM public.messages m
          WHERE m.conversation_id = c.id AND m.role IN ('visitor','ai','operator')) AS messages
  FROM public.conversations c
  WHERE c.client_code = 'etapel';
GRANT USAGE ON SCHEMA etapel_studio TO etapel_studio_reader;
GRANT SELECT ON etapel_studio.inbox TO etapel_studio_reader;
COMMIT;
