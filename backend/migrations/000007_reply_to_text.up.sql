-- messages: reply_to is a plain string again. Sending (resend expects string) and persistence
-- both keep text; only the receiving side joins resend's []string into it.
ALTER TABLE messages RENAME COLUMN reply_to_addrs TO reply_to;

ALTER TABLE messages ALTER COLUMN reply_to DROP DEFAULT;
ALTER TABLE messages
    ALTER COLUMN reply_to TYPE text
        USING (CASE WHEN array_length(reply_to, 1) IS NULL THEN '' ELSE array_to_string(reply_to, ', ') END);
ALTER TABLE messages ALTER COLUMN reply_to SET DEFAULT '';