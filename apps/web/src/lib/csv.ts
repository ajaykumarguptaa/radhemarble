export type CsvRow = Record<string, unknown>
/** Text that a spreadsheet would run as a formula is stored as plain text. */
const cell = (v: unknown) => { const s = String(v ?? ''); return `"${(/^[=+@-]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s).replace(/"/g, '""')}"` }
export function downloadCsv(name: string, rows: CsvRow[]) {
  const cols = Object.keys(rows[0] ?? {}), url = URL.createObjectURL(new Blob(['\ufeff' + [cols, ...rows.map((r) => cols.map((c) => r[c]))].map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }))
  Object.assign(document.createElement('a'), { href: url, download: name }).click(); URL.revokeObjectURL(url)
}
/** Reads comma, semicolon or tab separated files, with quoted cells, as saved by Excel and Google Sheets. */
export function parseCsv(text: string): Record<string, string>[] {
  const src = text.replace(/^\ufeff/, ''), first = src.split(/\r?\n/, 1)[0] ?? '', sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0]!
  const rows: string[][] = [[]]; let cur = '', quoted = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!
    if (quoted) { if (c !== '"') cur += c; else if (src[i + 1] === '"') { cur += '"'; i++ } else quoted = false }
    else if (c === '"') quoted = true
    else if (c === sep) { rows.at(-1)!.push(cur); cur = '' }
    else if (c === '\n') { rows.at(-1)!.push(cur); cur = ''; rows.push([]) }
    else if (c !== '\r') cur += c
  }
  rows.at(-1)!.push(cur)
  const [head = [], ...body] = rows, keys = head.map((h) => h.trim())
  return body.filter((r) => r.some((x) => x.trim())).map((r) => Object.fromEntries(keys.map((k, n) => [k, (r[n] ?? '').trim().replace(/^'(?=[=+@-])/, '')])))
}
