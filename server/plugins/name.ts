import { APP, WESTERN } from '../../lib/name.ts'
export const escaped = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', (html) => { html.head.push(`<title>${escaped(APP)}</title><meta name="application-name" content="${escaped(APP)}"><meta name="western-name" content="${escaped(WESTERN)}">`) })
})
