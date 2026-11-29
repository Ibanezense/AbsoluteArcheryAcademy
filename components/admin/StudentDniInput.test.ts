import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import StudentDniInput from './StudentDniInput'

it('explains an incomplete DNI beside the field', () => {
  const html = renderToStaticMarkup(createElement(StudentDniInput, { value: '1234567', onChange: () => {} }))
  expect(html).toContain('El DNI debe tener exactamente 8 dígitos.')
  expect(html).toContain('aria-invalid="true"')
})

it('accepts an empty DNI or eight digits', () => {
  for (const value of ['', '01234567']) {
    const html = renderToStaticMarkup(createElement(StudentDniInput, { value, onChange: () => {} }))
    expect(html).not.toContain('El DNI debe tener exactamente 8 dígitos.')
  }
})
