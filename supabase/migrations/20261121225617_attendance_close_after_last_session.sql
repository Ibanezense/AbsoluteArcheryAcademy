BEGIN;

CREATE OR REPLACE FUNCTION public.close_unattended_daily_bookings()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_booking_id uuid; v_count integer := 0; v_today date := (now() AT TIME ZONE 'America/Lima')::date;
BEGIN
  FOR v_booking_id IN
    SELECT b.id FROM public.bookings b
    JOIN public.sessions s ON s.id = b.session_id
    JOIN public.student_memberships m ON m.id = b.active_membership_id
    WHERE b.status = 'reserved' AND b.student_id IS NOT NULL
      AND NOT b.admin_retroactive_attendance
      AND m.attendance_policy_started_on IS NOT NULL
      AND (s.start_at AT TIME ZONE 'America/Lima')::date >= m.attendance_policy_started_on
      AND s.end_at <= now()
      AND (
        (s.start_at AT TIME ZONE 'America/Lima')::date < v_today
        OR (
          (s.start_at AT TIME ZONE 'America/Lima')::date = v_today
          AND NOT EXISTS (
            SELECT 1 FROM public.sessions remaining
            WHERE (remaining.start_at AT TIME ZONE 'America/Lima')::date = v_today
              AND remaining.status = 'scheduled'
              AND remaining.end_at > now()
          )
        )
      )
    ORDER BY b.id FOR UPDATE OF b SKIP LOCKED
  LOOP
    IF public.close_pending_booking(v_booking_id,'day_end') THEN v_count := v_count + 1; END IF;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.close_unattended_daily_bookings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_unattended_daily_bookings() TO service_role;


SELECT cron.schedule('attendance-close-after-last-session', '*/5 * * * *', 'SELECT public.close_unattended_daily_bookings();');

COMMIT;
