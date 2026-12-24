export default adminRoute(({ event, body }) => { signIn(event, body.name, body.password); return { ok: true } }, true)
