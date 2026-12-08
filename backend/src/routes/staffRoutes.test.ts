import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import type { PrismaClient } from '@prisma/client'
import express from 'express'

type TestStaff = {
  id: string
  phoneNumber: string | null
  isActive: boolean
  createdAt: Date
  adminProfile: { firstName: string; lastName: string; jobTitle: string | null; isSuperAdmin: boolean } | null
}

test('admins can create, edit, and deactivate staff accounts without removing the last active account', async (t) => {
  const adminId = 'c0a80123-4567-4890-8123-456789abc001'
  const createdId = 'c0a80123-4567-4890-8123-456789abc002'
  const accounts = new Map<string, TestStaff>([[
    adminId,
    {
      id: adminId,
      phoneNumber: '+263771111111',
      isActive: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      adminProfile: { firstName: 'Ada', lastName: 'Admin', jobTitle: 'Operations lead', isSuperAdmin: true },
    },
  ]])
  const auditEntries: Array<{ actorUserId: string | null; entityId: string; actionType: string }> = []
  let createInput: { role: string; isActive: boolean; adminProfile: { create: { isSuperAdmin: boolean } } } | undefined

  const transaction = {
    user: {
      findUnique: async ({ where }: { where: { phoneNumber?: string } }) =>
        [...accounts.values()].find((account) => account.phoneNumber === where.phoneNumber) ?? null,
      findMany: async () => [...accounts.values()],
      findFirst: async ({ where }: { where: { id: string; role: string } }) =>
        where.role === 'ADMIN' ? accounts.get(where.id) ?? null : null,
      count: async ({ where }: { where: { role: string; isActive: boolean } }) =>
        [...accounts.values()].filter((account) => where.role === 'ADMIN' && account.isActive === where.isActive).length,
      create: async ({ data }: {
        data: {
          phoneNumber: string
          isActive: boolean
          role: string
          adminProfile: { create: { firstName: string; lastName: string; jobTitle: string | null; isSuperAdmin: boolean } }
        }
      }) => {
        createInput = { role: data.role, isActive: data.isActive, adminProfile: data.adminProfile }
        const account: TestStaff = {
          id: createdId,
          phoneNumber: data.phoneNumber,
          isActive: data.isActive,
          createdAt: new Date('2026-01-02T00:00:00.000Z'),
          adminProfile: { ...data.adminProfile.create },
        }
        accounts.set(account.id, account)
        return account
      },
      update: async ({ where, data }: {
        where: { id: string }
        data: {
          phoneNumber?: string
          isActive?: boolean
          adminProfile?: {
            upsert: {
              create: { firstName: string; lastName: string; jobTitle: string | null; isSuperAdmin: boolean }
              update: { firstName?: string; lastName?: string; jobTitle?: string | null }
            }
          }
        }
      }) => {
        const account = accounts.get(where.id)
        assert.ok(account)
        if (data.phoneNumber !== undefined) account.phoneNumber = data.phoneNumber
        if (data.isActive !== undefined) account.isActive = data.isActive
        if (data.adminProfile) {
          account.adminProfile = account.adminProfile
            ? { ...account.adminProfile, ...data.adminProfile.upsert.update }
            : { ...data.adminProfile.upsert.create }
        }
        return account
      },
    },
    auditLog: {
      create: async ({ data }: { data: { actorUserId: string | null; entityId: string; actionType: string } }) => {
        auditEntries.push(data)
        return data
      },
    },
  }
  const mockClient = {
    ...transaction,
    $transaction: async (run: (tx: typeof transaction) => Promise<unknown>) => run(transaction),
  }
  const previousClient = globalThis.__fidelityPrisma
  globalThis.__fidelityPrisma = mockClient as unknown as PrismaClient
  t.after(() => { globalThis.__fidelityPrisma = previousClient })

  const { createStaffRouter } = await import('./staffRoutes')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.sessionUser = { userId: adminId, role: 'ADMIN', sid: 'test-sid', phoneNumber: '+263771111111', mfa: true, assignments: [{ role: 'SUPER_ADMIN', branchId: null }] }
    next()
  })
  app.use('/api/admin/staff', createStaffRouter())
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const baseUrl = `http://127.0.0.1:${address.port}/api/admin/staff`
  const request = (path: string, method: string, body?: unknown) => fetch(`${baseUrl}${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  assert.equal((await request('', 'POST', {
    firstName: 'Tariro',
    lastName: 'Moyo',
    jobTitle: 'Driver',
    phoneNumber: '+263772222222',
  })).status, 201)
  assert.deepEqual(createInput, {
    role: 'ADMIN',
    isActive: true,
    adminProfile: { create: { firstName: 'Tariro', lastName: 'Moyo', jobTitle: 'Driver', isSuperAdmin: false } },
  })
  assert.equal(auditEntries[0]?.actionType, 'CREATE')

  assert.equal((await request('', 'POST', {
    firstName: 'Invalid',
    lastName: 'Phone',
    phoneNumber: '0772222222',
  })).status, 422)
  assert.equal((await request('', 'POST', {
    firstName: 'Duplicate',
    lastName: 'Phone',
    phoneNumber: '+263772222222',
  })).status, 409)

  const updated = await request(`/${createdId}`, 'PATCH', { jobTitle: 'Fleet driver', isActive: false })
  assert.equal(updated.status, 200)
  const updatedAccount = await updated.json() as { jobTitle: string; isActive: boolean }
  assert.equal(updatedAccount.jobTitle, 'Fleet driver')
  assert.equal(updatedAccount.isActive, false)
  assert.equal(auditEntries[1]?.actionType, 'UPDATE')

  assert.equal((await request(`/${adminId}`, 'PATCH', { isActive: false })).status, 409)
})
