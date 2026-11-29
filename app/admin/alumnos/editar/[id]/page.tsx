'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, ImagePlus, KeyRound, Save, ShieldCheck, UserRound } from 'lucide-react'
import { useToast } from '@/components/ui/ToastProvider'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { supabase } from '@/lib/supabaseClient'
import { useStudentDetail } from '@/lib/hooks/useStudentDetail'
import { IntroClassesService } from '@/lib/services/IntroClassesService'
import { findIntroEnrollmentMatches, getIntroEnrollment, linkAttendedIntroStudent } from '@/lib/services/introEnrollmentService'
import { calendarDate } from '@/lib/utils/introCalendar'
import { studentKeys } from '@/lib/queries/studentQueries'
import { invalidateStudentBirthdayQueries } from '@/lib/utils/invalidateStudentBirthdays'
import StudentLocationSelect from '@/components/admin/StudentLocationSelect'
import GuardianDniInput from '@/components/admin/GuardianDniInput'
import StudentDniInput from '@/components/admin/StudentDniInput'
import { guardianAccessPayload, normalizeGuardianContact, resolveGuardianContact } from '@/lib/utils/studentGuardianContact'
import { calculateAge } from '@/lib/utils/dateUtils'
import { buildStudentCategory, STUDENT_DIVISIONS, STUDENT_GENDERS } from '@/lib/utils/studentCategory'

type AccountMode = 'student_only' | 'guardian_only' | 'student_and_guardian'

type StudentFormState = {
  full_name: string
  home_location_id: string
  avatar_url: string
  date_of_birth: string
  dni: string
  phone: string
  email: string
  medical_notes: string
  current_distance_m: string
  division: string
  gender: string
  level: string
  dominant_hand: string
  has_own_bow: boolean
  assigned_bow: boolean
  bow_poundage: string
  is_active: boolean
  is_country_club_tiabaya_member: boolean
}

type GuardianFormState = {
  full_name: string
  email: string
  phone: string
  dni: string
  relationship: string
}

type CreatedCodes = {
  student_access_code: string | null
  guardian_access_code: string | null
  guardian_reused?: boolean
  guardian_created?: boolean
}

const DISTANCES = [10, 15, 20, 30, 40, 50, 60, 70]

function emptyStudentForm(): StudentFormState {
  return {
    full_name: '',
    home_location_id: '',
    avatar_url: '',
    date_of_birth: '',
    dni: '',
    phone: '',
    email: '',
    medical_notes: '',
    current_distance_m: '',
    division: '',
    gender: '',
    level: '',
    dominant_hand: '',
    has_own_bow: false,
    assigned_bow: false,
    bow_poundage: '',
    is_active: true,
    is_country_club_tiabaya_member: false,
  }
}

function emptyGuardianForm(): GuardianFormState {
  return {
    full_name: '',
    email: '',
    phone: '',
    dni: '',
    relationship: 'Tutor',
  }
}

function buildAccountMode(hasStudentAccess: boolean, hasGuardianAccess: boolean): AccountMode {
  if (hasStudentAccess && hasGuardianAccess) return 'student_and_guardian'
  if (hasGuardianAccess) return 'guardian_only'
  return 'student_only'
}

export default function AdminAlumnoEditorPage() {
  const queryClient = useQueryClient()
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  const isNew = id === 'new'
  const search = useSearchParams()
  const trialBookingId = isNew ? search.get('prueba') : null
  const toast = useToast()
  const confirm = useConfirm()
  const detailQuery = useStudentDetail(isNew ? '' : id)

  const [studentForm, setStudentForm] = useState<StudentFormState>(emptyStudentForm)
  const [guardianForm, setGuardianForm] = useState<GuardianFormState>(emptyGuardianForm)
  const [guardianAccessEmail, setGuardianAccessEmail] = useState('')
  const [accountMode, setAccountMode] = useState<AccountMode>('guardian_only')
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [createdCodes, setCreatedCodes] = useState<CreatedCodes | null>(null)
  const [matches, setMatches] = useState<Awaited<ReturnType<typeof findIntroEnrollmentMatches>>>([])
  const [differentPerson, setDifferentPerson] = useState('')
  const trial = useQuery({
    queryKey: ['intro-enrollment-booking', trialBookingId],
    queryFn: async () => {
      const appointment = await IntroClassesService.getAppointment(trialBookingId!)
      if (!appointment || appointment.booking_status !== 'attended' || Date.parse(appointment.session_start) > Date.now()) throw new Error('Se requiere una clase de prueba asistida.')
      const linkedStudent = await getIntroEnrollment(appointment.intro_client_id)
      return { appointment, linkedStudent }
    },
    enabled: Boolean(trialBookingId),
    refetchOnWindowFocus: false,
  })
  const trialReturn = trial.data ? `/admin/intro?fecha=${calendarDate(trial.data.appointment.session_start)}` : '/admin/intro'

  useEffect(() => {
    if (!trial.data || trial.data.linkedStudent !== undefined) return
    const { appointment } = trial.data
    setAccountMode('student_only')
    setStudentForm(current => ({ ...current, full_name: appointment.full_name, dni: appointment.dni || '', home_location_id: appointment.location_id, phone: appointment.age >= 18 ? appointment.phone || '' : '' }))
    if (appointment.age < 18) setGuardianForm(current => ({ ...current, phone: appointment.phone || '' }))
    let cancelled = false
    void findIntroEnrollmentMatches(appointment.full_name, appointment.dni || '').then(found => { if (!cancelled) setMatches(found) }).catch(() => {
      // Saving checks for matches again and displays any error.
    })
    return () => { cancelled = true }
  }, [trial.data])

  useEffect(() => {
    if (!detailQuery.data || isNew) return

    const data = detailQuery.data
    const hasStudentAccess = !!data.self_account
    const hasGuardianAccess = !!data.guardian
    setGuardianAccessEmail(data.guardian?.email || '')

    setStudentForm({
      full_name: data.full_name,
      home_location_id: data.home_location_id || '',
      avatar_url: data.avatar_url || '',
      date_of_birth: data.date_of_birth || '',
      dni: data.dni || '',
      phone: data.phone || '',
      email: data.email || data.self_account?.email || '',
      medical_notes: data.medical_notes || '',
      current_distance_m: data.current_distance_m ? String(data.current_distance_m) : '',
      division: data.division || '',
      gender: data.gender || '',
      level: data.level || '',
      dominant_hand: data.dominant_hand || '',
      has_own_bow: data.has_own_bow,
      assigned_bow: data.assigned_bow,
      bow_poundage: data.bow_poundage ? String(data.bow_poundage) : '',
      is_active: data.is_active,
      is_country_club_tiabaya_member: data.is_country_club_tiabaya_member,
    })

    const contact = resolveGuardianContact(data.guardian_contact, data.guardian)
    setGuardianForm({
      full_name: contact.full_name,
      email: contact.email || '',
      phone: contact.phone || '',
      dni: contact.dni || '',
      relationship: data.guardian?.relationship || 'Tutor',
    })

    setCreatedCodes({
      student_access_code: data.self_account?.access_code || null,
      guardian_access_code: data.guardian?.access_code || null,
    })

    setAccountMode(buildAccountMode(hasStudentAccess, hasGuardianAccess))
  }, [detailQuery.data, isNew])

  const showStudentAccountFields = accountMode !== 'guardian_only'
  const showGuardianFields = accountMode !== 'student_only'
  const computedAge = useMemo(
    () => calculateAge(studentForm.date_of_birth),
    [studentForm.date_of_birth]
  )
  const computedCategory = useMemo(
    () =>
      buildStudentCategory({
        dateOfBirth: studentForm.date_of_birth,
        division: studentForm.division,
        gender: studentForm.gender,
      }) || '',
    [studentForm.date_of_birth, studentForm.division, studentForm.gender]
  )

  const canSubmit = useMemo(() => {
    if (trialBookingId && (!trial.data || trial.data.linkedStudent !== undefined || accountMode !== 'student_only')) return false
    if (!studentForm.full_name.trim()) return false
    if (showStudentAccountFields && !studentForm.email.trim()) return false
    if (showGuardianFields && (!guardianForm.full_name.trim() || !(guardianAccessEmail || guardianForm.email).trim())) return false
    return true
  }, [accountMode, guardianAccessEmail, guardianForm.email, guardianForm.full_name, showGuardianFields, showStudentAccountFields, studentForm.email, studentForm.full_name, trial.data, trialBookingId])

  async function linkExistingStudent(studentId: string, studentName: string) {
    if (!trialBookingId || !trial.data || saving) return
    setSaving(true)
    try {
      if (!await confirm(`¿Vincular la prueba de ${trial.data.appointment.full_name} con la ficha de ${studentName}?`, { title: 'Vincular alumno', confirmLabel: 'Vincular ficha' })) return
      await linkAttendedIntroStudent(trialBookingId, studentId)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['intro-enrollment', trial.data.appointment.intro_client_id] }),
        queryClient.invalidateQueries({ queryKey: studentKeys.all }),
      ])
      router.replace(`/admin/alumnos/${studentId}`)
    } catch (error) {
      toast.push({ message: error instanceof Error ? error.message : 'No se pudo vincular el alumno.', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  async function uploadAvatar(file?: File) {
    if (!file) return

    try {
      setUploadingAvatar(true)
      const extension = file.name.split('.').pop() || 'jpg'
      const path = `avatars/${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await supabase.storage.from('avatars').upload(path, file, {
        cacheControl: '3600',
        upsert: false,
      })

      if (uploadError) throw uploadError

      const { data } = supabase.storage.from('avatars').getPublicUrl(path)
      setStudentForm((current) => ({ ...current, avatar_url: data.publicUrl }))
      toast.push({ message: 'Foto actualizada.', type: 'success' })
    } catch (error: any) {
      toast.push({ message: error.message || 'No se pudo subir la foto.', type: 'error' })
    } finally {
      setUploadingAvatar(false)
    }
  }

  async function submitForm() {
    if (saving) return
    setSaveError(null)
    if (!canSubmit) {
      toast.push({ message: 'Completa los campos obligatorios.', type: 'error' })
      return
    }

    setSaving(true)

    try {
      if (trialBookingId) {
        const found = await findIntroEnrollmentMatches(studentForm.full_name, studentForm.dni)
        setMatches(found)
        if (found.some(match => match.sameDni) || (found.length && differentPerson !== studentForm.full_name)) {
          document.getElementById('intro-enrollment-matches')?.scrollIntoView({ block: 'center' })
          toast.push({ message: 'Revisa las coincidencias antes de guardar.', type: 'error' })
          return
        }
      }
      const { data: refreshed } = await supabase.auth.refreshSession()
      const accessToken = refreshed.session?.access_token
      if (!accessToken) throw new Error('Sesión expirada. Vuelve a iniciar sesión.')

      const payload = {
        accountMode,
        ...(trialBookingId ? { introBookingId: trialBookingId } : {}),
        student: {
          full_name: studentForm.full_name,
          guardian_contact: normalizeGuardianContact(guardianForm),
          avatar_url: studentForm.avatar_url || null,
          date_of_birth: studentForm.date_of_birth || null,
          home_location_id: studentForm.home_location_id || null,
          dni: studentForm.dni || null,
          phone: studentForm.phone || null,
          email: studentForm.email || null,
          medical_notes: studentForm.medical_notes || null,
          current_distance_m: studentForm.current_distance_m ? Number(studentForm.current_distance_m) : null,
          division: studentForm.division || null,
          gender: studentForm.gender || null,
          category: computedCategory || null,
          level: studentForm.level || null,
          dominant_hand: studentForm.dominant_hand || null,
          has_own_bow: studentForm.has_own_bow,
          assigned_bow: studentForm.assigned_bow,
          bow_poundage: studentForm.bow_poundage ? Number(studentForm.bow_poundage) : null,
          is_active: studentForm.is_active,
          is_country_club_tiabaya_member: studentForm.is_country_club_tiabaya_member,
        },
        guardian: showGuardianFields
          ? guardianAccessPayload(normalizeGuardianContact(guardianForm)!, detailQuery.data?.guardian, guardianAccessEmail, guardianForm.relationship || 'Tutor')
          : null,
      }

      const response = await fetch('/api/admin/create-student', {
        method: isNew ? 'POST' : 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(isNew ? payload : { ...payload, studentId: id }),
      })

      const result = await response.json()

      if (!response.ok) {
        console.error('admin-student-save-error', JSON.stringify({
          status: response.status,
          result,
        }, null, 2))

        const errorMessage =
          typeof result?.error === 'string'
            ? result.error
            : result?.error?.message || 'No se pudo guardar el alumno.'

        throw new Error(errorMessage)
      }

      setCreatedCodes({
        student_access_code: result.student_access_code || null,
        guardian_access_code: result.guardian_access_code || null,
        guardian_reused: result.guardian_reused,
        guardian_created: result.guardian_created,
      })

      toast.push({
        message: isNew ? 'Alumno creado correctamente.' : 'Alumno actualizado.',
        type: 'success',
      })

      if (isNew && result.student_id) {
        await queryClient.invalidateQueries({ queryKey: studentKeys.all })
        if (trial.data) await queryClient.invalidateQueries({ queryKey: ['intro-enrollment', trial.data.appointment.intro_client_id] })
        await invalidateStudentBirthdayQueries(queryClient, result.student_id)
        router.replace(`/admin/alumnos/${result.student_id}`)
        return
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studentKeys.all }),
        queryClient.invalidateQueries({ queryKey: studentKeys.detail(id) }),
        invalidateStudentBirthdayQueries(queryClient, id),
        detailQuery.refetch(),
      ])
    } catch (error: any) {
      const message = error.message || 'No se pudo guardar el alumno.'
      setSaveError(message)
      toast.push({ message, type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
        <section className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex items-start gap-3">
              <button
                type="button"
                className="btn-ghost mt-1 !px-3"
                onClick={() => router.push(trialBookingId ? trialReturn : isNew ? '/admin/alumnos' : `/admin/alumnos/${id}`)}
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div>
                <p className="text-sm uppercase tracking-[0.2em] text-accent">{isNew ? 'Nuevo' : 'Edicion'}</p>
                <h1 className="mt-2 text-3xl font-bold text-textpri">
                  {trialBookingId ? 'Inscribir desde una clase de prueba' : isNew ? 'Alta de alumno' : 'Editar alumno'}
                </h1>
                <p className="mt-2 text-sm text-textsec">
                  {trialBookingId ? 'Revisa los datos de la prueba y completa la ficha y el acceso individual del alumno.' : 'Configura ficha tecnica, foto, cuenta del alumno y tutor desde una sola pantalla.'}
                </p>
              </div>
            </div>

            <button className="btn inline-flex items-center justify-center gap-2" onClick={submitForm} disabled={saving || !canSubmit}>
              <Save className="h-4 w-4" />
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
          {saveError && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{saveError}</p>}
        </section>

        {trialBookingId && <section id="intro-enrollment-matches" className="scroll-mt-20 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
          {trial.isLoading ? <p>Cargando datos de la prueba…</p>
            : trial.isError ? <p role="alert">{trial.error.message}</p>
            : trial.data?.linkedStudent ? <button type="button" className="min-h-11 font-semibold underline" onClick={() => router.push(`/admin/alumnos/${trial.data!.linkedStudent}`)}>Ver ficha ya vinculada</button>
            : trial.data?.linkedStudent === null ? <p>Revisa el vínculo anterior de esta prueba.</p>
            : <><h2 className="font-bold">Coincidencias en Alumnos</h2>
              {matches.length ? <>
                <ul className="mt-2 space-y-2">{matches.map(match => <li key={match.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-1">
                  <span>{match.full_name} <span className="text-xs text-slate-600">· {match.sameDni ? 'Mismo DNI' : 'Mismo nombre'}</span></span>
                  <div className="flex flex-wrap items-center gap-3">
                    <Link href={`/admin/alumnos/${match.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-xs font-semibold text-blue-800 underline">Revisar ficha</Link>
                    <button type="button" className="btn-outline min-h-11" disabled={saving} onClick={() => void linkExistingStudent(match.id, match.full_name)}>Vincular ficha</button>
                  </div>
                </li>)}</ul>
                {!matches.some(match => match.sameDni) && <label className="mt-3 flex min-h-11 items-center gap-2"><input type="checkbox" checked={differentPerson === studentForm.full_name} onChange={event => setDifferentPerson(event.target.checked ? studentForm.full_name : '')} />Es otra persona con el mismo nombre</label>}
              </> : <p className="mt-1">Al guardar, se comprueba si ya hay una ficha con el mismo nombre o DNI.</p>}
            </>}
        </section>}

        {trialBookingId && (!trial.data || trial.data.linkedStudent !== undefined) ? null : !isNew && detailQuery.isLoading ? (
          <div className="card p-8 text-center text-textsec">Cargando datos del alumno...</div>
        ) : !isNew && detailQuery.error && !detailQuery.data ? (
          <div className="card p-8 text-center">
            <p className="text-danger">{detailQuery.error instanceof Error ? detailQuery.error.message : 'No se pudo cargar el alumno.'}</p>
            <button className="btn mt-4" onClick={() => router.push('/admin/alumnos')}>
              Volver al listado
            </button>
          </div>
        ) : (
          <>
            <section className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
              <div className="space-y-6">
                <div className="rounded-3xl border border-white/10 bg-card p-5">
                  <h2 className="text-lg font-semibold text-textpri">Foto y datos base</h2>
                  <div className="mt-4 flex flex-col gap-5 sm:flex-row sm:items-start">
                    <div className="flex flex-col items-center gap-3">
                      <div className="h-24 w-24 overflow-hidden rounded-full bg-white/10">
                        {studentForm.avatar_url ? (
                          <Image
                            src={studentForm.avatar_url}
                            alt={studentForm.full_name || 'Alumno'}
                            width={96}
                            height={96}
                            unoptimized
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="grid h-full w-full place-items-center text-xs text-textsec">Sin foto</div>
                        )}
                      </div>
                      <label className="btn-outline inline-flex cursor-pointer items-center gap-2 text-sm">
                        <ImagePlus className="h-4 w-4" />
                        {uploadingAvatar ? 'Subiendo...' : 'Cambiar foto'}
                        <input type="file" accept="image/*" className="hidden" onChange={(event) => uploadAvatar(event.target.files?.[0])} />
                      </label>
                    </div>

                    <div className="grid flex-1 gap-4 sm:grid-cols-2">
                      <StudentLocationSelect value={studentForm.home_location_id} onChange={(value) => setStudentForm((current) => ({ ...current, home_location_id: value }))} disabled={saving} />
                      <div className="grid gap-2 sm:col-span-2">
                        <label className="text-sm text-textsec">Nombre completo</label>
                        <input
                          className="input"
                          value={studentForm.full_name}
                          onChange={(event) => setStudentForm((current) => ({ ...current, full_name: event.target.value }))}
                        />
                      </div>
                      <div className="grid gap-2">
                        <label className="text-sm text-textsec">Fecha de nacimiento</label>
                        <input
                          type="date"
                          className="input"
                          value={studentForm.date_of_birth}
                          onChange={(event) => setStudentForm((current) => ({ ...current, date_of_birth: event.target.value }))}
                        />
                      </div>
                      <StudentDniInput value={studentForm.dni} onChange={(dni) => setStudentForm((current) => ({ ...current, dni }))} />
                      <div className="grid gap-2">
                        <label className="text-sm text-textsec">Edad</label>
                        <input
                          className="input"
                          value={computedAge !== null ? `${computedAge} años` : ''}
                          readOnly
                          placeholder="Se calcula con la fecha de nacimiento"
                        />
                      </div>
                      <div className="grid gap-2">
                        <label className="text-sm text-textsec">Telefono</label>
                        <input
                          className="input"
                          value={studentForm.phone}
                          onChange={(event) => setStudentForm((current) => ({ ...current, phone: event.target.value }))}
                        />
                      </div>
                      {trialBookingId ? <p className="text-sm text-textsec">Acceso individual del alumno</p> : isNew ? <div className="grid gap-2">
                        <label className="text-sm text-textsec">Estado</label>
                        <select
                          className="input"
                          value={String(studentForm.is_active)}
                          onChange={(event) => setStudentForm((current) => ({ ...current, is_active: event.target.value === 'true' }))}
                        >
                          <option value="true">Activo</option>
                          <option value="false">Inactivo</option>
                        </select>
                      </div> : <div className="grid gap-2">
                        <p className="text-sm text-textsec">Acceso a la plataforma</p>
                        <p className="text-sm">Las cuentas vencidas y en pausa pueden ingresar. Para desactivar el acceso, marca al alumno como inactivo desde su ficha.</p>
                      </div>}
                    </div>
                  </div>
                </div>

                <div className="rounded-3xl border border-white/10 bg-card p-5">
                  <h2 className="text-lg font-semibold text-textpri">Configuracion tecnica</h2>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="grid gap-2">
                      <label className="text-sm text-textsec">Distancia actual</label>
                      <select
                        className="input"
                        value={studentForm.current_distance_m}
                        onChange={(event) => setStudentForm((current) => ({ ...current, current_distance_m: event.target.value }))}
                      >
                        <option value="">Sin asignar</option>
                        {DISTANCES.map((distance) => (
                          <option key={distance} value={distance}>
                            {distance} m
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid gap-2">
                      <label className="text-sm text-textsec">Libraje actual</label>
                      <input
                        type="number"
                        min={0}
                        className="input"
                        value={studentForm.bow_poundage}
                        onChange={(event) => setStudentForm((current) => ({ ...current, bow_poundage: event.target.value }))}
                      />
                    </div>
                    <div className="grid gap-2">
                      <label className="text-sm text-textsec">División</label>
                      <select
                        className="input"
                        value={studentForm.division}
                        onChange={(event) => setStudentForm((current) => ({ ...current, division: event.target.value }))}
                      >
                        <option value="">Sin definir</option>
                        {STUDENT_DIVISIONS.map((division) => (
                          <option key={division} value={division}>
                            {division}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid gap-2">
                      <label className="text-sm text-textsec">Género</label>
                      <select
                        className="input"
                        value={studentForm.gender}
                        onChange={(event) => setStudentForm((current) => ({ ...current, gender: event.target.value }))}
                      >
                        <option value="">Sin definir</option>
                        {STUDENT_GENDERS.map((gender) => (
                          <option key={gender} value={gender}>
                            {gender}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid gap-2">
                      <label className="text-sm text-textsec">Categoría</label>
                      <input
                        className="input"
                        value={computedCategory}
                        readOnly
                        placeholder="Se compone con división, año de nacimiento y género"
                      />
                    </div>
                    <div className="grid gap-2">
                      <label className="text-sm text-textsec">Nivel</label>
                      <input
                        className="input"
                        value={studentForm.level}
                        onChange={(event) => setStudentForm((current) => ({ ...current, level: event.target.value }))}
                      />
                    </div>
                    <div className="grid gap-2">
                      <label className="text-sm text-textsec">Mano dominante</label>
                      <select
                        className="input"
                        value={studentForm.dominant_hand}
                        onChange={(event) => setStudentForm((current) => ({ ...current, dominant_hand: event.target.value }))}
                      >
                        <option value="">Sin definir</option>
                        <option value="right">Derecha</option>
                        <option value="left">Izquierda</option>
                        <option value="ambidextrous">Ambidiestro</option>
                      </select>
                    </div>
                    <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-bg/40 p-4 text-sm text-textpri">
                      <input
                        type="checkbox"
                        checked={studentForm.has_own_bow}
                        onChange={(event) =>
                          setStudentForm((current) => ({
                            ...current,
                            has_own_bow: event.target.checked,
                            assigned_bow: event.target.checked ? false : current.assigned_bow,
                          }))
                        }
                      />
                      Usa arco propio
                    </label>
                    <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-bg/40 p-4 text-sm text-textpri">
                      <input
                        type="checkbox"
                        checked={studentForm.assigned_bow}
                        onChange={(event) =>
                          setStudentForm((current) => ({
                            ...current,
                            assigned_bow: event.target.checked,
                            has_own_bow: event.target.checked ? false : current.has_own_bow,
                          }))
                        }
                      />
                      Tiene arco asignado
                    </label>
                    <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-bg/40 p-4 text-sm text-textpri">
                      <input
                        type="checkbox"
                        checked={studentForm.is_country_club_tiabaya_member}
                        onChange={(event) =>
                          setStudentForm((current) => ({
                            ...current,
                            is_country_club_tiabaya_member: event.target.checked,
                          }))
                        }
                      />
                      Afiliado al Country Club Tiabaya
                    </label>
                    <div className="grid gap-2 sm:col-span-2">
                      <label className="text-sm text-textsec">Notas medicas o restricciones</label>
                      <textarea
                        className="input min-h-28 resize-y"
                        value={studentForm.medical_notes}
                        onChange={(event) => setStudentForm((current) => ({ ...current, medical_notes: event.target.value }))}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-6">
                <div className="rounded-3xl border border-white/10 bg-card p-5">
                  <h2 className="text-lg font-semibold text-textpri">Accesos</h2>
                  <div className="mt-4 grid gap-4">
                    <div className="grid gap-2">
                      <label className="text-sm text-textsec">Modo de cuenta</label>
                      <select
                        className="input"
                        value={accountMode}
                        onChange={(event) => setAccountMode(event.target.value as AccountMode)}
                      >
                        <option value="guardian_only">Solo tutor</option>
                        <option value="student_only">Solo alumno</option>
                        <option value="student_and_guardian">Alumno y tutor</option>
                      </select>
                    </div>

                    {showStudentAccountFields && (
                      <div className="rounded-2xl border border-white/10 bg-bg/40 p-4">
                        <div className="flex items-center gap-2 text-sm font-medium text-textpri">
                          <UserRound className="h-4 w-4 text-textsec" />
                          Cuenta del alumno
                        </div>
                        <div className="mt-3 grid gap-3">
                          <div className="grid gap-2">
                            <label className="text-sm text-textsec">Email de acceso</label>
                            <input
                              className="input"
                              value={studentForm.email}
                              onChange={(event) => setStudentForm((current) => ({ ...current, email: event.target.value }))}
                            />
                          </div>
                          <div className="flex items-center gap-2 rounded-full bg-white/5 px-3 py-2 text-xs text-textpri">
                            <KeyRound className="h-3 w-3 text-textsec" />
                            {createdCodes?.student_access_code || 'Se generara al guardar'}
                          </div>
                        </div>
                      </div>
                    )}

                    {(
                      <div className="rounded-2xl border border-white/10 bg-bg/40 p-4">
                        <div className="flex items-center gap-2 text-sm font-medium text-textpri">
                          <ShieldCheck className="h-4 w-4 text-textsec" />
                          Tutor
                        </div>
                        <p className="mt-2 text-xs text-textsec">Datos del responsable para contacto y boletas.{!showGuardianFields && ' Guardarlos no crea una cuenta de acceso para el tutor.'}</p>
                        <div className="mt-3 grid gap-3">
                          <div className="grid gap-2">
                            <label className="text-sm text-textsec">Nombre del tutor</label>
                            <input
                              className="input"
                              value={guardianForm.full_name}
                              onChange={(event) => setGuardianForm((current) => ({ ...current, full_name: event.target.value }))}
                            />
                          </div>
                          <div className="grid gap-2">
                            <label className="text-sm text-textsec">Email de contacto del tutor</label>
                            <input
                              className="input"
                              value={guardianForm.email}
                              onChange={(event) => setGuardianForm((current) => ({ ...current, email: event.target.value }))}
                            />
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="grid gap-2">
                              <label className="text-sm text-textsec">Telefono</label>
                              <input
                                className="input"
                                value={guardianForm.phone}
                                onChange={(event) => setGuardianForm((current) => ({ ...current, phone: event.target.value }))}
                              />
                            </div>
                            <GuardianDniInput value={guardianForm.dni} onChange={(value) => setGuardianForm((current) => ({ ...current, dni: value }))} />
                          </div>
                          <div className="grid gap-2">
                            <label className="text-sm text-textsec">Relacion</label>
                            <input
                              className="input"
                              value={guardianForm.relationship}
                              onChange={(event) => setGuardianForm((current) => ({ ...current, relationship: event.target.value }))}
                            />
                          </div>
                          {showGuardianFields && <label className="grid gap-2 text-sm text-textsec">Email de acceso del tutor
                            <input className="input" type="email" value={guardianAccessEmail} readOnly={Boolean(detailQuery.data?.guardian)} placeholder="Usa otro correo si el alumno ya tiene acceso con el de contacto" onChange={(event) => setGuardianAccessEmail(event.target.value)} />
                          </label>}
                          {showGuardianFields && <div className="flex items-center gap-2 rounded-full bg-white/5 px-3 py-2 text-xs text-textpri">
                            <KeyRound className="h-3 w-3 text-textsec" />
                            {createdCodes?.guardian_access_code || 'Se generara o reutilizara al guardar'}
                          </div>}
                          {createdCodes?.guardian_reused && (
                            <p className="text-xs text-textsec">Se reutilizara la cuenta existente del tutor para este alumno.</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {!isNew && detailQuery.data?.active_membership && (
                  <div className="rounded-3xl border border-white/10 bg-card p-5">
                    <h2 className="text-lg font-semibold text-textpri">Membresia activa</h2>
                    <div className="mt-4 rounded-2xl border border-white/10 bg-bg/40 p-4">
                      <p className="font-medium text-textpri">{detailQuery.data.active_membership.custom_name}</p>
                      <p className="mt-2 text-sm text-textsec">
                        {detailQuery.data.active_membership.classes_remaining} clases restantes · vence {detailQuery.data.active_membership.end_date || 'sin fecha'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {saveError && <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{saveError}</p>}
            <div className="flex flex-col gap-3 sm:flex-row">
              <button className="btn inline-flex items-center justify-center gap-2" onClick={submitForm} disabled={saving || !canSubmit}>
                <Save className="h-4 w-4" />
                {saving ? 'Guardando...' : 'Guardar cambios'}
              </button>
              <button className="btn-outline" onClick={() => router.push(trialBookingId ? trialReturn : isNew ? '/admin/alumnos' : `/admin/alumnos/${id}`)}>
                Cancelar
              </button>
            </div>
          </>
        )}
    </div>
  )
}
