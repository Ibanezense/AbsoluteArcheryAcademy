BEGIN;

-- The operating limits are already computed across overlapping shifts in each site.
CREATE OR REPLACE FUNCTION public.intro_calendar_spots(p_session_id uuid, p_exclude_booking_id uuid DEFAULT NULL)
RETURNS integer LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((
    SELECT CASE l.code WHEN 'umacollo' THEN limits.physical_remaining
                       WHEN 'tiabaya' THEN limits.academy_remaining
                       ELSE public.intro_calendar_resource_spots(p_session_id, p_exclude_booking_id) END
    FROM public.sessions s JOIN public.academy_locations l ON l.id=s.location_id
    CROSS JOIN LATERAL public.intro_site_limits(s.id,p_exclude_booking_id) limits
    WHERE s.id=p_session_id AND s.status='scheduled'
  ),0);
$$;

CREATE OR REPLACE FUNCTION public.get_multisite_session_availability(
  p_session_id uuid, p_student_id uuid DEFAULT NULL, p_is_intro boolean DEFAULT false,
  p_exclude_booking_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_current jsonb; v_code text; v_remaining integer; v_scheduled boolean; v_own boolean;
BEGIN
  v_current := public.get_multisite_session_availability_base(p_session_id,p_student_id,p_is_intro,p_exclude_booking_id);
  SELECT l.code,s.status='scheduled' INTO v_code,v_scheduled FROM public.sessions s
    JOIN public.academy_locations l ON l.id=s.location_id WHERE s.id=p_session_id;
  IF v_code IN ('umacollo','tiabaya') THEN
    v_own := v_code='tiabaya' AND p_student_id IS NOT NULL AND v_current->>'bow_usage_type'='own';
    SELECT CASE WHEN v_code='umacollo' THEN physical_remaining ELSE academy_remaining END INTO v_remaining
      FROM public.intro_site_limits(p_session_id,p_exclude_booking_id);
    RETURN v_current || jsonb_build_object(
      'physical_capacity',CASE WHEN v_code='umacollo' THEN 4 ELSE 6 END,
      'physical_spots_remaining',CASE WHEN v_own THEN GREATEST(COALESCE(v_remaining,0),1) ELSE COALESCE(v_remaining,0) END,
      'regular_spots_remaining',CASE WHEN v_own THEN GREATEST(COALESCE(v_remaining,0),1) ELSE COALESCE(v_remaining,0) END,
      'shared_bows_remaining',COALESCE(v_remaining,0),
      'available',COALESCE(v_scheduled AND (v_own OR v_remaining>0),false),
      'message',CASE WHEN v_own OR v_remaining>0 THEN 'Cupo disponible'
        WHEN v_code='umacollo' THEN 'El turno ya no tiene plazas disponibles'
        ELSE 'El turno ya no tiene arcos de academia disponibles' END
    );
  END IF;
  RETURN v_current;
END;
$$;

-- Preserve the legacy resource checks for other sites.
DO $$ BEGIN
  IF to_regprocedure('public.get_session_equipment_availability_inventory(uuid,uuid)') IS NULL THEN
    ALTER FUNCTION public.get_session_equipment_availability(uuid,uuid) RENAME TO get_session_equipment_availability_inventory;
  END IF;
  IF to_regprocedure('public.claim_booking_resources_inventory(uuid,boolean)') IS NULL THEN
    ALTER FUNCTION public.claim_booking_resources(uuid,boolean) RENAME TO claim_booking_resources_inventory;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.get_session_equipment_availability(p_session_id uuid,p_exclude_booking_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_current jsonb; v_code text; v_remaining integer;
BEGIN
  v_current := public.get_session_equipment_availability_inventory(p_session_id,p_exclude_booking_id);
  SELECT l.code INTO v_code FROM public.sessions s JOIN public.academy_locations l ON l.id=s.location_id WHERE s.id=p_session_id;
  IF v_code IN ('umacollo','tiabaya') THEN
    SELECT CASE WHEN v_code='umacollo' THEN physical_remaining ELSE academy_remaining END INTO v_remaining
    FROM public.intro_site_limits(p_session_id,p_exclude_booking_id);
    v_current := v_current || jsonb_build_object('intro_spots_remaining',COALESCE(v_remaining,0));
    v_current := v_current || jsonb_build_object('academy_bows_remaining',COALESCE(v_remaining,0));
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
    IF COALESCE(v_remaining,0)<=0 AND NOT (v_code='tiabaya' AND v_booking.intro_client_id IS NULL AND v_booking.bow_usage_type::text='own') THEN
      RAISE EXCEPTION 'El turno ya no tiene cupo disponible';
    END IF;
    INSERT INTO public.booking_resource_claims(booking_id,session_id,resource_type)
      VALUES (p_booking_id,v_booking.session_id,'target_space') ON CONFLICT DO NOTHING;
    RETURN;
  END IF;
  PERFORM public.claim_booking_resources_inventory(p_booking_id,p_is_intro);
END;
$$;

REVOKE ALL ON FUNCTION public.get_session_equipment_availability_inventory(uuid,uuid), public.claim_booking_resources_inventory(uuid,boolean),
  public.get_session_equipment_availability(uuid,uuid), public.claim_booking_resources(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_session_equipment_availability(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_booking_resources(uuid,boolean) TO authenticated,service_role;

COMMIT;
