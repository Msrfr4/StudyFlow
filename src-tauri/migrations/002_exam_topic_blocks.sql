ALTER TABLE planned_blocks ADD COLUMN exam_topic_id TEXT REFERENCES exam_topics(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_blocks_exam_topic ON planned_blocks(exam_topic_id);
