-- messages: split the sender display name out of the address.
-- Existing rows keep from_addr (which may still contain an encoded header from older sends)
-- and are displayed through the from_addr fallback because from_name defaults to ''.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS from_name text NOT NULL DEFAULT '';
