import { buildJwplcUploadMeta } from '../network-upload'

describe('buildJwplcUploadMeta', () => {
  it('names the entry after the project and stamps local time', () => {
    const date = new Date('2026-12-08T15:00:00Z')
    const meta = buildJwplcUploadMeta({
      snapshotMetadata: JSON.stringify({ projectName: 'Test435' }),
      md5: 'abc',
      editorVersion: '4.4.0-jwplc.1',
      date,
    })
    expect(meta).toMatchObject({ proyecto: 'Test435', md5: 'abc', editor: '4.4.0-jwplc.1' })
    expect(meta.fecha_pc_unix).toBe(date.getTime() / 1000 - date.getTimezoneOffset() * 60)
  })

  it('tolerates missing or malformed snapshot metadata', () => {
    const date = new Date(0)
    expect(buildJwplcUploadMeta({ editorVersion: 'x', date }).proyecto).toBe('')
    expect(buildJwplcUploadMeta({ snapshotMetadata: '{oops', editorVersion: 'x', date }).proyecto).toBe('')
  })
})
