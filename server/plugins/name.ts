import { appName } from '../../lib/house.ts'
import { useDb } from '../utils/ctx'
import { escaped } from '../utils/signin'
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', (html) => { const name = escaped(appName(useDb())); html.head.push(`<title>${name}</title><meta name="application-name" content="${name}">`) })
})
