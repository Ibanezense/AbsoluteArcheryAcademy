export default function StudentDniInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const invalid = value.trim() !== '' && !/^\d{8}$/.test(value.trim())
  return <div className="grid gap-2">
    <label htmlFor="student-dni" className="text-sm text-textsec">DNI</label>
    <input id="student-dni" className="input" value={value} maxLength={8} inputMode="numeric"
      aria-invalid={invalid} aria-describedby={invalid ? 'student-dni-error' : undefined}
      onChange={(event) => onChange(event.target.value)} />
    {invalid && <p id="student-dni-error" className="text-sm font-medium text-red-700">El DNI debe tener exactamente 8 dígitos.</p>}
  </div>
}
