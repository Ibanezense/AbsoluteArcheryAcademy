CREATE TABLE student_allowed_locations(student_id TEXT NOT NULL REFERENCES students(id),location_id TEXT NOT NULL REFERENCES locations(id),PRIMARY KEY(student_id,location_id));
CREATE TRIGGER booking_location_permission BEFORE INSERT ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM student_allowed_locations a JOIN class_sessions s ON s.location_id=a.location_id WHERE a.student_id=NEW.student_id AND s.id=NEW.session_id) THEN RAISE(ABORT,'location_not_allowed') END;
END;
