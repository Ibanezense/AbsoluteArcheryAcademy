import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
it('applies site capacity to trials without requiring inventory and counts overlapping students', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE academy_locations(id uuid PRIMARY KEY,code text);
      CREATE TABLE sessions(id uuid PRIMARY KEY,location_id uuid,start_at timestamptz,end_at timestamptz,status text);
      CREATE TABLE intro_clients(id uuid PRIMARY KEY);
      CREATE TABLE bookings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),session_id uuid,status text,bow_usage_type text,intro_client_id uuid,student_id uuid);
      CREATE TABLE booking_resource_claims(booking_id uuid,session_id uuid,resource_type text,released_at timestamptz,UNIQUE(booking_id,session_id,resource_type));
      CREATE FUNCTION get_multisite_session_availability(p_session_id uuid,p_student_id uuid DEFAULT NULL,p_is_intro boolean DEFAULT false,p_exclude_booking_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
        SELECT jsonb_build_object('location_code',l.code,'physical_spots_remaining',0,'shared_bows_remaining',0,'available',false,'message','No queda arco','bow_usage_type',CASE WHEN p_student_id='${id(51)}'::uuid THEN 'own' WHEN p_student_id='${id(52)}'::uuid THEN 'assigned' ELSE 'shared_inventory' END) FROM public.sessions s JOIN public.academy_locations l ON l.id=s.location_id WHERE s.id=p_session_id $$;
      CREATE FUNCTION intro_calendar_spots(uuid,uuid DEFAULT NULL) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
      CREATE FUNCTION get_session_equipment_availability(uuid,uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"intro_spots_remaining":0,"academy_bows_remaining":0}'::jsonb $$;
      CREATE FUNCTION claim_booking_resources(uuid,boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'inventario agotado'; END $$;
      CREATE FUNCTION admin_get_intro_calendar(date,date,uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$ SELECT '[]'::jsonb $$;
      INSERT INTO academy_locations VALUES ('${id(1)}','umacollo'),('${id(2)}','tiabaya');
      INSERT INTO sessions VALUES ('${id(11)}','${id(1)}','2030-01-01 13:00Z','2030-01-01 14:00Z','scheduled'),('${id(12)}','${id(2)}','2030-01-01 13:00Z','2030-01-01 14:00Z','scheduled'),('${id(13)}','${id(2)}','2030-01-01 13:30Z','2030-01-01 14:30Z','scheduled');
    `)
    await db.exec(readFileSync('supabase/migrations/20261120031500_intro_site_availability.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/20261123135748_trial_operational_capacity.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/20261129131147_assigned_bows_separate_capacity.sql','utf8'))
    const spots = async (n: number) => (await db.query<{n:number}>(`SELECT intro_calendar_spots('${id(n)}') n`)).rows[0].n
    expect(await spots(11)).toBe(4)
    expect(await spots(12)).toBe(6)
    for (let n=0;n<4;n++) await db.exec(`INSERT INTO bookings(session_id,status,intro_client_id,bow_usage_type) VALUES ('${id(11)}','reserved','${id(30+n)}','shared_inventory')`)
    expect(await spots(11)).toBe(0)
    await expect(db.exec(`INSERT INTO bookings(session_id,status,student_id,bow_usage_type) VALUES ('${id(11)}','reserved','${id(54)}','assigned')`)).rejects.toThrow('no tiene plazas')
    await db.exec(`UPDATE bookings SET status='cancelled' WHERE intro_client_id='${id(30)}'`)
    expect(await spots(11)).toBe(1)
    await db.exec(`INSERT INTO bookings(session_id,status,student_id,bow_usage_type) VALUES ('${id(11)}','reserved','${id(41)}','own')`)
    expect(await spots(11)).toBe(0)
    const umacolloBooking = (await db.query<{id:string}>(`SELECT id FROM bookings WHERE student_id='${id(41)}'`)).rows[0].id
    await db.query('SELECT claim_booking_resources($1,false)',[umacolloBooking])
    await expect(db.exec(`INSERT INTO bookings(session_id,status,intro_client_id) VALUES ('${id(11)}','reserved','${id(40)}')`)).rejects.toThrow('no tiene cupo')
    await db.exec(`INSERT INTO bookings(session_id,status,student_id,bow_usage_type) VALUES ('${id(13)}','reserved','${id(50)}','shared_inventory'),('${id(13)}','reserved','${id(51)}','own')`)
    await db.exec(`INSERT INTO bookings(session_id,status,student_id,bow_usage_type) VALUES ('${id(13)}','reserved','${id(52)}','assigned')`)
    expect(await spots(12)).toBe(5)
    for (let n=0;n<5;n++) await db.exec(`INSERT INTO bookings(session_id,status,intro_client_id,bow_usage_type) VALUES ('${id(12)}','reserved','${id(60+n)}','shared_inventory')`)
    expect(await spots(12)).toBe(0)
    await expect(db.exec(`INSERT INTO bookings(session_id,status,student_id,bow_usage_type) VALUES ('${id(12)}','reserved','${id(55)}','shared_inventory')`)).rejects.toThrow('no tiene arcos')
    const ownAvailability = await db.query<{a:{available:boolean}}>(`SELECT get_multisite_session_availability('${id(12)}','${id(51)}',false) a`)
    expect(ownAvailability.rows[0].a.available).toBe(true)
    const assignedAvailability = await db.query<{a:{available:boolean}}>(`SELECT get_multisite_session_availability('${id(12)}','${id(52)}',false) a`)
    expect(assignedAvailability.rows[0].a.available).toBe(true)
    await db.exec(`INSERT INTO bookings(session_id,status,student_id,bow_usage_type) VALUES ('${id(12)}','reserved','${id(53)}','assigned')`)
    const assignedBooking = (await db.query<{id:string}>(`SELECT id FROM bookings WHERE student_id='${id(53)}'`)).rows[0].id
    await db.query('SELECT claim_booking_resources($1,false)',[assignedBooking])
    const ownBooking = (await db.query<{id:string}>(`SELECT id FROM bookings WHERE student_id='${id(51)}'`)).rows[0].id
    await db.query('SELECT claim_booking_resources($1,false)',[ownBooking])
    await expect(db.exec(`INSERT INTO bookings(session_id,status,intro_client_id) VALUES ('${id(12)}','reserved','${id(70)}')`)).rejects.toThrow('no tiene cupo')
    const booking = (await db.query<{id:string}>(`SELECT id FROM bookings WHERE intro_client_id='${id(60)}'`)).rows[0].id
    await db.query('SELECT claim_booking_resources($1,true)',[booking])
    expect((await db.query('SELECT count(*)::int n FROM booking_resource_claims')).rows).toEqual([{n:4}])
    expect((await db.query(`SELECT get_session_equipment_availability('${id(11)}')->>'intro_spots_remaining' n`)).rows).toEqual([{n:'0'}])
  } finally { await db.close() }
},30000)
