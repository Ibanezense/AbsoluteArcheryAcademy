BEGIN;

CREATE OR REPLACE FUNCTION public.book_session_multisite(p_session uuid, p_student_id uuid DEFAULT NULL::uuid)
 RETURNS bookings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_student_id uuid;
  v_student public.students;
  v_session public.sessions;
  v_location public.academy_locations;
  v_membership public.student_memberships;
  v_membership_id uuid;
  v_booking public.bookings;
  v_availability jsonb;
  v_session_date date;
  v_credit_kind text;
  v_recovery_id uuid;
  v_session_cutoff timestamptz;
BEGIN
  IF v_actor_id IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  v_student_id := public.resolve_accessible_student_id(p_student_id);
  PERFORM public.sync_student_membership_operational_status(v_student_id);

  SELECT * INTO v_student FROM public.students WHERE id = v_student_id;
  IF v_student.id IS NULL THEN RAISE EXCEPTION 'Alumno no encontrado'; END IF;
  IF COALESCE(v_student.operational_status, 'active') IN
    ('inactive', 'paused', 'retired', 'withdrawn', 'blocked', 'suspended')
  THEN RAISE EXCEPTION 'El alumno no esta activo para reservar'; END IF;
  IF v_student.current_distance_m IS NULL THEN
    RAISE EXCEPTION 'El alumno no tiene distancia configurada';
  END IF;

  SELECT * INTO v_session FROM public.sessions WHERE id = p_session FOR UPDATE;
  IF v_session.id IS NULL OR v_session.status <> 'scheduled' THEN
    RAISE EXCEPTION 'La sesion no esta disponible';
  END IF;
  SELECT * INTO v_location FROM public.academy_locations WHERE id = v_session.location_id;
  IF NOT (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('admin', 'superadmin'))) AND v_student.home_location_id IS NULL AND NOT v_student.both_locations THEN
    RAISE EXCEPTION 'Tu sede no está asignada. Contacta a la academia para poder reservar';
  END IF;
  IF NOT (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('admin', 'superadmin'))) AND NOT public.student_location_allowed(v_student_id, v_session.location_id) THEN
    RAISE EXCEPTION 'Solo puedes reservar en la sede asignada a tu cuenta';
  END IF;
  IF v_session.start_at <= now() THEN RAISE EXCEPTION 'No puedes reservar una clase pasada'; END IF;

  v_session_date := (v_session.start_at AT TIME ZONE 'America/Lima')::date;
  v_session_cutoff := v_session.start_at - interval '2 hours';
  IF now() >= v_session_cutoff THEN
    RAISE EXCEPTION 'Las reservas para este turno se cerraron 2 horas antes de su inicio';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.session_id = p_session AND b.student_id = v_student_id AND b.status = 'reserved'
  ) THEN RAISE EXCEPTION 'El alumno ya reservo esta sesion'; END IF;

  SELECT candidate.membership_id, candidate.credit_kind, candidate.recovery_id
  INTO v_membership_id, v_credit_kind, v_recovery_id
  FROM (
    SELECT
      sm.id AS membership_id,
      CASE
        WHEN (
          sm.classes_remaining > commitments.normal_commitments
        ) THEN 'normal'
        ELSE 'recovery'
      END AS credit_kind,
      recovery.first_recovery_id AS recovery_id,
      sm.start_date,
      sm.created_at,
      sm.id
    FROM public.student_memberships sm
    CROSS JOIN LATERAL (
      SELECT
        COALESCE(SUM(mrc.classes_remaining), 0)::integer AS total_recovery_remaining,
        (
          SELECT candidate_credit.id
          FROM public.membership_recovery_credits candidate_credit
          WHERE candidate_credit.student_membership_id = sm.id
            AND candidate_credit.classes_remaining > (
              SELECT COUNT(*)::integer
              FROM public.bookings committed_booking
              WHERE committed_booking.recovery_credit_id = candidate_credit.id
                AND (
                  committed_booking.status = 'reserved'
                  OR EXISTS (
                    SELECT 1 FROM public.booking_cancellations committed_cancellation
                    WHERE committed_cancellation.booking_id = committed_booking.id
                      AND committed_cancellation.review_status = 'pending'
                  )
                )
            )
          ORDER BY candidate_credit.created_at, candidate_credit.id
          LIMIT 1
        ) AS first_recovery_id
      FROM public.membership_recovery_credits mrc
      WHERE mrc.student_membership_id = sm.id
    ) recovery
    CROSS JOIN LATERAL (
      SELECT
        COUNT(*) FILTER (WHERE b.credit_kind = 'normal')::integer AS normal_commitments,
        COUNT(*) FILTER (WHERE b.credit_kind = 'recovery')::integer AS recovery_commitments
      FROM public.bookings b
      WHERE b.active_membership_id = sm.id
        AND (
          b.status = 'reserved'
          OR EXISTS (
            SELECT 1 FROM public.booking_cancellations bc
            WHERE bc.booking_id = b.id AND bc.review_status = 'pending'
          )
        )
    ) commitments
    WHERE sm.student_id = v_student_id
      AND sm.status = 'active'
      AND sm.start_date <= v_session_date
      AND (sm.end_date IS NULL OR sm.end_date >= v_session_date)
      AND NOT EXISTS (
        SELECT 1 FROM public.membership_freezes mf
        WHERE mf.membership_purchase_id = sm.purchase_id
          AND mf.status <> 'cancelled'
          AND v_session_date BETWEEN mf.start_date AND mf.end_date
      )
      AND (
        (
          sm.classes_remaining > commitments.normal_commitments
        )
        OR recovery.first_recovery_id IS NOT NULL
      )
    ORDER BY sm.start_date ASC, sm.created_at ASC, sm.id ASC
    FOR UPDATE OF sm
    LIMIT 1
  ) candidate;

  IF v_membership_id IS NULL THEN
    RAISE EXCEPTION 'No tienes clases disponibles para esta fecha o no cuentas con una membresía vigente y habilitada';
  END IF;
  SELECT * INTO v_membership
  FROM public.student_memberships
  WHERE id = v_membership_id;

  v_availability := public.get_multisite_session_availability(p_session, v_student_id, false, NULL);
  IF NOT COALESCE((v_availability->>'available')::boolean, false) THEN
    RAISE EXCEPTION '%', v_availability->>'message';
  END IF;

  INSERT INTO public.bookings (
    user_id, student_id, booked_by_profile_id, active_membership_id,
    session_id, status, distance_m, group_type, bow_usage_type,
    bow_poundage, booking_source, credit_kind, recovery_credit_id,
    created_at, updated_at
  ) VALUES (
    COALESCE(v_student.self_profile_id, v_actor_id), v_student_id, v_actor_id,
    v_membership.id, p_session, 'reserved', v_student.current_distance_m,
    (CASE WHEN v_student.has_own_bow THEN 'ownbow'
      WHEN v_student.assigned_bow THEN 'assigned' ELSE NULL END)::public.group_type,
    CASE WHEN v_student.has_own_bow THEN 'own'
      WHEN v_student.assigned_bow THEN 'assigned' ELSE 'shared_inventory' END,
    v_student.bow_poundage, 'flexible', v_credit_kind,
    CASE WHEN v_credit_kind = 'recovery' THEN v_recovery_id ELSE NULL END,
    now(), now()
  ) RETURNING * INTO v_booking;

  PERFORM public.claim_booking_resources(v_booking.id, false);
  RETURN v_booking;
END;
$function$
;


CREATE OR REPLACE FUNCTION public.get_student_booking_agenda(p_student_id uuid, p_date_from date, p_date_to date)
 RETURNS TABLE(session_id uuid, start_at timestamp with time zone, end_at timestamp with time zone, status text, already_reserved boolean, distance_m integer, bow_usage_type text, spots_for_student integer, location_code text, location_name text, location_address text, booking_mode text, can_book boolean, eligibility_reason text, eligibility_message text, credit_kind text, eligible_membership_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_student_id uuid; v_student public.students; v_can_operate boolean;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
 v_student_id:=public.resolve_accessible_student_id(p_student_id);
 IF p_date_from IS NULL OR p_date_to IS NULL OR p_date_to<p_date_from OR p_date_to-p_date_from>31 THEN RAISE EXCEPTION 'Rango de agenda inválido'; END IF;
 SELECT * INTO v_student FROM public.students WHERE id=v_student_id;
 IF v_student.home_location_id IS NULL AND NOT v_student.both_locations AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('admin', 'superadmin')) THEN
  RAISE EXCEPTION 'Tu sede no está asignada. Contacta a la academia para poder reservar';
 END IF;
 -- sync_student_membership_operational_status would reactivate a non-protected student
 -- only with an already-started, valid cycle with normal/recovery balance. Evaluate it
 -- without running the mutating sync. A future-only cycle leaves the account paused.
 SELECT NOT public.is_student_protected_operational_status(v_student.operational_status) AND EXISTS (
  SELECT FROM public.student_memberships m WHERE m.student_id=v_student_id AND m.status='active'
   AND m.start_date<=(now() AT TIME ZONE 'America/Lima')::date
   AND (m.end_date IS NULL OR m.end_date>=(now() AT TIME ZONE 'America/Lima')::date)
   AND (m.classes_remaining>0 OR EXISTS(SELECT FROM public.membership_recovery_credits r WHERE r.student_membership_id=m.id AND r.classes_remaining>0))
 ) INTO v_can_operate;
 RETURN QUERY
 SELECT s.id,s.start_at,s.end_at,s.status::text,own_booking.reserved,
  v_student.current_distance_m,a.data->>'bow_usage_type',
  GREATEST(LEAST(COALESCE((a.data->>'physical_spots_remaining')::integer,0),
    CASE WHEN a.data->>'bow_usage_type' IN ('shared_inventory','assigned') THEN COALESCE((a.data->>'shared_bows_remaining')::integer,0)
    ELSE COALESCE((a.data->>'physical_spots_remaining')::integer,0) END),0),
  l.code,l.name,l.address,s.booking_mode,
  reason.code='available',reason.code,
  CASE WHEN reason.code='capacity' THEN a.data->>'message' ELSE NULL END,
  selected.credit,selected.id
 FROM public.sessions s
 JOIN public.academy_locations l ON l.id=s.location_id
 CROSS JOIN LATERAL (SELECT (s.start_at AT TIME ZONE 'America/Lima')::date AS day) local_day
 CROSS JOIN LATERAL (SELECT local_day.day-(EXTRACT(ISODOW FROM local_day.day)::integer-1) AS monday) week
 CROSS JOIN LATERAL (SELECT EXISTS(SELECT FROM public.bookings b WHERE b.session_id=s.id AND b.student_id=v_student_id AND b.status='reserved') AS reserved) own_booking
 CROSS JOIN LATERAL (SELECT public.get_multisite_session_availability(s.id,v_student_id,false,NULL) AS data) a
 CROSS JOIN LATERAL (
  WITH cycles AS (
   SELECT sm.id,sm.start_date,sm.created_at,
    EXISTS(SELECT FROM public.membership_freezes f WHERE f.membership_purchase_id=sm.purchase_id AND f.status<>'cancelled' AND local_day.day BETWEEN f.start_date AND f.end_date) AS frozen,
    sm.classes_remaining>(SELECT count(*) FROM public.bookings b WHERE b.active_membership_id=sm.id AND b.credit_kind='normal' AND (b.status='reserved' OR EXISTS(SELECT FROM public.booking_cancellations bc WHERE bc.booking_id=b.id AND bc.review_status='pending'))) AS normal_available,
    true AS quota_available,
    EXISTS(SELECT FROM public.membership_recovery_credits r WHERE r.student_membership_id=sm.id AND r.classes_remaining>(SELECT count(*) FROM public.bookings b WHERE b.recovery_credit_id=r.id AND (b.status='reserved' OR EXISTS(SELECT FROM public.booking_cancellations bc WHERE bc.booking_id=b.id AND bc.review_status='pending')))) AS recovery_available
   FROM public.student_memberships sm
   WHERE sm.student_id=v_student_id AND sm.status='active' AND sm.start_date<=local_day.day AND (sm.end_date IS NULL OR sm.end_date>=local_day.day)
  ), eligible AS (
   SELECT c.id,CASE WHEN c.normal_available AND c.quota_available THEN 'normal' ELSE 'recovery' END AS credit
   FROM cycles c WHERE NOT c.frozen AND ((c.normal_available AND c.quota_available) OR c.recovery_available)
   ORDER BY c.start_date,c.created_at,c.id LIMIT 1
  )
  SELECT (SELECT e.id FROM eligible e) AS id,(SELECT e.credit FROM eligible e) AS credit,
   CASE WHEN NOT EXISTS(SELECT FROM cycles) THEN 'membership_dates'
    WHEN NOT EXISTS(SELECT FROM cycles c WHERE NOT c.frozen) THEN 'frozen'
    ELSE 'no_balance' END AS missing_reason
 ) selected
 CROSS JOIN LATERAL (
  SELECT CASE WHEN own_booking.reserved THEN 'already_reserved'
   WHEN s.start_at<=now() THEN 'past'
   WHEN now()>=s.start_at-interval '2 hours' THEN 'cutoff'
   WHEN public.is_student_protected_operational_status(v_student.operational_status) THEN 'student_inactive'
   WHEN v_student.current_distance_m IS NULL THEN 'distance_missing'
   WHEN selected.id IS NULL THEN selected.missing_reason
   WHEN NOT v_can_operate THEN 'student_inactive'
   WHEN NOT COALESCE((a.data->>'available')::boolean,false) THEN 'capacity'
   ELSE 'available' END AS code
 ) reason
 WHERE (public.student_location_allowed(v_student_id, s.location_id) OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('admin', 'superadmin'))) AND s.status='scheduled'
  AND s.start_at>now() AND local_day.day BETWEEN p_date_from AND p_date_to
 ORDER BY s.start_at,s.id;
END;
$function$
;


CREATE OR REPLACE FUNCTION public.student_booking_move_restriction(p_booking_id uuid, p_session_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings; old_session public.sessions; target public.sessions;
  m public.student_memberships; st public.students; loc public.academy_locations;
  target_date date; old_week date; target_week date; used integer;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id=p_booking_id;
  IF b.id IS NULL OR b.student_id IS NULL OR b.intro_client_id IS NOT NULL THEN RETURN 'Reserva de alumno no encontrada.'; END IF;
  SELECT * INTO old_session FROM public.sessions WHERE id=b.session_id;
  IF b.status <> 'reserved' OR old_session.status <> 'scheduled' OR old_session.start_at <= now() THEN RETURN 'Solo se pueden mover reservas pendientes de clases futuras.'; END IF;
  IF b.session_id=p_session_id THEN RETURN 'Selecciona un horario diferente al actual.'; END IF;
  SELECT * INTO target FROM public.sessions WHERE id=p_session_id;
  IF target.id IS NULL OR target.status <> 'scheduled' OR target.start_at <= now() THEN RETURN 'El nuevo turno ya no está disponible.'; END IF;
  SELECT * INTO loc FROM public.academy_locations WHERE id=target.location_id;
  IF loc.id IS NULL OR NOT loc.is_active THEN RETURN 'La sede no está activa.'; END IF;
  SELECT * INTO st FROM public.students WHERE id=b.student_id;
  IF NOT COALESCE(st.is_active,false) OR st.operational_status IN ('inactive','paused','retired','withdrawn','blocked','suspended') THEN RETURN 'El alumno no está habilitado para reservar.'; END IF;
  IF st.current_distance_m IS NULL THEN RETURN 'Configura la distancia del alumno antes de cambiar el horario.'; END IF;
  IF loc.code='umacollo' AND st.current_distance_m > 20 THEN RETURN 'Umacollo admite distancias de hasta 20 metros.'; END IF;
  SELECT * INTO m FROM public.student_memberships WHERE id=b.active_membership_id;
  target_date := (target.start_at AT TIME ZONE 'America/Lima')::date;
  IF m.id IS NULL OR m.student_id<>b.student_id OR m.status<>'active' OR target_date<m.start_date OR (m.end_date IS NOT NULL AND target_date>m.end_date) THEN RETURN 'El horario debe estar dentro de la vigencia de la membresía de esta reserva.'; END IF;
  IF m.frozen_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.membership_freezes f WHERE f.membership_purchase_id=m.purchase_id AND f.status<>'cancelled' AND target_date BETWEEN f.start_date AND f.end_date) THEN RETURN 'La membresía está congelada para esa fecha.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bookings other JOIN public.sessions s ON s.id=other.session_id WHERE other.student_id=b.student_id AND other.id<>b.id AND other.status='reserved' AND s.start_at<target.end_at AND s.end_at>target.start_at) THEN RETURN 'El alumno ya tiene otra reserva en un horario superpuesto.'; END IF;
  RETURN NULL;
END;
$$;

COMMIT;
