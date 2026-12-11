ALTER TABLE payments ADD COLUMN paid_on TEXT;
UPDATE payments SET paid_on=(SELECT processed_on FROM renewal_requests r WHERE r.id=payments.id AND r.status='approved') WHERE paid_on IS NULL;
CREATE INDEX payments_month ON payments(state,paid_on,id);
CREATE TRIGGER renewal_payment_date AFTER INSERT ON payments WHEN NEW.paid_on IS NULL BEGIN
 UPDATE payments SET paid_on=(SELECT processed_on FROM renewal_requests r WHERE r.id=NEW.id AND r.status='approved') WHERE id=NEW.id;
END;
