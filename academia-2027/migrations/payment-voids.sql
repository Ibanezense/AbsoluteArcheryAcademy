CREATE TABLE payment_voids (
 payment_id TEXT PRIMARY KEY, actor TEXT NOT NULL, reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 180),
 amount_cents INTEGER NOT NULL CHECK(amount_cents>0), voided_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 purchase_id TEXT, original TEXT
);
CREATE TABLE purchase_before_activation (
 purchase_id TEXT PRIMARY KEY, prior_expiry TEXT, prior_balance INTEGER NOT NULL, lots TEXT NOT NULL
);
CREATE TRIGGER snapshot_before_activation BEFORE INSERT ON membership_purchases BEGIN
 INSERT INTO purchase_before_activation
 SELECT NEW.id,expires_on,balance,(SELECT json_group_object(lot_no,effective_until)
 FROM membership_credit_lots WHERE student_id=NEW.student_id AND used<granted)
 FROM class_accounts WHERE student_id=NEW.student_id;
END;
CREATE TRIGGER void_trial_payment AFTER INSERT ON payment_voids WHEN substr(NEW.payment_id,1,6)='trial:' BEGIN
 UPDATE payment_voids SET original=(SELECT json_object('name',full_name,'day',paid_on,'method',method,'session',session_id)
 FROM trial_classes WHERE id=substr(NEW.payment_id,7)) WHERE payment_id=NEW.payment_id;
 UPDATE trial_classes SET amount_cents=0 WHERE id=substr(NEW.payment_id,7) AND amount_cents=NEW.amount_cents AND receipt_type IS NULL;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'void_invalid') END;
END;
CREATE TRIGGER void_membership_payment AFTER INSERT ON payment_voids WHEN substr(NEW.payment_id,1,6)<>'trial:' BEGIN
 UPDATE payments SET state='rejected' WHERE id=NEW.payment_id AND state='confirmed' AND receipt_type IS NULL AND amount_cents=NEW.amount_cents;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'void_invalid') END;
 UPDATE payment_voids SET purchase_id=coalesce((SELECT sale_id FROM admin_membership_sale_payments WHERE id=NEW.payment_id),NEW.payment_id)
 WHERE payment_id=NEW.payment_id;
 UPDATE payment_voids SET original=json_object('sale',(SELECT json_object('plan',plan_name,'from',starts_on,'until',expires_on,'price',price_cents,'discount',discount_cents,'classes',classes) FROM admin_membership_sales WHERE id=payment_voids.purchase_id),
 'lot',(SELECT code FROM membership_credit_lots WHERE membership_credit_lots.purchase_id=payment_voids.purchase_id),
 'plan',(SELECT plan_name_snapshot FROM membership_purchases WHERE id=payment_voids.purchase_id))
 WHERE payment_id=NEW.payment_id;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM admin_membership_sale_payments WHERE id=NEW.payment_id)
 AND NOT EXISTS(SELECT 1 FROM membership_purchases WHERE id=NEW.payment_id) THEN RAISE(ABORT,'void_invalid') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM membership_credit_lots WHERE purchase_id=(SELECT purchase_id FROM payment_voids WHERE payment_id=NEW.payment_id) AND used>0)
 THEN RAISE(ABORT,'void_used') END;
 DELETE FROM admin_membership_sale_payments WHERE id=NEW.payment_id;
 UPDATE admin_membership_sales SET received_cents=received_cents-NEW.amount_cents,
 funded_on=(SELECT min(paid_on) FROM admin_membership_sale_payments WHERE sale_id=admin_membership_sales.id)
 WHERE id=(SELECT purchase_id FROM payment_voids WHERE payment_id=NEW.payment_id);
 UPDATE payment_voids SET original=json_set(original,'$.saleId',purchase_id),purchase_id=NULL WHERE payment_id=NEW.payment_id AND EXISTS(SELECT 1 FROM admin_membership_sales WHERE id=payment_voids.purchase_id AND received_cents>0);
 SELECT CASE WHEN EXISTS(SELECT 1 FROM membership_purchases p JOIN payment_voids v ON v.purchase_id=p.id WHERE v.payment_id=NEW.payment_id
 AND NOT EXISTS(SELECT 1 FROM membership_credit_lots l JOIN class_accounts a ON a.student_id=l.student_id JOIN purchase_before_activation h ON h.purchase_id=p.id
 WHERE l.purchase_id=p.id AND l.used=0 AND a.expires_on=p.resulting_expiry AND a.balance=p.resulting_balance
 AND NOT EXISTS(SELECT 1 FROM membership_credit_lots later WHERE later.student_id=p.student_id AND later.lot_no>l.lot_no)
 AND NOT EXISTS(SELECT 1 FROM bookings WHERE student_id=p.student_id AND status='reserved')
 AND NOT EXISTS(SELECT 1 FROM booking_membership_lots WHERE lot_no=l.lot_no)))
 THEN RAISE(ABORT,'void_dependencies') END;
 UPDATE membership_credit_lots SET effective_until=(SELECT json_extract(lots,'$."'||lot_no||'"') FROM purchase_before_activation WHERE purchase_id=(SELECT purchase_id FROM payment_voids WHERE payment_id=NEW.payment_id))
 WHERE lot_no IN (SELECT CAST(j.key AS INTEGER) FROM purchase_before_activation h,json_each(h.lots) j WHERE h.purchase_id=(SELECT purchase_id FROM payment_voids WHERE payment_id=NEW.payment_id));
 UPDATE class_accounts SET (expires_on,balance)=(SELECT prior_expiry,prior_balance FROM purchase_before_activation WHERE purchase_id=(SELECT purchase_id FROM payment_voids WHERE payment_id=NEW.payment_id)),revision=revision+1
 WHERE student_id=(SELECT student_id FROM membership_purchases WHERE id=(SELECT purchase_id FROM payment_voids WHERE payment_id=NEW.payment_id));
 DELETE FROM membership_credit_lots WHERE purchase_id=(SELECT purchase_id FROM payment_voids WHERE payment_id=NEW.payment_id);
 DELETE FROM membership_purchases WHERE id=(SELECT purchase_id FROM payment_voids WHERE payment_id=NEW.payment_id);
 DELETE FROM renewal_requests WHERE id=NEW.payment_id AND status='approved';
 DELETE FROM admin_membership_sales WHERE id=(SELECT purchase_id FROM payment_voids WHERE payment_id=NEW.payment_id) AND received_cents=0;
END;
