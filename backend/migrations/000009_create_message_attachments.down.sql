ALTER TABLE attachments ADD COLUMN IF NOT EXISTS message_id bigint NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS attachment_message_idx ON attachments (message_id);
DROP TABLE IF EXISTS message_attachments;