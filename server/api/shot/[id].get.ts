import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
// A picture for a title's window, kept by the worker: n is the episode, 0 what lies behind the trailer.
export default route(async ({ event }) => {
  const id = int(Number(getRouterParam(event, 'id'))); const n = int(Number(getQuery(event).n))
  const img = await readFile(join(DATA, 'shots', `${id}-${n}.jpg`)).catch(() => { throw createError({ statusCode: 404, statusMessage: 'Not found' }) })
  setHeaders(event, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' })
  return img
})
