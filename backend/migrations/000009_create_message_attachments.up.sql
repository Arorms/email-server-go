-- message_attachments: many-to-many link between messages and uploaded files.
-- One file can be reused across several sends, which attachments.message_id (one column,
-- always 0 in practice) could not express. The join rows cascade away with either side.
CREATE TABLE IF NOT EXISTS message_attachments
(
    message_id    bigint      NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    attachment_id bigint      NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
    created_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (message_id, attachment_id)
);

CREATE INDEX IF NOT EXISTS message_attachment_attachment_idx ON message_attachments (attachment_id);

ALTER TABLE attachments DROP COLUMN IF EXISTS message_id;
DROP INDEX IF EXISTS attachment_message_idx;