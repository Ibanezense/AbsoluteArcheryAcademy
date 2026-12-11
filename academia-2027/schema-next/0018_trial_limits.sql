ALTER TABLE location_equipment_limits ADD COLUMN trial_limit INTEGER CHECK(trial_limit IS NULL OR trial_limit>=0);
CREATE TRIGGER trial_session_limit BEFORE INSERT ON trial_classes BEGIN
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM class_sessions s JOIN location_equipment_limits e ON e.location_id=s.location_id
  WHERE s.id=NEW.session_id AND e.trial_limit IS NOT NULL AND
   (SELECT count(*) FROM trial_classes t WHERE t.session_id=NEW.session_id AND t.status IN ('reserved','attended'))>=e.trial_limit
 ) THEN RAISE(ABORT,'trial_limit_reached') END;
END;
