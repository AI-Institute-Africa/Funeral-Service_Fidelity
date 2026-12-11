/**
 * Loads the made-up demo users and records into DATABASE_URL, for a hosted demo (`npm run demo:seed`).
 *
 * Refuses to run unless DEMO_SIGNIN_ENABLED=true and the database holds no users yet, so it cannot be pointed at a
 * database with real records by mistake. The memorial for the demo customer is created by the running API; call
 * this script with `--memorial http://127.0.0.1:PORT` after the API is up to add it.
 */
import 'dotenv/config'
import { CHIPO_ID } from '../demo/demoData'

async function main() {
  if (process.env.DEMO_SIGNIN_ENABLED !== 'true') {
    throw new Error('Refusing to load demo data: DEMO_SIGNIN_ENABLED is not true for this environment.')
  }
  const { prisma } = await import('../lib/prisma')
  const { seed, seedChipoMemorial } = await import('../demo/demoData')

  const memorialAt = process.argv.indexOf('--memorial')
  if (memorialAt !== -1) {
    const port = Number(new URL(process.argv[memorialAt + 1]).port)
    await seedChipoMemorial(CHIPO_ID, port)
    console.log('Added the demo memorial.')
    return
  }

  const users = await prisma.user.count()
  if (users > 0) throw new Error(`Refusing to load demo data into a database that already has ${users} user(s).`)
  const ids = await seed()
  console.log(`Loaded ${ids.size} demo users and sample records.`)
  await prisma.$disconnect()
}

main().catch((error: unknown) => {
  console.error('[demo:seed]', error instanceof Error ? error.message : error)
  process.exit(1)
})
