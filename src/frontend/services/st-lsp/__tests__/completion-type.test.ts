import { parseScopedCompletionType } from '../completion-type'

describe('parseScopedCompletionType', () => {
  it('returns the type after the last colon', () => {
    expect(parseScopedCompletionType('BOOL')).toBe('BOOL')
    expect(parseScopedCompletionType('VAR_OUTPUT Q : BOOL')).toBe('BOOL')
    expect(parseScopedCompletionType('(variable) TON0 : TON')).toBe('TON')
  })

  it('keeps the leading identifier of a length-qualified type', () => {
    expect(parseScopedCompletionType('STRING[80]')).toBe('STRING')
  })

  it('keeps the bounds and element type of an inline array', () => {
    expect(parseScopedCompletionType('ARRAY [0..124] OF WORD')).toBe('ARRAY[0..124] OF WORD')
    expect(parseScopedCompletionType('ARRAY [1..2, 0..3] OF REAL')).toBe('ARRAY[1..2,0..3] OF REAL')
  })

  it('returns undefined for an empty detail', () => {
    expect(parseScopedCompletionType(undefined)).toBeUndefined()
    expect(parseScopedCompletionType('   ')).toBeUndefined()
  })
})
