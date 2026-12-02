-- messages: restore NOT NULL on optional fields.
UPDATE messages SET bcc_addrs = '{}' WHERE bcc_addrs IS NULL;
UPDATE messages SET cc_addrs = '{}' WHERE cc_addrs IS NULL;
UPDATE messages SET reply_to_addrs = '{}' WHERE reply_to_addrs IS NULL;
UPDATE messages SET label = '' WHERE label IS NULL;

ALTER TABLE messages ALTER COLUMN bcc_addrs SET NOT NULL;
ALTER TABLE messages ALTER COLUMN cc_addrs SET NOT NULL;
ALTER TABLE messages ALTER COLUMN reply_to_addrs SET NOT NULL;
ALTER TABLE messages ALTER COLUMN label SET NOT NULL;