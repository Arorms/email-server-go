CREATE TABLE IF NOT EXISTS messages
(
    id           text        PRIMARY KEY,
    user_id      uuid        NOT NULL,
    mailbox_type text        NOT NULL,
    label        text        NOT NULL DEFAULT '',
    received_at  timestamptz NOT NULL DEFAULT now(),
    seen         boolean     NOT NULL DEFAULT false,

    from_addr    text        NOT NULL DEFAULT '',
    to_addrs     text[]      NOT NULL DEFAULT '{}',
    subject      text        NOT NULL DEFAULT '',
    bcc_addrs    text[]      NOT NULL DEFAULT '{}',
    cc_addrs     text[]      NOT NULL DEFAULT '{}',
    reply_to     text        NOT NULL DEFAULT '',
    html_content text        NOT NULL DEFAULT '',
    text_content text        NOT NULL DEFAULT '',

    resend_id    text        NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS messages_resend_id_key ON messages (resend_id);
CREATE INDEX IF NOT EXISTS message_mailbox_received_idx ON messages (mailbox_type, received_at DESC);
CREATE INDEX IF NOT EXISTS message_user_mailbox_received_idx ON messages (user_id, mailbox_type, received_at DESC);