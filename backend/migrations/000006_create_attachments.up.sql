-- attachments: uploaded files staged in MinIO; message_id is backfilled after the send succeeds (0 = not yet linked).
CREATE TABLE IF NOT EXISTS attachments
(
    id                   bigserial PRIMARY KEY,
    user_uuid            uuid        NOT NULL,
    message_id           bigint      NOT NULL DEFAULT 0,
    resend_email_id      text        NOT NULL DEFAULT '',
    resend_attachment_id text        NOT NULL DEFAULT '',
    filename             text        NOT NULL DEFAULT '',
    content_type         text        NOT NULL DEFAULT '',
    size_bytes           bigint      NOT NULL DEFAULT 0,
    checksum_sha256      text        NOT NULL DEFAULT '',
    storage_key          text        NOT NULL,
    content_id           text        NOT NULL DEFAULT '',
    created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS attachment_user_idx ON attachments (user_uuid);
CREATE INDEX IF NOT EXISTS attachment_message_idx ON attachments (message_id);