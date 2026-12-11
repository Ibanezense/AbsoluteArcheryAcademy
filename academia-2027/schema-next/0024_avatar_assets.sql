CREATE TABLE student_avatar_assets (
 student_id TEXT PRIMARY KEY NOT NULL REFERENCES students(id),
 content_type TEXT NOT NULL,
 text_length INTEGER NOT NULL CHECK(text_length>0),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 chunk_count INTEGER NOT NULL CHECK(chunk_count>0)
);
CREATE TABLE student_avatar_chunks (
 student_id TEXT NOT NULL REFERENCES student_avatar_assets(student_id),
 chunk_index INTEGER NOT NULL CHECK(chunk_index>=0),
 content TEXT NOT NULL CHECK(length(content)>0 AND length(content)<=64000),
 PRIMARY KEY(student_id,chunk_index)
);
