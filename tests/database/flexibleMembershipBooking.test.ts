import { PGlite } from '@electric-sql/pglite'
import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('allows the full membership balance within one week while respecting balance and dates', async () => {
  const db = new PGlite()
  try {
    await db.exec(readFileSync('tests/supabase/studentBookingAgenda.bootstrap.sql', 'utf8'))
    await db.exec(`
      ALTER TABLE students ADD COLUMN home_location_id uuid, ADD COLUMN is_active boolean DEFAULT true;
      ALTER TABLE bookings ADD COLUMN updated_at timestamptz, ADD COLUMN created_at timestamptz, ADD COLUMN user_id uuid, ADD COLUMN booked_by_profile_id uuid, ADD COLUMN booking_source text;
      ALTER TABLE bookings ALTER COLUMN id SET DEFAULT gen_random_uuid();
      CREATE TYPE public.group_type AS ENUM ('ownbow','assigned');
      CREATE FUNCTION public.sync_student_membership_operational_status(uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
      CREATE FUNCTION public.claim_booking_resources(uuid,boolean) RETURNS void LANGUAGE sql AS $$ SELECT $$;
      CREATE FUNCTION public.get_booking_day_cutoff(date) RETURNS timestamptz LANGUAGE sql AS $$ SELECT NULL::timestamptz $$;
      CREATE FUNCTION public.check_session_availability_v3(uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"available":true}'::jsonb $$;
    `)
    const core = readFileSync('supabase/migrations/20260915013310_multisite_memberships_core.sql', 'utf8')
    await db.exec(core.slice(core.indexOf('CREATE OR REPLACE FUNCTION public.get_multisite_session_availability('), core.indexOf('CREATE OR REPLACE FUNCTION public.claim_booking_resources(')))
    const status = readFileSync('supabase/migrations/20260829012228_admin_manual_student_inactive.sql', 'utf8')
    await db.exec(status.slice(status.indexOf('CREATE OR REPLACE FUNCTION public.is_student_protected_operational_status('), status.indexOf('CREATE OR REPLACE FUNCTION public.admin_set_student_inactive(')))
    await db.exec(readFileSync('supabase/migrations/20261019201815_student_booking_agenda_and_detail.sql', 'utf8'))
    const migration = 'supabase/migrations/20261111151558_student_booking_home_location.sql'
    if (existsSync(migration)) await db.exec(readFileSync(migration, 'utf8'))
    const bothLocationsMigration = 'supabase/migrations/20261119143148_student_both_locations.sql'
    if (existsSync(bothLocationsMigration)) await db.exec(readFileSync(bothLocationsMigration, 'utf8'))
    await db.exec(readFileSync('supabase/migrations/20261121225610_flexible_weekly_balance.sql', 'utf8'))
    await db.exec(`
      INSERT INTO profiles VALUES ('00000000-0000-0000-0000-000000000099','admin');
      INSERT INTO academy_locations VALUES ('00000000-0000-0000-0000-000000000003','tiabaya','Tiabaya',null,'flexible');
      INSERT INTO students(id,self_profile_id,full_name,home_location_id) VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','Alumno','00000000-0000-0000-0000-000000000003');
      INSERT INTO student_memberships(id,student_id,start_date,end_date,purchase_id,classes_remaining,weekly_class_target) VALUES ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001',current_date-2,current_date+30,'00000000-0000-0000-0000-000000000006',4,1);
      INSERT INTO sessions(id,start_at,end_at,location_id,booking_mode)
      SELECT ('00000000-0000-0000-0000-' || lpad((20+i)::text,12,'0'))::uuid,
        ((date_trunc('week',now() at time zone 'America/Lima')::date + 14 + i) + time '10:00') AT TIME ZONE 'America/Lima',
        ((date_trunc('week',now() at time zone 'America/Lima')::date + 14 + i) + time '11:00') AT TIME ZONE 'America/Lima',
        '00000000-0000-0000-0000-000000000003','flexible' FROM generate_series(0,4) i;
      SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
    `)
    for (let i = 20; i < 24; i++) {
      const session = `00000000-0000-0000-0000-${String(i).padStart(12,'0')}`
      const available = await db.query<{can_book:boolean,eligibility_reason:string}>(`SELECT can_book,eligibility_reason FROM get_student_booking_agenda('00000000-0000-0000-0000-000000000001',current_date,current_date+31) WHERE session_id='${session}'`)
      expect(available.rows[0]).toMatchObject({ can_book:true, eligibility_reason:'available' })
      await db.query(`SELECT book_session_multisite('${session}','00000000-0000-0000-0000-000000000001')`)
    }
    const last = '00000000-0000-0000-0000-000000000024'
    const exhausted = await db.query<{can_book:boolean,eligibility_reason:string}>(`SELECT can_book,eligibility_reason FROM get_student_booking_agenda('00000000-0000-0000-0000-000000000001',current_date,current_date+31) WHERE session_id='${last}'`)
    expect(exhausted.rows[0]).toMatchObject({ can_book:false, eligibility_reason:'no_balance' })
    await expect(db.query(`SELECT book_session_multisite('${last}','00000000-0000-0000-0000-000000000001')`)).rejects.toThrow()
    expect((await db.query('SELECT count(*)::integer AS count FROM bookings')).rows).toEqual([{ count:4 }])
  } finally { await db.close() }
}, 30000)

