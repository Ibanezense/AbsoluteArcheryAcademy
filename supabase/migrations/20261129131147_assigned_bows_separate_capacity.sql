-- Assigned and personally owned bows do not use Tiabaya's shared academy pool.
CREATE OR REPLACE FUNCTION public.intro_site_limits(p_session_id uuid, p_exclude_booking_id uuid DEFAULT NULL)
RETURNS TABLE (physical_remaining integer, academy_remaining integer)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH target AS (
    SELECT s.location_id, s.start_at, s.end_at, l.code
    FROM public.sessions s JOIN public.academy_locations l ON l.id = s.location_id
    WHERE s.id = p_session_id
  ), occupation AS (
    SELECT greatest(s.start_at, t.start_at) AS starts, least(s.end_at, t.end_at) AS ends,
      CASE WHEN b.bow_usage_type::text IN ('own', 'assigned') AND b.intro_client_id IS NULL THEN 0 ELSE 1 END AS academy_bows
    FROM target t
    JOIN public.sessions s ON s.location_id = t.location_id AND s.status = 'scheduled'
      AND s.start_at < t.end_at AND s.end_at > t.start_at
    JOIN public.bookings b ON b.session_id = s.id AND b.status IN ('reserved', 'attended')
      AND b.id IS DISTINCT FROM p_exclude_booking_id
  ), events AS (
    SELECT starts AS instant, 1 AS people, academy_bows AS bows FROM occupation
    UNION ALL SELECT ends, -1, -academy_bows FROM occupation
  ), running AS (
    SELECT sum(sum(people)) OVER (ORDER BY instant) AS people, sum(sum(bows)) OVER (ORDER BY instant) AS bows
    FROM events GROUP BY instant
  )
  SELECT CASE WHEN t.code = 'umacollo' THEN greatest(4 - coalesce((SELECT max(people) FROM running), 0), 0)::integer END,
    CASE WHEN t.code = 'tiabaya' THEN greatest(6 - coalesce((SELECT max(bows) FROM running), 0), 0)::integer END
  FROM target t;
$$;

CREATE OR REPLACE FUNCTION public.enforce_intro_site_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_location_id uuid; v_limits record;
BEGIN
  IF NEW.status <> 'reserved' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'reserved' AND OLD.session_id = NEW.session_id
    AND OLD.bow_usage_type IS NOT DISTINCT FROM NEW.bow_usage_type THEN RETURN NEW; END IF;
  SELECT s.location_id INTO v_location_id FROM public.sessions s WHERE s.id = NEW.session_id;
  PERFORM pg_advisory_xact_lock(hashtextextended('intro-site:' || v_location_id::text, 0));
  IF NEW.intro_client_id IS NOT NULL AND public.intro_calendar_spots(NEW.session_id, NEW.id) <= 0 THEN
    RAISE EXCEPTION 'El turno ya no tiene cupo disponible para pruebas';
  END IF;
  IF NEW.intro_client_id IS NULL THEN
    SELECT * INTO v_limits FROM public.intro_site_limits(NEW.session_id, NEW.id);
    IF v_limits.physical_remaining = 0 THEN RAISE EXCEPTION 'El turno ya no tiene plazas disponibles'; END IF;
    IF v_limits.academy_remaining = 0 AND COALESCE(NEW.bow_usage_type::text, '') NOT IN ('own', 'assigned') THEN
      RAISE EXCEPTION 'El turno ya no tiene arcos de academia disponibles';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_multisite_session_availability(
  p_session_id uuid, p_student_id uuid DEFAULT NULL, p_is_intro boolean DEFAULT false,
  p_exclude_booking_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_current jsonb; v_code text; v_remaining integer; v_scheduled boolean; v_separate boolean;
BEGIN
  v_current := public.get_multisite_session_availability_base(p_session_id,p_student_id,p_is_intro,p_exclude_booking_id);
  SELECT l.code,s.status='scheduled' INTO v_code,v_scheduled FROM public.sessions s
    JOIN public.academy_locations l ON l.id=s.location_id WHERE s.id=p_session_id;
  IF v_code IN ('umacollo','tiabaya') THEN
    v_separate := v_code='tiabaya' AND p_student_id IS NOT NULL AND v_current->>'bow_usage_type' IN ('own','assigned');
    SELECT CASE WHEN v_code='umacollo' THEN physical_remaining ELSE academy_remaining END INTO v_remaining
      FROM public.intro_site_limits(p_session_id,p_exclude_booking_id);
    RETURN v_current || jsonb_build_object(
      'physical_capacity',CASE WHEN v_code='umacollo' THEN 4 ELSE 6 END,
      'physical_spots_remaining',CASE WHEN v_separate THEN GREATEST(COALESCE(v_remaining,0),1) ELSE COALESCE(v_remaining,0) END,
      'regular_spots_remaining',CASE WHEN v_separate THEN GREATEST(COALESCE(v_remaining,0),1) ELSE COALESCE(v_remaining,0) END,
      'shared_bows_remaining',COALESCE(v_remaining,0),
      'available',COALESCE(v_scheduled AND (v_separate OR v_remaining>0),false),
      'message',CASE WHEN v_separate OR v_remaining>0 THEN 'Cupo disponible'
        WHEN v_code='umacollo' THEN 'El turno ya no tiene plazas disponibles'
        ELSE 'El turno ya no tiene arcos de academia disponibles' END
    );
  END IF;
  RETURN v_current;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_booking_resources(p_booking_id uuid,p_is_intro boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_booking public.bookings; v_code text; v_remaining integer;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id=p_booking_id FOR UPDATE;
  SELECT l.code INTO v_code FROM public.sessions s JOIN public.academy_locations l ON l.id=s.location_id
    WHERE s.id=v_booking.session_id FOR UPDATE OF s;
  IF v_code IN ('umacollo','tiabaya') THEN
    IF EXISTS (SELECT 1 FROM public.booking_resource_claims WHERE booking_id=p_booking_id AND resource_type='target_space' AND released_at IS NULL) THEN RETURN; END IF;
    SELECT CASE WHEN v_code='umacollo' THEN physical_remaining ELSE academy_remaining END INTO v_remaining
      FROM public.intro_site_limits(v_booking.session_id,p_booking_id);
    IF COALESCE(v_remaining,0)<=0 AND NOT (v_code='tiabaya' AND v_booking.intro_client_id IS NULL AND COALESCE(v_booking.bow_usage_type::text,'') IN ('own','assigned')) THEN
      RAISE EXCEPTION 'El turno ya no tiene cupo disponible';
    END IF;
    INSERT INTO public.booking_resource_claims(booking_id,session_id,resource_type)
      VALUES (p_booking_id,v_booking.session_id,'target_space') ON CONFLICT DO NOTHING;
    RETURN;
  END IF;
  PERFORM public.claim_booking_resources_inventory(p_booking_id,p_is_intro);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_dashboard_site_capacity()
RETURNS TABLE (session_id uuid, location_code text, location_name text, start_at timestamptz, end_at timestamptz,
  occupied_people integer, academy_bows_in_use integer, unknown_bow_usage integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_user() THEN RAISE EXCEPTION 'No autorizado'; END IF;
  RETURN QUERY
  SELECT s.id, loc.code, loc.name, s.start_at, s.end_at,
    count(b.id)::integer,
    count(b.id) FILTER (WHERE b.bow_usage_type = 'shared_inventory' OR (b.bow_usage_type IS NULL AND b.intro_client_id IS NOT NULL))::integer,
    count(b.id) FILTER (WHERE (b.bow_usage_type IS NULL AND b.intro_client_id IS NULL) OR (b.bow_usage_type IS NOT NULL AND b.bow_usage_type NOT IN ('own','shared_inventory','assigned')))::integer
  FROM public.sessions s JOIN public.academy_locations loc ON loc.id = s.location_id
  LEFT JOIN public.sessions overlapping_session ON overlapping_session.location_id = s.location_id
    AND overlapping_session.status = 'scheduled' AND overlapping_session.start_at < s.end_at AND overlapping_session.end_at > s.start_at
  LEFT JOIN public.bookings b ON b.session_id = overlapping_session.id AND b.status IN ('reserved', 'attended')
  WHERE s.status = 'scheduled' AND s.end_at > now()
    AND (s.start_at AT TIME ZONE 'America/Lima')::date <= (now() AT TIME ZONE 'America/Lima')::date + 6
    AND loc.code IN ('tiabaya','umacollo')
  GROUP BY s.id, loc.code, loc.name, s.start_at, s.end_at ORDER BY s.start_at, loc.name, s.id;
END;
$$;
