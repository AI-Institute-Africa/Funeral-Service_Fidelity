import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import type { PrismaClient } from '@prisma/client'
import express from 'express'

test('case resource allocations reserve and release coffin stock and prevent double-booking vehicles', async (t) => {
  const caseIds = [
    'c0a80123-4567-4890-8123-456789abc001',
    'c0a80123-4567-4890-8123-456789abc002',
  ]
  const vehicleId = 'c0a80123-4567-4890-8123-456789abc003'
  const unclearedVehicleId = 'c0a80123-4567-4890-8123-456789abc005'
  const coffinId = 'c0a80123-4567-4890-8123-456789abc004'
  const cases = new Map(caseIds.map((id) => [id, { id, status: 'ASSIGNED', reference: `CASE-${id.slice(-3)}` }]))
  const assets = new Map([[vehicleId, {
    id: vehicleId,
    assetCode: 'VH-001',
    name: 'Toyota Hiace',
    category: 'Vehicle',
    status: 'ACTIVE',
    description: null,
    isCleared: true,
  }], [unclearedVehicleId, {
    id: unclearedVehicleId,
    assetCode: 'VH-002',
    name: 'Uninspected hearse',
    category: 'Vehicle',
    status: 'ACTIVE',
    description: null,
    isCleared: false,
  }]])
  const inventory = new Map([[coffinId, {
    id: coffinId,
    itemCode: 'CF-001',
    name: 'Standard coffin',
    category: 'COFFIN',
    unit: 'each',
    quantityOnHand: 2,
    reorderLevel: 1,
    status: 'ACTIVE',
  }]])
  const assignments = new Map<string, {
    id: string
    caseId: string
    driverName: string | null
    vehicleAssetId: string | null
    coffinInventoryItemId: string | null
  }>()
  const stockMovements: Array<{ movementType: string; quantity: number }> = []

  const transaction = {
    $queryRaw: async () => [],
    funeralCase: { findUnique: async ({ where }: { where: { id: string } }) => cases.get(where.id) ?? null },
    funeralAsset: {
      findUnique: async ({ where }: { where: { id: string } }) => assets.get(where.id) ?? null,
      findMany: async () => [...assets.values()],
    },
    funeralInventoryItem: {
      findUnique: async ({ where }: { where: { id: string } }) => inventory.get(where.id) ?? null,
      findMany: async () => [...inventory.values()],
      update: async ({ where, data }: { where: { id: string }; data: { quantityOnHand: { increment: number } } }) => {
        const item = inventory.get(where.id)
        assert.ok(item)
        item.quantityOnHand += data.quantityOnHand.increment
        return item
      },
      updateMany: async ({ where, data }: {
        where: { id: string; quantityOnHand: { gt: number }; status: string; category: string }
        data: { quantityOnHand: { decrement: number } }
      }) => {
        const item = inventory.get(where.id)
        if (!item || item.quantityOnHand <= where.quantityOnHand.gt || item.status !== where.status || item.category !== where.category) return { count: 0 }
        item.quantityOnHand -= data.quantityOnHand.decrement
        return { count: 1 }
      },
    },
    funeralCaseResourceAssignment: {
      findUnique: async ({ where }: { where: { caseId: string } }) => assignments.get(where.caseId) ?? null,
      findFirst: async ({ where }: { where: { vehicleAssetId: string; caseId: { not: string } } }) =>
        [...assignments.values()].find((item) => item.vehicleAssetId === where.vehicleAssetId && item.caseId !== where.caseId.not) ?? null,
      delete: async ({ where }: { where: { id: string } }) => {
        const entry = [...assignments.values()].find((item) => item.id === where.id)
        assert.ok(entry)
        assignments.delete(entry.caseId)
        return entry
      },
      upsert: async ({ where, create, update }: {
        where: { caseId: string }
        create: { id: string; caseId: string; driverName: string | null; vehicleAssetId: string | null; coffinInventoryItemId: string | null }
        update: { driverName: string | null; vehicleAssetId: string | null; coffinInventoryItemId: string | null }
      }) => {
        const current = assignments.get(where.caseId)
        const saved = current ? { ...current, ...update } : create
        assignments.set(where.caseId, saved)
        return { ...saved, vehicle: saved.vehicleAssetId ? assets.get(saved.vehicleAssetId) ?? null : null, coffin: saved.coffinInventoryItemId ? inventory.get(saved.coffinInventoryItemId) ?? null : null }
      },
      findMany: async ({ where }: { where: { vehicleAssetId?: { not: null }; coffinInventoryItemId?: { not: null } } }) => {
        const active = [...assignments.values()]
        if (where.vehicleAssetId) {
          return active.filter((assignment) => assignment.vehicleAssetId).map((assignment) => ({
            vehicleAssetId: assignment.vehicleAssetId,
            caseId: assignment.caseId,
            driverName: assignment.driverName,
            funeralCase: { reference: cases.get(assignment.caseId)!.reference },
          }))
        }
        return active.filter((assignment) => assignment.coffinInventoryItemId).map((assignment) => ({
          coffinInventoryItemId: assignment.coffinInventoryItemId,
        }))
      },
    },
    funeralGoodsReceivedEntry: { findMany: async () => [] },
    funeralIssueRecord: { findMany: async () => [] },
    auditLog: { create: async () => ({}) },
    funeralStockMovement: {
      findMany: async () => [],
      create: async ({ data }: { data: { movementType: string; quantity: number } }) => {
        stockMovements.push(data)
        return data
      },
    },
  }
  globalThis.__fidelityPrisma = {
    ...transaction,
    async $transaction(run: (tx: typeof transaction) => Promise<unknown>) {
      return run(transaction)
    },
  } as unknown as PrismaClient

  const { createResourceRouter } = await import('./resourceRoutes')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.sessionUser = { userId: 'test-admin', role: 'ADMIN', sid: 'test-sid', phoneNumber: null, mfa: true, assignments: [{ role: 'FUNERAL_DIRECTOR', branchId: null }] }
    next()
  })
  app.use(createResourceRouter())
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const endpoint = (caseId: string) => `http://127.0.0.1:${address.port}/admin/funeral-cases/${caseId}/resources`
  const save = (caseId: string, body: unknown) => fetch(endpoint(caseId), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const allocation = {
    driverName: 'Tariro Moyo',
    vehicleAssetId: vehicleId,
    coffinInventoryItemId: coffinId,
  }

  assert.equal((await save(caseIds[0], allocation)).status, 200)
  assert.equal(inventory.get(coffinId)?.quantityOnHand, 1)
  assert.equal(stockMovements[0]?.movementType, 'RESERVATION')
  assert.equal((await save(caseIds[1], { ...allocation, vehicleAssetId: unclearedVehicleId })).status, 409)
  assert.equal((await save(caseIds[1], allocation)).status, 409)
  assert.equal(inventory.get(coffinId)?.quantityOnHand, 1)

  assert.equal((await save(caseIds[0], {
    driverName: '',
    vehicleAssetId: null,
    coffinInventoryItemId: null,
  })).status, 200)
  assert.equal(inventory.get(coffinId)?.quantityOnHand, 2)
  assert.equal(stockMovements[1]?.movementType, 'RELEASE')
  assert.equal(assignments.has(caseIds[0]), false)
  assert.equal((await save(caseIds[1], allocation)).status, 200)
  assert.equal(inventory.get(coffinId)?.quantityOnHand, 1)

  const catalogResponse = await fetch(`http://127.0.0.1:${address.port}/admin/resources`)
  assert.equal(catalogResponse.status, 200)
  const catalog = await catalogResponse.json() as {
    assets: Array<{ assetCode: string; assignedCaseReference: string | null; assignedDriverName: string | null }>
  }
  const assignedVehicle = catalog.assets.find((asset) => asset.assetCode === 'VH-001')
  assert.equal(assignedVehicle?.assignedCaseReference, 'CASE-002')
  assert.equal(assignedVehicle?.assignedDriverName, 'Tariro Moyo')
})
