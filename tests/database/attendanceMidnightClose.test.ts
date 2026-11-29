import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

it('keeps finished sessions open until the next Lima day and closes only eligible bookings', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE sessions(id int PRIMARY KEY,start_at timestamptz,end_at timestamptz);
      CREATE TABLE student_memberships(id int PRIMARY KEY,attendance_policy_started_on date);
      CREATE TABLE bookings(id uuid PRIMARY KEY,session_id int,student_id int,active_membership_id int,status text,admin_retroactive_attendance boolean DEFAULT false);
      CREATE FUNCTION close_pending_booking(p_id uuid, p_reason text) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN UPDATE bookings SET status='cancelled' WHERE id=p_id AND status='reserved'; RETURN FOUND; END $$;
      INSERT INTO student_memberships VALUES(1,(now() AT TIME ZONE 'America/Lima')::date - 30);
      INSERT INTO sessions VALUES
        (1, ((now() AT TIME ZONE 'America/Lima')::date::timestamp AT TIME ZONE 'America/Lima'), now()-interval '1 second'),
        (2, (((now() AT TIME ZONE 'America/Lima')::date-1)::timestamp AT TIME ZONE 'America/Lima'), now()-interval '1 second'),
        (3, (((now() AT TIME ZONE 'America/Lima')::date-1)::timestamp AT TIME ZONE 'America/Lima'), now()+interval '1 hour');
      INSERT INTO bookings VALUES
        (md5('1')::uuid,1,1,1,'reserved',false),
        (md5('2')::uuid,2,2,1,'reserved',false),
        (md5('3')::uuid,2,3,1,'reserved',true),
        (md5('4')::uuid,1,4,1,'attended',false),
        (md5('5')::uuid,3,5,1,'reserved',false);
    `)
    await db.exec(readFileSync('supabase/migrations/20261129035843_attendance_close_at_lima_midnight.sql', 'utf8'))
    expect((await db.query('SELECT close_unattended_daily_bookings() AS count')).rows).toEqual([{ count: 1 }])
    expect((await db.query('SELECT student_id AS id,status FROM bookings ORDER BY student_id')).rows).toEqual([
      { id: 1, status: 'reserved' }, { id: 2, status: 'cancelled' }, { id: 3, status: 'reserved' },
      { id: 4, status: 'attended' }, { id: 5, status: 'reserved' },
    ])
    await db.exec("UPDATE sessions SET start_at=start_at-interval '1 day' WHERE id=1")
    expect((await db.query('SELECT close_unattended_daily_bookings() AS count')).rows).toEqual([{ count: 1 }])
    expect((await db.query('SELECT close_unattended_daily_bookings() AS count')).rows).toEqual([{ count: 0 }])
  } finally { await db.close() }
}, 20000)
