import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('stores a receipt for either payment source and restricts access to administrators', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.actor',true),'')::uuid $$;
      CREATE FUNCTION public.is_admin_user() RETURNS boolean LANGUAGE sql AS $$ SELECT auth.uid()='00000000-0000-0000-0000-000000000001'::uuid $$;
      CREATE TABLE public.student_membership_payments(id uuid PRIMARY KEY);
      CREATE TABLE public.intro_payments(id uuid PRIMARY KEY);
      INSERT INTO public.student_membership_payments VALUES ('00000000-0000-0000-0000-000000000002');
      INSERT INTO public.intro_payments VALUES ('00000000-0000-0000-0000-000000000003');
    `)
    await db.exec(readFileSync('supabase/migrations/20261130173226_finance_receipts.sql','utf8'))
    const set = (kind: string, id: string, type: string, number: string) => db.query('select public.admin_save_finance_receipt($1,$2,$3,$4)', [kind,id,type,number])
    await expect(set('membership','00000000-0000-0000-0000-000000000002','boleta','B001-10')).rejects.toThrow('Solo administradores')
    await db.exec("select set_config('test.actor','00000000-0000-0000-0000-000000000001',false)")
    await set('membership','00000000-0000-0000-0000-000000000002','boleta',' B001-10 ')
    await set('intro','00000000-0000-0000-0000-000000000003','factura','F001-20')
    await set('membership','00000000-0000-0000-0000-000000000002','factura','F001-11')
    expect((await db.query('select payment_kind,receipt_type,receipt_number from public.admin_list_finance_receipts() order by payment_kind')).rows).toEqual([
      {payment_kind:'intro',receipt_type:'factura',receipt_number:'F001-20'},
      {payment_kind:'membership',receipt_type:'factura',receipt_number:'F001-11'},
    ])
    await expect(set('intro','00000000-0000-0000-0000-000000000003','boleta','  ')).rejects.toThrow('número')
    await expect(set('intro','00000000-0000-0000-0000-000000000099','boleta','B001-1')).rejects.toThrow('no encontrado')
  } finally { await db.close() }
}, 20000)
