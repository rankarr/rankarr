// All of Rankarr in one container: the pages (8080), the admin page (8081) and the worker (8082, only for its health check), as three
// processes. Each gets its own settings and no others, the same as in compose.hardened.yml, which gives each a container of its own.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { open } from './lib/db.ts'

type Env = Record<string, string | undefined>
const ALL = ['PATH', 'HOME', 'TZ', 'NODE_ENV', 'DATA_DIR', 'OWNER', 'OWNER_EMAIL', 'APP_NAME', 'PUSH_DEMO']
export const WEB = ['PUBLIC_ORIGIN', 'TRUSTED_PROXY', 'ACCESS_ISSUER', 'ACCESS_AUD', 'LOW_UNDER_TB', 'SOURCE_URL']
export const ADMIN = ['ADMIN_ORIGIN', 'ADMIN_PROXY', 'ADMIN_USERNAME', 'ADMIN_PASSWORD']
const NOT_THE_WORKER = [...WEB.filter(k => !['PUBLIC_ORIGIN', 'LOW_UNDER_TB'].includes(k)), ...ADMIN, 'ADMIN']
export function parts(env: Env): { name: string, file: string, env: Env }[] {
  const only = (names: string[], more: Env): Env => ({ ...Object.fromEntries([...ALL, ...names].filter(k => env[k] !== undefined).map(k => [k, env[k]])), ...more })
  return [
    { name: 'web', file: '.output/server/index.mjs', env: only(WEB, { PORT: '8080' }) },
    { name: 'admin', file: '.output/server/index.mjs', env: only(ADMIN, { ADMIN: '1', PORT: '8081' }) },
    { name: 'worker', file: 'worker/index.ts', env: only(Object.keys(env).filter(k => !NOT_THE_WORKER.includes(k)), { PORT: '8082' }) },
  ]
}

if (import.meta.main) {
  const E = process.env
  // Made here first, so that the three don't all make a new database at once, and a missing OWNER is said once.
  try { open(E.DATA_DIR ?? '/data', { user: E.OWNER, email: E.OWNER_EMAIL }).close() }
  catch (e) { console.log(e instanceof Error ? e.message : e); process.exit(1) }
  let ending = false; let left = 0
  const running = parts(E).map((p) => {
    const child = spawn(process.execPath, [p.file], { cwd: fileURLToPath(new URL('.', import.meta.url)), env: p.env as NodeJS.ProcessEnv, stdio: 'inherit' }); left++
    child.on('exit', (code, signal) => {
      left--
      if (!ending) { console.log(`${p.name} stopped by itself (${signal ?? code}): everything stops, for Docker to start it again`); end(1) }
      if (!left) process.exit()
    })
    return child
  })
  // One without the others is no use, and looks as if it works.
  const end = (code: number) => {
    if (ending) return
    ending = true; process.exitCode = code; for (const c of running) c.kill('SIGTERM')
    setTimeout(() => { for (const c of running) c.kill('SIGKILL') }, 8000).unref()   // Docker waits ten seconds
  }
  for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => end(0))
}
