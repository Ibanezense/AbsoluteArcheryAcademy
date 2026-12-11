-- Entorno aislado: registrar la compra y actualizar su saldo en un solo INSERT.
CREATE TRIGGER membership_purchase_guard BEFORE INSERT ON membership_purchases BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM class_accounts a JOIN plans p ON p.id=NEW.plan_id
    WHERE a.student_id=NEW.student_id AND p.active=1
      AND NEW.classes=p.classes AND NEW.duration_days=p.duration_days
      AND NEW.resulting_balance=(CASE WHEN a.expires_on IS NOT NULL AND NEW.purchased_on<=a.expires_on THEN a.balance ELSE 0 END)+p.classes
      AND NEW.resulting_expiry=date(CASE WHEN a.expires_on IS NOT NULL AND NEW.purchased_on<=a.expires_on THEN a.expires_on ELSE NEW.purchased_on END, printf('+%d days',CASE WHEN a.expires_on IS NOT NULL AND NEW.purchased_on<=a.expires_on THEN p.duration_days ELSE p.duration_days-1 END))
      AND NOT EXISTS (SELECT 1 FROM membership_purchases old WHERE old.student_id=NEW.student_id AND old.purchased_on>NEW.purchased_on)
  ) THEN RAISE(ABORT,'invalid_membership_purchase') END;
END;
CREATE TRIGGER membership_purchase_apply AFTER INSERT ON membership_purchases BEGIN
  UPDATE bookings SET status='cancelled'
    WHERE student_id=NEW.student_id AND status='reserved'
      AND (SELECT expires_on FROM class_accounts WHERE student_id=NEW.student_id)<NEW.purchased_on
      AND EXISTS (SELECT 1 FROM class_sessions s WHERE s.id=bookings.session_id AND s.session_date<NEW.purchased_on);
  UPDATE class_accounts SET balance=NEW.resulting_balance,expires_on=NEW.resulting_expiry,revision=revision+1 WHERE student_id=NEW.student_id;
END;
