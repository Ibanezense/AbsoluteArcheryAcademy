CREATE TABLE renewal_requests (
 id TEXT PRIMARY KEY NOT NULL, student_id TEXT NOT NULL REFERENCES students(id), plan_id TEXT NOT NULL REFERENCES plans(id),
 plan_name TEXT NOT NULL, classes INTEGER NOT NULL, duration_days INTEGER NOT NULL, price_cents INTEGER NOT NULL,
 requested_on TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 processed_on TEXT, payment_method TEXT
);
CREATE UNIQUE INDEX one_pending_renewal ON renewal_requests(student_id) WHERE status='pending';
CREATE TRIGGER renewal_update_guard BEFORE UPDATE ON renewal_requests BEGIN
 SELECT CASE WHEN OLD.status<>'pending' OR NEW.status NOT IN ('approved','rejected') OR NEW.id<>OLD.id OR NEW.student_id<>OLD.student_id OR NEW.plan_id<>OLD.plan_id OR NEW.plan_name<>OLD.plan_name OR NEW.classes<>OLD.classes OR NEW.duration_days<>OLD.duration_days OR NEW.price_cents<>OLD.price_cents OR NEW.requested_on<>OLD.requested_on OR NEW.processed_on IS NULL THEN RAISE(ABORT,'invalid_renewal_transition') END;
 SELECT CASE WHEN NEW.status='approved' AND (NEW.payment_method IS NULL OR length(trim(NEW.payment_method))=0 OR NOT EXISTS (SELECT 1 FROM plans p WHERE p.id=NEW.plan_id AND p.active=1 AND p.classes=NEW.classes AND p.duration_days=NEW.duration_days AND p.price_cents=NEW.price_cents)) THEN RAISE(ABORT,'renewal_plan_changed') END;
END;
CREATE TRIGGER renewal_approval AFTER UPDATE ON renewal_requests WHEN NEW.status='approved' BEGIN
 INSERT INTO membership_purchases(id,student_id,plan_id,purchased_on,classes,duration_days,resulting_expiry,resulting_balance)
 SELECT NEW.id,a.student_id,NEW.plan_id,NEW.processed_on,NEW.classes,NEW.duration_days,
 date(CASE WHEN a.expires_on IS NOT NULL AND NEW.processed_on<=a.expires_on THEN a.expires_on ELSE NEW.processed_on END,printf('+%d days',CASE WHEN a.expires_on IS NOT NULL AND NEW.processed_on<=a.expires_on THEN NEW.duration_days ELSE NEW.duration_days-1 END)),
 (CASE WHEN a.expires_on IS NOT NULL AND NEW.processed_on<=a.expires_on THEN a.balance ELSE 0 END)+NEW.classes
 FROM class_accounts a WHERE a.student_id=NEW.student_id;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'renewal_missing_account') END;
 INSERT INTO payments(id,student_id,amount_cents,method,state) VALUES (NEW.id,NEW.student_id,NEW.price_cents,NEW.payment_method,'confirmed');
END;
