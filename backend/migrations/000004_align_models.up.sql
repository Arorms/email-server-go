-- messages: align column names with model.Message.
ALTER TABLE messages RENAME COLUMN user_id TO user_uuid;
ALTER TABLE messages RENAME COLUMN reply_to TO reply_to_addrs;

-- messages: reply_to is a single text in the old schema, model.Message.ReplyTo is a text array.
ALTER TABLE messages ALTER COLUMN reply_to_addrs DROP DEFAULT;
ALTER TABLE messages
    ALTER COLUMN reply_to_addrs TYPE text[]
        USING (CASE WHEN reply_to_addrs = '' THEN '{}'::text[] ELSE ARRAY[reply_to_addrs] END);
ALTER TABLE messages ALTER COLUMN reply_to_addrs SET DEFAULT '{}';

-- messages: one received email now produces one row per recipient,
-- so resend_id alone is no longer unique.
DROP INDEX IF EXISTS messages_resend_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS messages_resend_user_key ON messages (resend_id, user_uuid);