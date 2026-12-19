CREATE ROLE shiyu_app NOLOGIN NOBYPASSRLS;
GRANT shiyu_app TO CURRENT_USER;
CREATE SCHEMA shiyu;
REVOKE ALL ON SCHEMA shiyu FROM PUBLIC;
GRANT USAGE ON SCHEMA shiyu TO shiyu_app;
CREATE TABLE shiyu.conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL,
 name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
 messages jsonb NOT NULL CHECK (jsonb_typeof(messages) = 'array'),
 message_count integer NOT NULL CHECK (message_count BETWEEN 1 AND 50000),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (jsonb_array_length(messages) = message_count)
);
CREATE INDEX conversations_user_created ON shiyu.conversations(user_id,created_at DESC);
ALTER TABLE shiyu.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE shiyu.conversations FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON shiyu.conversations TO shiyu_app;
CREATE POLICY own_conversations ON shiyu.conversations FOR ALL TO shiyu_app
 USING (user_id = NULLIF(current_setting('shiyu.user_id', true),'')::uuid)
 WITH CHECK (user_id = NULLIF(current_setting('shiyu.user_id', true),'')::uuid);
