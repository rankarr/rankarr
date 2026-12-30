// Pairs Rankarr with an LG TV, once: node worker/lg-pair.ts ADDRESS, with the TV on and showing the computer. README "Turning the TV on".
// Prints the four settings for .env. The last one is a key to the TV: keep it to yourself.
import { talk } from './lg.ts'
const host = process.argv[2]
if (!host) { console.error('Which address does the TV have? node worker/lg-pair.ts ADDRESS'); process.exit(1) }
try {
  const t = await talk(host, '', { prompt: () => console.error('The TV asks whether this is all right. Accept it with the remote.') })
  const app = String((await t.ask('com.webos.applicationManager/getForegroundAppInfo')).appId ?? ''); const n = await t.ask('com.webos.service.connectionmanager/getinfo'); t.end()
  const input = /hdmi(\d)$/.exec(app)?.[1]
  if (!input) console.error('The TV isn\'t showing an HDMI input now: fill in LG_INPUT yourself, such as HDMI_3.')
  console.error('With the TV on a cable, use the first LG_MAC; on Wi-Fi, use the other one.')
  console.log(`LG_HOST=${host}\nLG_MAC=${n.wiredInfo?.macAddress ?? ''}\n# LG_MAC=${n.wifiInfo?.macAddress ?? ''}\nLG_INPUT=${input ? `HDMI_${input}` : ''}\nLG_KEY=${t.key}`)
} catch (e) { console.error(`That didn't work: ${e instanceof Error ? e.message : e}`); process.exit(1) }
