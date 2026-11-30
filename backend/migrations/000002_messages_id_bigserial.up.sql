-- id 从 text 改为自增 bigint。
-- 当前表为空，直接重建列；非空表执行前请先备份。
ALTER TABLE messages DROP COLUMN id;
ALTER TABLE messages ADD COLUMN id bigserial PRIMARY KEY;
