/**
 * Local demo: `npm run demo` in backend/. Needs Docker and both projects installed.
 *
 * Starts a throwaway Postgres, fills it with made-up records, runs the API and the web app, and opens the browser
 * already signed in as a user holding every staff role: no phone code, no second step. A second page switches to a
 * single-role user. The application's own sign-in and permission checks are unchanged: this script creates an
 * ordinary server session in the throwaway database. Everything listens on this computer only, no messages are sent,
 * and Ctrl+C removes the database.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { STAFF_ROLES, type StaffRoleName } from '../src/access/permissions'

const backendDir = path.resolve(__dirname, '..')
const frontendDir = path.resolve(backendDir, '..', 'frontend')

const CONTAINER = 'ffs-demo-db'
const DB_PORT = 55440
const API_PORT = 4001
// Set DEMO_WEB_PORT to run the web app elsewhere when another program holds port 3000.
const WEB_PORT = Number(process.env.DEMO_WEB_PORT) || 3000
const PICKER_PORT = 3999
const WEB = `http://localhost:${WEB_PORT}`
const PICKER = `http://localhost:${PICKER_PORT}`

/**
 * Set before any application module is loaded, and never taken from the shell or a .env file, so the demo cannot
 * reach a real database or messaging provider.
 */
const demoEnv: Record<string, string> = {
  NODE_ENV: 'development',
  DATABASE_URL: `postgresql://postgres:demo@127.0.0.1:${DB_PORT}/demo`,
  // New on every run, so sessions from an earlier demo stop working.
  JWT_SECRET: randomBytes(48).toString('base64url'),
  MFA_ENCRYPTION_KEY: randomBytes(48).toString('base64url'),
  STAFF_IDLE_MINUTES: '720',
  FRONTEND_ORIGIN: WEB,
  ALERTS_ENABLED: 'false',
  ALERTS_MODE: 'log',
  SMS_PROVIDER: '',
  SMS_API_KEY: '',
  SMSPOP_API_KEY: '',
  AFRICASTALKING_API_KEY: '',
  TWILIO_ACCOUNT_SID: '',
  TWILIO_AUTH_TOKEN: '',
  // Port 9 has nothing listening, so WhatsApp sends fail straight away.
  WHATSAPP_GATEWAY_BASE_URL: 'http://127.0.0.1:9',
  WHATSAPP_GATEWAY_API_KEY: '',
  WHATSAPP_INTERNAL_PORT: '9',
  WHATSAPP_BRIDGE_SECRET: '',
  FIDELITY_OPERATIONS_PHONE: '',
  OPENAI_API_KEY: '',
  GEMINI_API_KEY: '',
  FUNERAL_LIVE_CLOUDFLARE_TOKEN: '',
  FUNERAL_LIVE_FACEBOOK_PAGE_TOKEN: '',
  FUNERAL_LIVE_YOUTUBE_REFRESH_TOKEN: '',
}

type Persona = { key: string; name: [string, string]; phone: string; title: string; roles: readonly StaffRoleName[] }

/** The persona with no staff roles is a customer. The first one is signed in automatically. */
const PERSONAS: Persona[] = [
  { key: 'all', name: ['Demo', 'Everything'], phone: '+263700000000', title: 'All staff roles: every screen and action', roles: STAFF_ROLES },
  { key: 'admin', name: ['Ada', 'Admin'], phone: '+263700000001', title: 'Super admin: staff accounts, users and roles, audit log', roles: ['SUPER_ADMIN'] },
  { key: 'manager', name: ['Mary', 'Manager'], phone: '+263700000002', title: 'Branch manager: cases, and views of fleet, stock and finance', roles: ['BRANCH_MANAGER'] },
  { key: 'director', name: ['Dan', 'Director'], phone: '+263700000003', title: 'Funeral director: cases, tasks, vehicle and coffin allocation', roles: ['FUNERAL_DIRECTOR'] },
  { key: 'fleet', name: ['Fiona', 'Fleet'], phone: '+263700000004', title: 'Fleet manager: vehicles', roles: ['FLEET_MANAGER'] },
  { key: 'stores', name: ['Sam', 'Stores'], phone: '+263700000005', title: 'Stores clerk: stock and equipment', roles: ['STORES_CLERK'] },
  { key: 'finance', name: ['Faith', 'Finance'], phone: '+263700000006', title: 'Finance: orders', roles: ['FINANCE'] },
  { key: 'driver', name: ['Dumi', 'Driver'], phone: '+263700000007', title: 'Driver: My tasks', roles: ['DRIVER'] },
  { key: 'customer', name: ['Chipo', 'Customer'], phone: '+263700000008', title: 'Customer: account, orders and funeral cases', roles: [] },
]

const docker = (...args: string[]) => spawnSync('docker', args, { encoding: 'utf8' })

let web: ChildProcess | undefined
let scratch: string | undefined
let stopping = false
/** Only the run that created the database may remove it. */
let ownsDatabase = false

function stop(code: number) {
  if (stopping) return
  stopping = true
  console.log('\nStopping the demo…')
  web?.kill()
  if (ownsDatabase) docker('rm', '-f', '-v', CONTAINER)
  if (scratch) {
    process.chdir(backendDir)
    rmSync(scratch, { recursive: true, force: true })
  }
  process.exit(code)
}

const answers = (port: number, host: string) => new Promise<boolean>((resolve) => {
  const socket = connect({ port, host })
  const done = (open: boolean) => {
    socket.destroy()
    resolve(open)
  }
  socket.setTimeout(1000, () => done(false))
  socket.once('connect', () => done(true)).once('error', () => done(false))
})

/** Runs before anything is changed, so starting a second demo cannot disturb the first. */
async function assertPortsFree() {
  for (const port of [WEB_PORT, PICKER_PORT, API_PORT, DB_PORT]) {
    if ((await answers(port, '127.0.0.1')) || (await answers(port, '::1'))) {
      throw new Error(`Port ${port} is already in use. A demo may be running already: stop it first. Nothing was changed.`)
    }
  }
}

async function startDatabase() {
  docker('rm', '-f', '-v', CONTAINER) // left over if an earlier demo was closed without Ctrl+C
  const run = docker('run', '-d', '--rm', '--name', CONTAINER, '-e', 'POSTGRES_PASSWORD=demo', '-e', 'POSTGRES_DB=demo',
    '-p', `127.0.0.1:${DB_PORT}:5432`, 'postgres:17-alpine')
  if (run.status !== 0) throw new Error(`Could not start the database. Is Docker running?\n${run.stderr ?? run.error?.message}`)
  ownsDatabase = true
  for (let attempt = 0; attempt < 60; attempt++) {
    // -h forces TCP, which only answers once the database has finished initialising.
    if (docker('exec', CONTAINER, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres').status === 0) return
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error('The database did not become ready within a minute.')
}

function migrate() {
  const prisma = path.join(backendDir, 'node_modules', 'prisma', 'build', 'index.js')
  const run = spawnSync(process.execPath, [prisma, 'migrate', 'deploy'], { cwd: backendDir, env: process.env, encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`Migrations failed:\n${run.stdout}\n${run.stderr}`)
}

async function seed(): Promise<Map<string, string>> {
  const { prisma } = await import('../src/lib/prisma')
  const { createFuneralCaseTask } = await import('../src/cases/funeralTaskService')
  const ids = new Map<string, string>()

  for (const persona of PERSONAS) {
    const [firstName, lastName] = persona.name
    const user = await prisma.user.create({
      data: {
        phoneNumber: persona.phone,
        isActive: true,
        ...(persona.roles.length
          ? {
              role: 'ADMIN',
              adminProfile: { create: { firstName, lastName, jobTitle: persona.title.split(':')[0] } },
              roleAssignments: { create: persona.roles.map((role) => ({ role })) },
            }
          : { role: 'CUSTOMER', customerProfile: { create: { firstName, lastName, phoneNumber: persona.phone } } }),
      },
    })
    ids.set(persona.key, user.id)
  }

  const funeralCase = await prisma.funeralCase.create({
    data: {
      reference: 'DEMO-0001',
      caseType: 'POLICY_COVERED',
      reporterUserId: ids.get('customer')!,
      reporterName: 'Chipo Customer',
      contactPhone: '+263700000008',
      deceasedName: 'Sample Person',
      serviceLocation: 'Harare',
    },
  })

  for (const [title, assignee] of [['Collect and transfer to the parlour', 'driver'], ['Confirm the chapel booking', 'director'], ['Check the family’s documents', 'all']]) {
    await createFuneralCaseTask({
      caseId: funeralCase.id,
      assignedStaffUserId: ids.get(assignee)!,
      createdByUserId: ids.get('director')!,
      title,
      priority: 'NORMAL',
    })
  }

  const cleared = {
    inspectionStatus: 'QUALITY_APPROVED' as const,
    qualityTestPassed: true,
    approvalDocument1: 'Demo inspection sheet',
    approvalDocument2: 'Demo road-worthiness',
    approvalDocument3: 'Demo insurance',
    isCleared: true,
  }
  await prisma.funeralAsset.create({ data: { assetCode: 'DEMO-VH-1', name: 'Hearse (demo)', category: 'Vehicle', ...cleared } })
  await prisma.funeralAsset.create({ data: { assetCode: 'DEMO-VH-2', name: 'Family bus (demo, awaiting inspection)', category: 'Vehicle' } })
  await prisma.funeralAsset.create({ data: { assetCode: 'DEMO-EQ-1', name: 'Lowering device (demo)', category: 'Equipment', ...cleared } })
  await prisma.funeralInventoryItem.create({ data: { itemCode: 'DEMO-CF-1', name: 'Oak coffin (demo)', category: 'COFFIN', quantityOnHand: 5, reorderLevel: 2 } })
  await prisma.funeralInventoryItem.create({ data: { itemCode: 'DEMO-ST-1', name: 'Candles, pack (demo)', category: 'OTHER', quantityOnHand: 1, reorderLevel: 10 } })

  return ids
}

const pickerPage = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Choose a demo user</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem }
  button { display: block; width: 100%; text-align: left; margin: .5rem 0; padding: .75rem 1rem; font: inherit;
           border: 1px solid #bbb; border-radius: .5rem; background: #fff; cursor: pointer }
  button:hover { border-color: #b91c1c }
</style>
<h1>Choose a demo user</h1>
<p>Made-up data on this computer only. Pick one role to see what that person sees.</p>
${PERSONAS.map((p) => `<form method="post" action="/as/${p.key}"><button><strong>${p.name.join(' ')}</strong><br>${p.title}</button></form>`).join('\n')}
</html>`

async function startPicker(ids: Map<string, string>) {
  const { prisma } = await import('../src/lib/prisma')
  const { createSessionToken, SESSION_COOKIE } = await import('../src/middleware/session')

  async function signIn(persona: Persona, res: ServerResponse) {
    const userId = ids.get(persona.key)!
    const staff = persona.roles.length > 0
    const session = await prisma.session.create({
      data: { userId, mfa: true, expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000) },
    })
    const token = createSessionToken({ userId, role: staff ? 'ADMIN' : 'CUSTOMER', sid: session.id })
    res.writeHead(303, {
      // Cookies ignore the port, so the web app on localhost receives this one.
      'Set-Cookie': `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax`,
      Location: `${WEB}${staff ? '/provider-portal' : '/account'}`,
      'Cache-Control': 'no-store',
    }).end()
  }

  const server = createServer(async (req, res) => {
    try {
      // Refuse other host names, so a web page elsewhere cannot reach this by pointing its own domain here.
      if (req.headers.host !== `localhost:${PICKER_PORT}`) {
        res.writeHead(403).end('Open this page as ' + PICKER)
        return
      }
      // The front address goes straight in.
      if (req.method === 'GET' && req.url === '/') {
        await signIn(PERSONAS[0], res)
        return
      }
      if (req.method === 'GET' && req.url === '/client') {
        await signIn(PERSONAS.find((candidate) => candidate.key === 'customer')!, res)
        return
      }
      if (req.method === 'GET' && req.url === '/users') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(pickerPage)
        return
      }
      const key = req.method === 'POST' ? /^\/as\/([a-z]+)$/.exec(req.url ?? '')?.[1] : undefined
      const persona = PERSONAS.find((candidate) => candidate.key === key)
      if (!persona) {
        res.writeHead(404).end('Not found')
        return
      }
      // Only this page may sign someone in, not a form on another site.
      if (req.headers.origin !== PICKER) {
        res.writeHead(403).end('Use the buttons on ' + PICKER)
        return
      }
      await signIn(persona, res)
    } catch (error) {
      console.error('[demo] Sign-in failed:', error)
      res.writeHead(500).end('Sign-in failed. See the terminal.')
    }
  })
  server.listen(PICKER_PORT, '127.0.0.1')
  await once(server, 'listening')
}

/** Waits for the web app to answer, then opens the browser signed in. */
async function openBrowser() {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (await fetch(WEB).then((res) => res.ok, () => false)) {
      const [command, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', PICKER]]
        : [process.platform === 'darwin' ? 'open' : 'xdg-open', [PICKER]]
      spawn(command as string, args as string[], { stdio: 'ignore' }).on('error', () => console.log(`Open ${PICKER} in your browser.`))
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
}

async function main() {
  Object.assign(process.env, demoEnv)
  process.on('SIGINT', () => stop(0))
  process.on('SIGTERM', () => stop(0))

  await assertPortsFree()
  console.log('Starting the demo database…')
  await startDatabase()
  migrate()

  // The app keeps some records in ./.data and reads ./.env, so run it from an empty folder.
  scratch = mkdtempSync(path.join(tmpdir(), 'ffs-demo-'))
  process.chdir(scratch)

  console.log('Adding demo users and records…')
  const ids = await seed()

  const { createApp } = await import('../src/app')
  const api = (await createApp()).listen(API_PORT, '127.0.0.1')
  await once(api, 'listening')
  await startPicker(ids)

  web = spawn(process.execPath, [path.join(frontendDir, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(WEB_PORT)], {
    cwd: frontendDir,
    env: { ...process.env, VITE_API_MODE: 'live', VITE_API_BASE_URL: '/api', API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}`, VITE_DEMO_SIGN_IN_URL: PICKER },
    stdio: 'inherit',
  })
  web.on('exit', (code) => {
    if (!stopping) console.error(`The web app stopped (code ${code}). Is port ${WEB_PORT} already in use?`)
    stop(code ?? 1)
  })

  console.log(`\nDemo ready.\n  Straight in, all roles: ${PICKER}\n  Switch to one role:     ${PICKER}/users\nPress Ctrl+C to stop and remove the demo data.\n`)
  if (!process.argv.includes('--no-open')) await openBrowser()
}

main().catch((error: unknown) => {
  console.error('[demo]', error instanceof Error ? error.message : error)
  stop(1)
})
