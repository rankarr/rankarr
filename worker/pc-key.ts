// The key for the computer the TV shows (docs/tv-computer.md), once: node worker/pc-key.ts. PC_KEY goes in .env: keep it to yourself.
// The other line goes to the computer and is no secret.
import { keys } from './pc.ts'
const k = keys(); console.log(`PC_KEY=${k.ours}`); console.error(`For the computer: ${k.theirs}`)
