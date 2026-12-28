import { wrong } from '../../lib/settings.ts'
// Says at the start what is missing or not understood, instead of only refusing people later.
export default defineNitroPlugin(() => {
  const E = process.env
  const needed = E.ADMIN === '1' ? ['ADMIN_ORIGIN', 'ADMIN_PROXY', 'ADMIN_USERNAME', 'ADMIN_PASSWORD'] : ['PUBLIC_ORIGIN', 'TRUSTED_PROXY', 'ACCESS_ISSUER', 'ACCESS_AUD']
  for (const k of needed) if (!E[k]) console.log(`not set: ${k}. ${E.ADMIN === '1' ? 'The admin page stays shut' : 'Nobody gets in'} without it (README "Settings")`)
  for (const w of wrong) console.log(w)
})
