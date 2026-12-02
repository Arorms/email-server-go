-- messages: optional fields may be absent.
-- GORM writes Go zero values explicitly, and a nil slice becomes SQL NULL.
-- Allowing NULL here keeps the API from having to send empty arrays/strings.
ALTER TABLE messages ALTER COLUMN bcc_addrs DROP NOT NULL;
ALTER TABLE messages ALTER COLUMN cc_addrs DROP NOT NULL;
ALTER TABLE messages ALTER COLUMN reply_to_addrs DROP NOT NULL;
ALTER TABLE messages ALTER COLUMN label DROP NOT NULL;