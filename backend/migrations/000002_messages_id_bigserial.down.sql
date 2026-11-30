-- 回滚为 text 主键；仅适用于空表。
ALTER TABLE messages DROP COLUMN id;
ALTER TABLE messages ADD COLUMN id text PRIMARY KEY;
