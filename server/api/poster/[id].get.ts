import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { one } from '../../../lib/db.ts'
const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
export default route(async ({ db, event }) => {
  const id = int(Number(getRouterParam(event, 'id')))
  try {
    const img = await readFile(join(DATA, 'posters', `${id}.jpg`))
    setHeaders(event, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=604800' })
    return img
  } catch { /* no poster: draw one from the title */ }
  const name = (one(db, 'SELECT name FROM titles WHERE id = ?', id)?.name ?? '?') as string
  const lines: string[] = ['']
  for (const w of name.split(/\s+/)) (lines.at(-1)! + w).length > 11 && lines.at(-1) ? lines.push(w) : lines[lines.length - 1] = `${lines.at(-1)} ${w}`.trim()
  const hue = (id * 67) % 360
  setHeader(event, 'Content-Type', 'image/svg+xml')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="hsl(${hue} 34% 24%)"/><circle cx="${40 + (id * 31) % 120}" cy="86" r="62" fill="hsl(${(hue + 40) % 360} 46% 42%)"/><path d="M0 170L200 ${120 + (id * 13) % 60}V300H0z" fill="hsl(${hue} 38% 15%)"/>${(getQuery(event).bare ? [] : lines).slice(0, 4).map((l, i, a) => `<text x="16" y="${276 - (a.length - 1 - i) * 26}" font-family="system-ui,sans-serif" font-size="22" font-weight="700" fill="#fff">${esc(l)}</text>`).join('')}</svg>`
})
