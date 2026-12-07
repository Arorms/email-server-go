ALTER TABLE messages RENAME COLUMN reply_to TO reply_to_addrs;

ALTER TABLE messages ALTER COLUMN reply_to_addrs DROP DEFAULT;
ALTER TABLE messages
    ALTER COLUMN reply_to_addrs TYPE text[]
        USING (CASE WHEN reply_to_addrs = '' THEN '{}'::text[] ELSE ARRAY[reply_to_addrs] END);
ALTER TABLE messages ALTER COLUMN reply_to_addrs SET DEFAULT '{}';