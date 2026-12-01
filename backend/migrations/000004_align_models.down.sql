-- messages: restore single-recipient uniqueness.
DROP INDEX IF EXISTS messages_resend_user_key;

-- Keep one row per resend_id before restoring the old unique index.
DELETE FROM messages a
USING messages b
WHERE a.resend_id = b.resend_id
  AND a.id > b.id;

CREATE UNIQUE INDEX IF NOT EXISTS messages_resend_id_key ON messages (resend_id);

-- messages: restore the single string reply_to column.
ALTER TABLE messages ALTER COLUMN reply_to_addrs DROP DEFAULT;
ALTER TABLE messages
    ALTER COLUMN reply_to_addrs TYPE text
        USING COALESCE(array_to_string(reply_to_addrs, ', '), '');
ALTER TABLE messages ALTER COLUMN reply_to_addrs SET DEFAULT '';
ALTER TABLE messages RENAME COLUMN reply_to_addrs TO reply_to;

-- messages: restore user_id.
ALTER TABLE messages RENAME COLUMN user_uuid TO user_id;