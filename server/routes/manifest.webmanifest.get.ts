// What a phone puts on its home screen. Made here, because the name is a setting.
import { appName } from '../../lib/house.ts'
import { useDb } from '../utils/ctx'
const icon = (size: number, purpose = 'any') => ({ src: `/icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose })
export default defineEventHandler((event) => {
  setHeader(event, 'Content-Type', 'application/manifest+json')
  const name = appName(useDb())
  return { name, short_name: name, start_url: '/', scope: '/', display: 'standalone', background_color: '#15121b', theme_color: '#15121b', icons: [icon(192), icon(512), icon(512, 'maskable')] }
})
