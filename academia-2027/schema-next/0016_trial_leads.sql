CREATE TABLE trial_leads (
 id TEXT PRIMARY KEY, full_name TEXT NOT NULL CHECK(length(trim(full_name))>0),
 age INTEGER NOT NULL CHECK(age BETWEEN 1 AND 120), phone TEXT,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','discarded')),
 created_on TEXT NOT NULL
);
ALTER TABLE trial_classes ADD COLUMN lead_id TEXT REFERENCES trial_leads(id);
CREATE UNIQUE INDEX trial_lead_once ON trial_classes(lead_id) WHERE lead_id IS NOT NULL;
CREATE TRIGGER trial_lead_guard BEFORE INSERT ON trial_classes WHEN NEW.lead_id IS NOT NULL BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM trial_leads WHERE id=NEW.lead_id AND status='pending' AND full_name=NEW.full_name AND age=NEW.age) THEN RAISE(ABORT,'trial_lead_invalid') END;
END;
