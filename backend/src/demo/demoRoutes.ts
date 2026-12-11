import { Router, type Response } from 'express'
import { env } from '../config/env'
import { prisma } from '../lib/prisma'
import { setSessionCookie } from '../middleware/session'
import { PERSONAS, type Persona } from './demoData'

const DEMO_SESSION_MS = 12 * 60 * 60 * 1000

/**
 * One-click sign-in for a hosted demo. Mounted at /api/demo only when DEMO_SIGNIN_ENABLED=true, and only meant for a
 * deployment whose database holds the made-up records from `npm run demo:seed`. Anyone who can reach it is signed in
 * as the chosen persona, so never enable it next to real data. The application's own sign-in and permission checks
 * are unchanged: this creates an ordinary server session, as the throwaway local launcher does.
 */
export function createDemoRouter() {
  const router = Router()

  async function signIn(persona: Persona, res: Response) {
    const user = await prisma.user.findFirst({ where: { phoneNumber: persona.phone } })
    if (!user) {
      res.status(503).type('text/plain').send('The demo data has not been loaded. Run: npm run demo:seed')
      return
    }
    const staff = persona.roles.length > 0
    const session = await prisma.session.create({ data: { userId: user.id, mfa: true, expiresAt: new Date(Date.now() + DEMO_SESSION_MS) } })
    setSessionCookie(res, { userId: user.id, role: staff ? 'ADMIN' : 'CUSTOMER', sid: session.id })
    res.set('Cache-Control', 'no-store').redirect(303, staff ? '/provider-portal' : '/account')
  }

  const find = (key: string) => PERSONAS.find((candidate) => candidate.key === key)

  // The front address goes straight in as a user holding every staff role; /client is the customer.
  router.get('/', (_req, res, next) => signIn(PERSONAS[0], res).catch(next))
  router.get('/client', (_req, res, next) => signIn(find('customer')!, res).catch(next))

  router.get('/users', (_req, res) => {
    const rows = PERSONAS.map((p) => `<form method="post" action="/api/demo/as/${p.key}"><button><strong>${p.name.join(' ')}</strong><br>${p.title}</button></form>`).join('\n')
    res.set('Cache-Control', 'no-store').type('html').send(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Choose a demo user</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem }
  button { display: block; width: 100%; text-align: left; margin: .5rem 0; padding: .75rem 1rem; font: inherit;
           border: 1px solid #bbb; border-radius: .5rem; background: #fff; cursor: pointer }
  button:hover { border-color: #b91c1c }
</style>
<h1>Choose a demo user</h1>
<p>Made-up data. Pick one role to see what that person sees.</p>
${rows}
</html>`)
  })

  router.post('/as/:key', (req, res, next) => {
    const persona = find(req.params.key)
    if (!persona) {
      res.status(404).type('text/plain').send('Not found')
      return
    }
    // Only the picker page on this site may sign someone in, not a form on another site.
    if (req.headers.origin !== env.frontendOrigin) {
      res.status(403).type('text/plain').send('Use the buttons on the demo page.')
      return
    }
    signIn(persona, res).catch(next)
  })

  return router
}
