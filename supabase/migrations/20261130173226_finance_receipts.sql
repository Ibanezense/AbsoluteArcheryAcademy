CREATE TABLE IF NOT EXISTS public.finance_payment_receipts (
  payment_kind text NOT NULL CHECK (payment_kind IN ('membership','intro')),
  payment_id uuid NOT NULL,
  receipt_type text NOT NULL CHECK (receipt_type IN ('boleta','factura')),
  receipt_number text NOT NULL CHECK (length(btrim(receipt_number)) BETWEEN 1 AND 80),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL,
  PRIMARY KEY (payment_kind,payment_id)
);
ALTER TABLE public.finance_payment_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_payment_receipts FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_finance_receipts()
RETURNS TABLE(payment_kind text,payment_id uuid,receipt_type text,receipt_number text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_user() THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT r.payment_kind,r.payment_id,r.receipt_type,r.receipt_number
    FROM public.finance_payment_receipts r ORDER BY r.payment_kind,r.payment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_save_finance_receipt(p_payment_kind text,p_payment_id uuid,p_receipt_type text,p_receipt_number text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_user() THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
  IF p_payment_kind IS NULL OR p_payment_kind NOT IN ('membership','intro') OR p_payment_id IS NULL THEN RAISE EXCEPTION 'Pago inválido'; END IF;
  IF p_receipt_type IS NULL OR p_receipt_type NOT IN ('boleta','factura') THEN RAISE EXCEPTION 'Selecciona boleta o factura'; END IF;
  IF p_receipt_number IS NULL OR length(btrim(p_receipt_number)) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Ingresa un número de comprobante válido'; END IF;
  IF p_payment_kind='membership' AND NOT EXISTS (SELECT 1 FROM public.student_membership_payments WHERE id=p_payment_id)
    OR p_payment_kind='intro' AND NOT EXISTS (SELECT 1 FROM public.intro_payments WHERE id=p_payment_id) THEN
    RAISE EXCEPTION 'Pago no encontrado';
  END IF;
  INSERT INTO public.finance_payment_receipts(payment_kind,payment_id,receipt_type,receipt_number,updated_by)
  VALUES(p_payment_kind,p_payment_id,p_receipt_type,btrim(p_receipt_number),auth.uid())
  ON CONFLICT(payment_kind,payment_id) DO UPDATE SET receipt_type=excluded.receipt_type,
    receipt_number=excluded.receipt_number,updated_at=now(),updated_by=excluded.updated_by;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_finance_receipts(), public.admin_save_finance_receipt(text,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_list_finance_receipts(), public.admin_save_finance_receipt(text,uuid,text,text) TO authenticated,service_role;
