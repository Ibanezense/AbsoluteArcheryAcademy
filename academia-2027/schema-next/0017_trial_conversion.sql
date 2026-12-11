CREATE TABLE trial_conversions (
 trial_id TEXT PRIMARY KEY REFERENCES trial_classes(id),
 student_id TEXT NOT NULL UNIQUE REFERENCES students(id),
 converted_on TEXT NOT NULL
);
CREATE TRIGGER trial_conversion_guard BEFORE INSERT ON trial_conversions BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM trial_classes WHERE id=NEW.trial_id AND status='attended') THEN RAISE(ABORT,'trial_not_attended') END;
END;
CREATE TRIGGER trial_conversion_finish AFTER INSERT ON trial_conversions BEGIN
 UPDATE trial_classes SET followup_status='enrolled' WHERE id=NEW.trial_id;
END;
