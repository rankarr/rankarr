import { wrong } from '../../lib/settings.ts'
import { origins, SIGN_IN } from '../../lib/signin.ts'
// Says at the start what is missing or not understood, instead of only refusing people later.
export default defineNitroPlugin(() => {
  const E = process.env
  const needed = E.ADMIN === '1' ? ['ADMIN_ORIGIN', 'ADMIN_USERNAME', 'ADMIN_PASSWORD'] : ['PUBLIC_ORIGIN', ...SIGN_IN === 'cloudflare' ? ['TRUSTED_PROXY', 'ACCESS_ISSUER', 'ACCESS_AUD'] : []]
  for (const k of needed) if (!E[k]) console.log(`not set: ${k}. ${E.ADMIN === '1' ? 'The admin page stays shut' : 'Nobody gets in'} without it (README "Settings")`)
  const at = E.ADMIN === '1' ? 'ADMIN_ORIGIN' : 'PUBLIC_ORIGIN'
  if (E[at] && !origins(E[at]).length) console.log(`${at} is not understood: the address as people type it, with http:// or https:// in front`)
  if (!SIGN_IN) console.log('SIGN_IN is not understood: jellyfin or cloudflare. Nobody gets in without it')
  for (const w of wrong) console.log(w)
})
