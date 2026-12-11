ALTER TABLE plans ADD COLUMN revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0);
ALTER TABLE membership_purchases ADD COLUMN plan_name_snapshot TEXT;
UPDATE membership_purchases SET plan_name_snapshot=(SELECT plan_name FROM renewal_requests r WHERE r.id=membership_purchases.id) WHERE EXISTS(SELECT 1 FROM renewal_requests r WHERE r.id=membership_purchases.id);
CREATE TRIGGER membership_purchase_name_snapshot AFTER INSERT ON membership_purchases BEGIN
 UPDATE membership_purchases SET plan_name_snapshot=COALESCE((SELECT plan_name FROM renewal_requests WHERE id=NEW.id),(SELECT name FROM plans WHERE id=NEW.plan_id)) WHERE id=NEW.id;
END;
