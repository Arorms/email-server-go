CREATE TABLE IF NOT EXISTS users
(
    uuid           uuid PRIMARY KEY,
    username       text        NOT NULL UNIQUE,
    name           text        NOT NULL DEFAULT '',
    register_email text        NOT NULL DEFAULT '',
    email          text        NOT NULL DEFAULT '',
    registered_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email) WHERE email <> '';