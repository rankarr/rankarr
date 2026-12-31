# The computer at the TV

Optional. Play on TV needs the player open on the computer that the TV shows. If you set this up, Rankarr also:

- wakes the computer if it is off, waits until it has started (three minutes at most), and then plays;
- starts the player if it is closed;
- brings the player to the front before it plays or resumes something.

If something else is playing or full screen on that computer, Rankarr leaves it alone and says so.

## What you need

A small program on that computer. It listens on a port on your home network, and does those things when Rankarr asks. **Rankarr doesn't come with one**: how to find the player, and what counts as busy, is different on every computer. What it has to answer is below; it fits in a short script.

1. Run `docker compose exec rankarr-worker node worker/pc-key.ts` (with `compose.example.yml` the container is called `rankarr`). It prints two lines.
2. `PC_KEY` goes in `.env`, with `PC_HOST` and `PC_MAC`, the computer's address and MAC address. Keep `PC_KEY` to yourself. Give the computer a fixed address in your router. Then run `docker compose up -d`.
3. The line "For the computer" goes to the program. It is no secret: with it, the program can check that a request comes from Rankarr, but nobody can make one.
4. To wake the computer, turn on Wake-on-LAN in its BIOS and its operating system. The computer has to sign in and start the program by itself. The packet that wakes it needs the second network described in the README under "Turning the TV on".

## What is said

One question for each TCP connection, on port 8770 (`PC_PORT`). Every line ends in a newline.

1. The computer: `rankarr-tv 1 NUMBER`. NUMBER is 32 hexadecimal digits, random, and new for every connection.
2. Rankarr: `look SIGNATURE` or `open SIGNATURE`. The signature is ECDSA with P-256 and SHA-256 over the text `rankarr-tv 1 NUMBER look` (or `open`), as r and s, 32 bytes each, in base64. The key that Rankarr prints for the computer is the point's x and y, 32 bytes each, in base64.
3. The computer, one of these, and it closes the connection:

| Answer | Meaning |
| --- | --- |
| `open`, `closed` | to `look`: whether the player is open. Nothing is changed |
| `front`, `started` | to `open`: the player was open and is in front now; or it was closed, and has been started |
| `busy playing`, `busy full-screen`, `busy updating` | something else is going on there |
| `no key`, `no missing`, `no start`, `no front` | the signature is wrong; the player wasn't found, didn't start, or couldn't be brought to the front |

`open` may take up to 40 seconds.
