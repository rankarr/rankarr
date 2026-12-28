import { appName } from '../../lib/house.ts'
import { useDb } from '../utils/ctx'
export const escaped = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', (html) => { const name = escaped(appName(useDb())); html.head.push(`<title>${name}</title><meta name="application-name" content="${name}">`) })
})
