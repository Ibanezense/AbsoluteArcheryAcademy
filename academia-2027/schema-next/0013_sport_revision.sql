CREATE TABLE sport_revisions(student_id TEXT PRIMARY KEY REFERENCES students(id), revision INTEGER NOT NULL CHECK(revision>=0));
INSERT INTO sport_revisions(student_id,revision) SELECT student_id,count(*) FROM sport_controls GROUP BY student_id;
CREATE TRIGGER sport_control_revision AFTER INSERT ON sport_controls BEGIN
 INSERT INTO sport_revisions(student_id,revision) VALUES (NEW.student_id,1)
 ON CONFLICT(student_id) DO UPDATE SET revision=revision+1;
END;
