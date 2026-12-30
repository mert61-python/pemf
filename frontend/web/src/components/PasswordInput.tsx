// Author: mertaygn, cglrgrkn
/** Etiketli şifre kutusu + hata satırı (2.4.5 #39, Y808): hata kutunun altında durur ve ekran okuyucu kutuyla birlikte okur. */
import { useId } from 'react'

export default function PasswordInput({ label, value, onChange, error, visible = false, autoComplete, disabled, testId }: {
  label: string
  value: string
  onChange: (v: string) => void
  error?: string
  visible?: boolean
  autoComplete: 'current-password' | 'new-password'
  disabled?: boolean
  testId: string
}) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-base font-bold">{label}</label>
      <input
        id={id} data-testid={testId} type={visible ? 'text' : 'password'} autoComplete={autoComplete} className="input"
        value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-hata` : undefined}
      />
      {error && <p id={`${id}-hata`} role="alert" className="mt-1.5 text-base text-danger">{error}</p>}
    </div>
  )
}
