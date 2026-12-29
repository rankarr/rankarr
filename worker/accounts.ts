// Who is who in Jellyfin and Seerr: by Jellyfin's own id for a user, which Seerr knows too. A user name can change, and somebody else can get
// it afterwards. By name only when that id is gone, for a user who was removed in Jellyfin and made again.
import { all, run, TV_USER, type DB } from '../lib/db.ts'
import { forgetAll, plainId, SIGN_IN } from '../lib/signin.ts'
import type { Jellyfin, Seerr } from './apps.ts'

type JfUser = Awaited<ReturnType<Jellyfin['users']>>[number]; type SeerrUser = Awaited<ReturnType<Seerr['users']>>[number]
const people = (db: DB) => all<{ id: string, jellyfin: string | null }>(db, 'SELECT id, jellyfin FROM people')

export async function inJellyfin(db: DB, jf: Jellyfin): Promise<{ users: JfUser[], of: Map<string, JfUser> }> {
  const users = await jf.users(); const of = new Map<string, JfUser>(); const by = new Map(users.map(u => [plainId(u.id), u])); const them = people(db)
  const taken = new Set(them.map(p => p.jellyfin).filter(j => j !== null && by.has(j)))
  for (const p of them) {
    let u = p.jellyfin ? by.get(p.jellyfin) : undefined
    if (!u) {   // removed in Jellyfin and made again; or here since before Rankarr kept that id
      u = users.find(u => u.name.toLowerCase() === p.id && !taken.has(plainId(u.id)))
      if (u) {
        taken.add(plainId(u.id)); run(db, 'UPDATE people SET jellyfin = ? WHERE id = ?', plainId(u.id), p.id)
        // Made again, or is it somebody else who has that name now? With a Jellyfin password that is who gets in, so somebody has to say.
        if (p.jellyfin && SIGN_IN !== 'cloudflare') { run(db, 'UPDATE people SET shut = 1 WHERE id = ?', p.id); forgetAll(db, p.id); console.log(`${p.id} is another user in Jellyfin than before. Is it the same person? Then tick "Enabled" on the admin page`) }
      }
    }
    if (u) of.set(p.id, u)
  }
  return { users, of }
}
// For the admin page: whom could be enabled. The TV's own user is nobody.
export function listUsers(db: DB, users: JfUser[]) {
  run(db, "INSERT OR REPLACE INTO meta VALUES ('jellyfin-users', ?)", JSON.stringify(users.filter(u => u.name.toLowerCase() !== TV_USER).map(u => ({ id: plainId(u.id), name: u.name, off: u.off })).sort((a, b) => a.name.localeCompare(b.name))))
}
// Switched off or removed in Jellyfin: out here too, and no notifications any more.
export function putOut(db: DB, { users, of }: { users: JfUser[], of: Map<string, JfUser> }): string[] {
  if (!users.length) return []   // that would be Jellyfin's mistake
  const out = all<{ person: string }>(db, 'SELECT person FROM sessions UNION SELECT person FROM phones').map(s => s.person).filter(p => of.get(p)?.off !== false)
  for (const p of out) forgetAll(db, p)
  return out
}
// Somebody Seerr has no Jellyfin id for, or Rankarr hasn't yet, goes by name.
export async function inSeerr(db: DB, sr: Seerr): Promise<Map<string, SeerrUser>> {
  const users = await sr.users(); const of = new Map<string, SeerrUser>()
  for (const p of people(db)) {
    const u = users.find(u => p.jellyfin && u.jellyfin === p.jellyfin) ?? users.find(u => (!p.jellyfin || !u.jellyfin) && u.name.toLowerCase() === p.id)
    if (u) of.set(p.id, u)
  }
  return of
}
export const mayRequest = (of: Map<string, SeerrUser>) => [...of].filter(([, u]) => u.mayRequest).map(([who]) => who)
