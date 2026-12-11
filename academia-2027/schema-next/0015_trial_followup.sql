ALTER TABLE trial_classes ADD COLUMN followup_status TEXT NOT NULL DEFAULT 'pending' CHECK(followup_status IN ('pending','enrolled','not_interested'));
