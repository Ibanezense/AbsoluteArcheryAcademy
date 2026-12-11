-- Controles deportivos y agregados actualizados una vez por registro.
CREATE TABLE sport_controls (
 id TEXT PRIMARY KEY NOT NULL, student_id TEXT NOT NULL REFERENCES students(id),
 control_date TEXT NOT NULL, location TEXT NOT NULL, distance INTEGER NOT NULL CHECK(distance BETWEEN 1 AND 100),
 bow TEXT NOT NULL CHECK(bow IN ('Recurvo','Compuesto','Tradicional')),
 arrows INTEGER NOT NULL CHECK(arrows IN (36,72)), series_json TEXT NOT NULL,
 score INTEGER NOT NULL CHECK(score BETWEEN 0 AND arrows*10), notes TEXT NOT NULL DEFAULT ''
);
CREATE INDEX sport_controls_student_date ON sport_controls(student_id,control_date DESC,id DESC);
CREATE TABLE sport_summaries (
 student_id TEXT NOT NULL REFERENCES students(id), distance INTEGER NOT NULL, bow TEXT NOT NULL, arrows INTEGER NOT NULL,
 control_count INTEGER NOT NULL, total_score INTEGER NOT NULL, best_score INTEGER NOT NULL,
 PRIMARY KEY(student_id,distance,bow,arrows)
);
CREATE TRIGGER sport_control_aggregate AFTER INSERT ON sport_controls BEGIN
 INSERT INTO sport_summaries(student_id,distance,bow,arrows,control_count,total_score,best_score)
 VALUES(NEW.student_id,NEW.distance,NEW.bow,NEW.arrows,1,NEW.score,NEW.score)
 ON CONFLICT(student_id,distance,bow,arrows) DO UPDATE SET
 control_count=control_count+1,total_score=total_score+NEW.score,best_score=max(best_score,NEW.score);
END;
CREATE TRIGGER sport_control_no_update BEFORE UPDATE ON sport_controls BEGIN SELECT RAISE(ABORT,'control_immutable'); END;
CREATE TRIGGER sport_control_no_delete BEFORE DELETE ON sport_controls BEGIN SELECT RAISE(ABORT,'control_immutable'); END;
