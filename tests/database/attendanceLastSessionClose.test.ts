import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

it('closes unmarked bookings only after the last scheduled session across both sites', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA cron;
      CREATE TABLE cron_jobs(name text, schedule text, command text);
      CREATE FUNCTION cron.schedule(text,text,text) RETURNS integer LANGUAGE sql AS $$ INSERT INTO cron_jobs VALUES($1,$2,$3) RETURNING 1 $$;
      CREATE TABLE sessions(id int PRIMARY KEY, start_at timestamptz, end_at timestamptz, status text, location_id int);
      CREATE TABLE student_memberships(id int PRIMARY KEY, attendance_policy_started_on date, classes_remaining int);
      CREATE TABLE bookings(id uuid PRIMARY KEY, session_id int, student_id int, active_membership_id int, status text, admin_retroactive_attendance boolean DEFAULT false);
      CREATE FUNCTION close_pending_booking(p_id uuid, p_reason text) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN UPDATE bookings SET status='cancelled' WHERE id=p_id AND status='reserved'; RETURN FOUND; END $$;
      INSERT INTO student_memberships VALUES(1, (now() AT TIME ZONE 'America/Lima')::date - 30, 4);
      INSERT INTO sessions VALUES
        (1, ((now() AT TIME ZONE 'America/Lima')::date::timestamp AT TIME ZONE 'America/Lima'), now()-interval '1 minute','scheduled',1),
        (2, ((now() AT TIME ZONE 'America/Lima')::date::timestamp AT TIME ZONE 'America/Lima'), now()+interval '1 hour','scheduled',2),
        (3, ((now() AT TIME ZONE 'America/Lima')::date::timestamp AT TIME ZONE 'America/Lima')-interval '1 day', now()-interval '1 day','scheduled',1);
      INSERT INTO bookings VALUES (md5('1')::uuid,1,1,1,'reserved',false),(md5('2')::uuid,1,2,1,'attended',false),(md5('3')::uuid,1,3,1,'reserved',true),(md5('4')::uuid,3,4,1,'reserved',false);
    `)
    await db.exec(readFileSync('supabase/migrations/20261121225617_attendance_close_after_last_session.sql', 'utf8'))
    await db.query('SELECT close_unattended_daily_bookings()')
    expect((await db.query('SELECT student_id AS id,status FROM bookings ORDER BY student_id')).rows).toEqual([
      { id: 1, status: 'reserved' }, { id: 2, status: 'attended' }, { id: 3, status: 'reserved' }, { id: 4, status: 'cancelled' },
    ])
    await db.exec("UPDATE sessions SET end_at=now()-interval '1 second' WHERE id=2")
    expect((await db.query('SELECT close_unattended_daily_bookings() AS count')).rows).toEqual([{ count: 1 }])
    expect((await db.query('SELECT status FROM bookings WHERE student_id=1')).rows).toEqual([{ status: 'cancelled' }])
    expect((await db.query('SELECT classes_remaining FROM student_memberships')).rows).toEqual([{ classes_remaining: 4 }])
    expect((await db.query('SELECT close_unattended_daily_bookings() AS count')).rows).toEqual([{ count: 0 }])
    expect((await db.query('SELECT schedule FROM cron_jobs')).rows).toEqual([{ schedule: '*/5 * * * *' }])
  } finally { await db.close() }
}, 20000)
