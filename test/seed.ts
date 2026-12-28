// Fills an empty folder with the made-up house, for the demo: node test/seed.ts DATADIR
import { open } from './house.ts'
open(process.argv[2]!, 'casey@example.com').close()
