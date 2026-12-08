import { randomUUID } from 'node:crypto'
import { Router, type ErrorRequestHandler, type Request, type RequestHandler } from 'express'
import { z } from 'zod'
import { branchScope, hasPermission, inScope, requirePermission } from '../access/guards'
import { prisma } from '../lib/prisma'
import { requireAdminSession } from '../middleware/session'
import {
  assetDocumentSchema,
  assetInputSchema,
  assetUpdateSchema,
  caseResourceAssignmentSchema,
  custodyInputSchema,
  goodsReceivedSchema,
  issueSchema,
  inventoryInputSchema,
  inventoryUpdateSchema,
  maintenanceInputSchema,
  stockAdjustmentSchema,
} from '../cases/resourceValidation'

class ResourceConflictError extends Error {}
class ResourceNotFoundError extends Error {}
class ResourceForbiddenError extends Error {}

const forbidden = { code: 'forbidden', message: 'Your role does not allow this.' }

/** The register is read by fleet and stores staff, and by coordinators who may only request items for a case. */
const canReadRegister: RequestHandler = (req, res, next) => {
  const allowed = (['fleet', 'stock'] as const).some((module) =>
    (['view', 'limited', 'request'] as const).some((action) => hasPermission(req, module, action)))
  if (allowed) next()
  else res.status(403).json(forbidden)
}

/** First gate for routes on a single asset; the handler then checks the permission for that asset's category. */
const canEditSomeAsset: RequestHandler = (req, res, next) => {
  if (hasPermission(req, 'fleet', 'edit') || hasPermission(req, 'stock', 'edit')) next()
  else res.status(403).json(forbidden)
}

/** Vehicles belong to the fleet module; every other asset belongs to stores. */
function assertCanEditAsset(req: Request, category: string) {
  if (!hasPermission(req, category === 'Vehicle' ? 'fleet' : 'stock', 'edit')) throw new ResourceForbiddenError()
}

const forbiddenHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof ResourceForbiddenError) res.status(403).json(forbidden)
  else next(error)
}

const uuidSchema = z.string().uuid()

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function auditActor(userId: string) {
  return isUuid(userId) ? userId : null
}

function registerNumber(prefix: string): string {
  return `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 8).toUpperCase()}`
}

export function createResourceRouter(): Router {
  const router = Router()
  router.use('/admin/resources', requireAdminSession)
  router.use('/admin/funeral-cases/:caseId/resources', requireAdminSession)

  router.get('/admin/resources', canReadRegister, async (_req, res, next) => {
    try {
      // Serialize these reads because the local Prisma development server resets concurrent adapter connections.
      const assets = await prisma.funeralAsset.findMany({
        include: {
          serialNumbers: true,
          documents: { orderBy: { createdAt: 'desc' } },
          maintenanceLogs: { orderBy: { scheduledAt: 'desc' }, take: 5 },
          custodyHistory: { orderBy: { issueDate: 'desc' }, take: 5 },
        },
        orderBy: [{ category: 'asc' }, { name: 'asc' }],
      })
      const inventory = await prisma.funeralInventoryItem.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] })
      const goodsReceived = await prisma.funeralGoodsReceivedEntry.findMany({
        include: { inventoryItem: { select: { name: true, itemCode: true } }, asset: { select: { name: true, assetCode: true } } },
        orderBy: { receivedAt: 'desc' },
        take: 100,
      })
      const movements = await prisma.funeralStockMovement.findMany({
        include: { inventoryItem: { select: { name: true, itemCode: true } }, funeralCase: { select: { reference: true } } },
        orderBy: { occurredAt: 'desc' },
        take: 100,
      })
      const issues = await prisma.funeralIssueRecord.findMany({
        include: { inventoryItem: { select: { name: true, itemCode: true } }, funeralCase: { select: { reference: true } } },
        orderBy: { issuedAt: 'desc' },
        take: 100,
      })
      const activeVehicleAssignments = await prisma.funeralCaseResourceAssignment.findMany({
        where: {
          vehicleAssetId: { not: null },
          funeralCase: { status: { notIn: ['COMPLETED', 'CANCELLED'] } },
        },
        select: { vehicleAssetId: true, caseId: true, driverName: true, funeralCase: { select: { reference: true } } },
      })
      const activeCoffinAssignments = await prisma.funeralCaseResourceAssignment.findMany({
        where: {
          coffinInventoryItemId: { not: null },
          funeralCase: { status: { notIn: ['COMPLETED', 'CANCELLED'] } },
        },
        select: { coffinInventoryItemId: true },
      })
      const assignedByVehicle = new Map(
        activeVehicleAssignments.map((assignment) => [assignment.vehicleAssetId!, assignment]),
      )
      const reservationsByCoffin = new Map<string, number>()
      for (const assignment of activeCoffinAssignments) {
        if (assignment.coffinInventoryItemId) {
          reservationsByCoffin.set(
            assignment.coffinInventoryItemId,
            (reservationsByCoffin.get(assignment.coffinInventoryItemId) ?? 0) + 1,
          )
        }
      }
      res.json({
        assets: assets.map((asset) => {
          const assignment = assignedByVehicle.get(asset.id)
          return {
            ...asset,
            available: asset.category !== 'Vehicle' || (asset.status === 'ACTIVE' && asset.isCleared && !assignment),
            assignedCaseReference: assignment?.funeralCase.reference ?? null,
            assignedDriverName: assignment?.driverName ?? null,
          }
        }),
        inventory: inventory.map((item) => ({
          ...item,
          available: item.status === 'ACTIVE' ? item.quantityOnHand : 0,
          reservedQuantity: reservationsByCoffin.get(item.id) ?? 0,
        })),
        goodsReceived,
        movements,
        issues,
      })
    } catch (error) {
      next(error)
    }
  })

  router.post('/admin/resources/assets', canEditSomeAsset, async (req, res, next) => {
    const parsed = assetInputSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: parsed.error.issues[0]?.message ?? 'Enter valid asset details.' })
      return
    }
    try {
      const asset = await prisma.$transaction(async (transaction) => {
        const { serialNumbers, ...data } = parsed.data
        assertCanEditAsset(req, data.category)
        const isCleared = data.inspectionStatus === 'QUALITY_APPROVED' &&
          data.qualityTestPassed &&
          Boolean(data.approvalDocument1 && data.approvalDocument2 && data.approvalDocument3)
        const created = await transaction.funeralAsset.create({
          data: {
            ...data,
            isCleared,
            serialNumbers: serialNumbers.length
              ? { create: serialNumbers.map((serialNumber) => ({ serialNumber })) }
              : undefined,
          },
          include: { serialNumbers: true },
        })
        await transaction.auditLog.create({
          data: {
            actorUserId: auditActor(req.sessionUser!.userId),
            entityType: 'funeral_asset',
            entityId: created.id,
            actionType: 'CREATE',
            detailsJson: { assetCode: created.assetCode, category: created.category },
          },
        })
        return created
      })
      res.status(201).json(asset)
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        res.status(409).json({ code: 'asset_code_exists', message: 'That asset code is already registered.' })
        return
      }
      next(error)
    }
  })

  router.post('/admin/resources/assets/:assetId/documents', canEditSomeAsset, async (req, res, next) => {
    const id = uuidSchema.safeParse(req.params.assetId)
    const parsed = assetDocumentSchema.safeParse(req.body)
    if (!id.success || !parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: parsed.success ? 'The asset identifier is invalid.' : parsed.error.issues[0]?.message ?? 'Enter valid document details.' })
      return
    }
    try {
      const document = await prisma.$transaction(async (transaction) => {
        const asset = await transaction.funeralAsset.findUnique({ where: { id: id.data } })
        if (!asset) throw new ResourceNotFoundError()
        assertCanEditAsset(req, asset.category)
        const created = await transaction.funeralAssetDocument.create({
          data: { ...parsed.data, assetId: asset.id },
        })
        await transaction.auditLog.create({
          data: {
            actorUserId: auditActor(req.sessionUser!.userId),
            entityType: 'funeral_asset_document',
            entityId: created.id,
            actionType: 'CREATE',
            detailsJson: { assetCode: asset.assetCode, documentType: created.documentType, title: created.title },
          },
        })
        return created
      })
      res.status(201).json(document)
    } catch (error) {
      if (error instanceof ResourceNotFoundError) {
        res.status(404).json({ code: 'not_found', message: 'Asset not found.' })
        return
      }
      next(error)
    }
  })

  router.patch('/admin/resources/assets/:assetId', canEditSomeAsset, async (req, res, next) => {
    const id = uuidSchema.safeParse(req.params.assetId)
    const parsed = assetUpdateSchema.safeParse(req.body)
    if (!id.success || !parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: 'Enter valid asset details.' })
      return
    }
    try {
      const asset = await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "funeral_assets" WHERE "id" = ${id.data}::uuid FOR UPDATE`
        const current = await transaction.funeralAsset.findUnique({ where: { id: id.data } })
        if (!current) throw new ResourceNotFoundError()
        // Changing the category needs permission for both the old and the new one.
        assertCanEditAsset(req, current.category)
        if (parsed.data.category) assertCanEditAsset(req, parsed.data.category)
        const inspectionStatus = parsed.data.inspectionStatus ?? current.inspectionStatus
        const qualityTestPassed = parsed.data.qualityTestPassed ?? current.qualityTestPassed
        const approvalDocument1 = parsed.data.approvalDocument1 ?? current.approvalDocument1
        const approvalDocument2 = parsed.data.approvalDocument2 ?? current.approvalDocument2
        const approvalDocument3 = parsed.data.approvalDocument3 ?? current.approvalDocument3
        const isCleared = inspectionStatus === 'QUALITY_APPROVED' &&
          qualityTestPassed &&
          Boolean(approvalDocument1 && approvalDocument2 && approvalDocument3)
        if ((parsed.data.status && parsed.data.status !== 'ACTIVE') ||
          (parsed.data.category && parsed.data.category !== 'Vehicle') ||
          (current.category === 'Vehicle' && !isCleared)) {
          const assigned = await transaction.funeralCaseResourceAssignment.findFirst({
            where: {
              vehicleAssetId: current.id,
              funeralCase: { status: { notIn: ['COMPLETED', 'CANCELLED'] } },
            },
          })
          if (assigned) throw new ResourceConflictError('This vehicle is assigned to an active funeral case.')
        }
        const updated = await transaction.funeralAsset.update({
          where: { id: current.id },
          data: { ...parsed.data, isCleared },
        })
        await transaction.auditLog.create({
          data: {
            actorUserId: auditActor(req.sessionUser!.userId),
            entityType: 'funeral_asset',
            entityId: updated.id,
            actionType: 'UPDATE',
            detailsJson: { assetCode: updated.assetCode, changes: parsed.data },
          },
        })
        return updated
      })
      res.json(asset)
    } catch (error) {
      if (error instanceof ResourceNotFoundError) {
        res.status(404).json({ code: 'not_found', message: 'Asset not found.' })
        return
      }
      if (error instanceof ResourceConflictError) {
        res.status(409).json({ code: 'asset_in_use', message: error.message })
        return
      }
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        res.status(409).json({ code: 'asset_code_exists', message: 'That asset code is already registered.' })
        return
      }
      next(error)
    }
  })

  router.post('/admin/resources/inventory', requirePermission('stock', 'edit'), async (req, res, next) => {
    const parsed = inventoryInputSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: parsed.error.issues[0]?.message ?? 'Enter valid inventory details.' })
      return
    }
    try {
      const item = await prisma.$transaction(async (transaction) => {
        const { quantityOnHand, ...data } = parsed.data
        const created = await transaction.funeralInventoryItem.create({
          data: {
            ...data,
            quantityOnHand,
            movements: quantityOnHand > 0
              ? {
                  create: {
                    movementType: 'ADJUSTMENT',
                    quantity: quantityOnHand,
                    occurredAt: new Date(),
                    reference: 'OPENING BALANCE',
                    remarks: 'Opening balance on item registration.',
                    actorUserId: auditActor(req.sessionUser!.userId),
                  },
                }
              : undefined,
          },
        })
        await transaction.auditLog.create({
          data: {
            actorUserId: auditActor(req.sessionUser!.userId),
            entityType: 'funeral_inventory_item',
            entityId: created.id,
            actionType: 'CREATE',
            detailsJson: { itemCode: created.itemCode, category: created.category, quantityOnHand: created.quantityOnHand },
          },
        })
        return created
      })
      res.status(201).json(item)
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        res.status(409).json({ code: 'inventory_code_exists', message: 'That inventory code is already registered.' })
        return
      }
      next(error)
    }
  })

  router.patch('/admin/resources/inventory/:itemId', requirePermission('stock', 'edit'), async (req, res, next) => {
    const id = uuidSchema.safeParse(req.params.itemId)
    const parsed = inventoryUpdateSchema.safeParse(req.body)
    if (!id.success || !parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: 'Enter valid inventory details.' })
      return
    }
    try {
      const item = await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "funeral_inventory_items" WHERE "id" = ${id.data}::uuid FOR UPDATE`
        const current = await transaction.funeralInventoryItem.findUnique({ where: { id: id.data } })
        if (!current) throw new ResourceNotFoundError()
        if (parsed.data.status === 'INACTIVE' ||
          (parsed.data.category && parsed.data.category !== 'COFFIN')) {
          const assigned = await transaction.funeralCaseResourceAssignment.findFirst({
            where: {
              coffinInventoryItemId: current.id,
              funeralCase: { status: { notIn: ['COMPLETED', 'CANCELLED'] } },
            },
          })
          if (assigned) throw new ResourceConflictError('This coffin is allocated to an active funeral case.')
        }
        const updated = await transaction.funeralInventoryItem.update({ where: { id: current.id }, data: parsed.data })
        await transaction.auditLog.create({
          data: {
            actorUserId: auditActor(req.sessionUser!.userId),
            entityType: 'funeral_inventory_item',
            entityId: updated.id,
            actionType: 'UPDATE',
            detailsJson: { itemCode: updated.itemCode, changes: parsed.data },
          },
        })
        return updated
      })
      res.json(item)
    } catch (error) {
      if (error instanceof ResourceNotFoundError) {
        res.status(404).json({ code: 'not_found', message: 'Inventory item not found.' })
        return
      }
      if (error instanceof ResourceConflictError) {
        res.status(409).json({ code: 'inventory_item_in_use', message: error.message })
        return
      }
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        res.status(409).json({ code: 'inventory_code_exists', message: 'That inventory code is already registered.' })
        return
      }
      next(error)
    }
  })

  router.post('/admin/resources/goods-received', canEditSomeAsset, async (req, res, next) => {
    const parsed = goodsReceivedSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: parsed.error.issues[0]?.message ?? 'Enter valid goods-received details.' })
      return
    }
    try {
      const entry = await prisma.$transaction(async (transaction) => {
        const { serialNumbers, ...input } = parsed.data
        let previousQuantity = 0
        let previousExpected: number | null = null
        if (input.inventoryItemId) {
          if (!hasPermission(req, 'stock', 'edit')) throw new ResourceForbiddenError()
          await transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "funeral_inventory_items" WHERE "id" = ${input.inventoryItemId}::uuid FOR UPDATE`
          const item = await transaction.funeralInventoryItem.findUnique({ where: { id: input.inventoryItemId } })
          if (!item) throw new ResourceNotFoundError()
          const previous = await transaction.funeralGoodsReceivedEntry.aggregate({
            where: { purchaseOrder: input.purchaseOrder, inventoryItemId: input.inventoryItemId },
            _sum: { quantity: true },
            _max: { quantityExpected: true },
          })
          previousQuantity = previous._sum.quantity ?? 0
          previousExpected = previous._max.quantityExpected
          await transaction.funeralInventoryItem.update({
            where: { id: item.id },
            data: {
              quantityOnHand: { increment: input.quantity },
              supplierName: input.supplier,
              locationBin: input.binLocation ?? item.locationBin,
            },
          })
          await transaction.funeralStockMovement.create({
            data: {
              inventoryItemId: item.id,
              movementType: 'RECEIPT',
              quantity: input.quantity,
              occurredAt: input.receivedAt,
              reference: input.purchaseOrder,
              fromTo: input.supplier,
              remarks: input.remarks,
              actorUserId: auditActor(req.sessionUser!.userId),
            },
          })
        } else if (input.assetId) {
          await transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "funeral_assets" WHERE "id" = ${input.assetId}::uuid FOR UPDATE`
          const asset = await transaction.funeralAsset.findUnique({ where: { id: input.assetId } })
          if (!asset) throw new ResourceNotFoundError()
          assertCanEditAsset(req, asset.category)
          const previous = await transaction.funeralGoodsReceivedEntry.aggregate({
            where: { purchaseOrder: input.purchaseOrder, assetId: input.assetId },
            _sum: { quantity: true },
            _max: { quantityExpected: true },
          })
          previousQuantity = previous._sum.quantity ?? 0
          previousExpected = previous._max.quantityExpected
          await transaction.funeralAsset.update({
            where: { id: asset.id },
            data: {
              quantityDelivered: { increment: input.quantity },
              supplierName: input.supplier,
              deliveryNoteNumber: input.crossReference ?? asset.deliveryNoteNumber,
            },
          })
          if (serialNumbers.length) {
            const now = new Date()
            await transaction.funeralAssetSerialNumber.createMany({
              data: serialNumbers.map((serialNumber) => ({ assetId: asset.id, serialNumber, updatedAt: now })),
            })
          }
        }
        const expected = input.quantityExpected ?? previousExpected ?? input.quantity
        const outstanding = Math.max(0, expected - previousQuantity - input.quantity)
        const created = await transaction.funeralGoodsReceivedEntry.create({
          data: {
            ...input,
            quantityExpected: expected,
            outstanding,
            entryNumber: registerNumber('GR'),
            createdByUserId: auditActor(req.sessionUser!.userId),
          },
          include: {
            inventoryItem: { select: { name: true, itemCode: true } },
            asset: { select: { name: true, assetCode: true } },
          },
        })
        await transaction.auditLog.create({
          data: {
            actorUserId: auditActor(req.sessionUser!.userId),
            entityType: 'funeral_goods_received',
            entityId: created.id,
            actionType: 'CREATE',
            detailsJson: { entryNumber: created.entryNumber, quantity: created.quantity, outstanding },
          },
        })
        return created
      })
      res.status(201).json(entry)
    } catch (error) {
      if (error instanceof ResourceNotFoundError) {
        res.status(404).json({ code: 'not_found', message: 'Selected asset or inventory item was not found.' })
        return
      }
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        res.status(409).json({ code: 'duplicate_serial_number', message: 'A serial number in this delivery is already registered.' })
        return
      }
      next(error)
    }
  })

  router.post('/admin/resources/issues', requirePermission('stock', 'edit'), async (req, res, next) => {
    const parsed = issueSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: parsed.error.issues[0]?.message ?? 'Enter valid issue details.' })
      return
    }
    try {
      const issue = await prisma.$transaction(async (transaction) => {
        const input = parsed.data
        await transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "funeral_inventory_items" WHERE "id" = ${input.inventoryItemId}::uuid FOR UPDATE`
        const item = await transaction.funeralInventoryItem.findUnique({ where: { id: input.inventoryItemId } })
        if (!item || item.status !== 'ACTIVE') throw new ResourceConflictError('Choose an active item from inventory.')
        if (item.quantityOnHand < input.quantity) throw new ResourceConflictError('Insufficient stock is available for this issue.')
        if (input.caseId) {
          const funeralCase = await transaction.funeralCase.findUnique({ where: { id: input.caseId } })
          if (!funeralCase) throw new ResourceNotFoundError()
          if (funeralCase.status === 'COMPLETED' || funeralCase.status === 'CANCELLED') {
            throw new ResourceConflictError('Items cannot be issued to a completed or cancelled case.')
          }
        }
        const updatedStock = await transaction.funeralInventoryItem.updateMany({
          where: { id: item.id, status: 'ACTIVE', quantityOnHand: { gte: input.quantity } },
          data: { quantityOnHand: { decrement: input.quantity } },
        })
        if (updatedStock.count !== 1) throw new ResourceConflictError('Insufficient stock is available for this issue.')
        const entryNumber = registerNumber('IS')
        await transaction.funeralStockMovement.create({
          data: {
            inventoryItemId: item.id,
            movementType: 'ISSUE',
            quantity: input.quantity,
            occurredAt: input.issuedAt,
            reference: entryNumber,
            fromTo: input.requestingLocation,
            remarks: input.remarks,
            caseId: input.caseId,
            actorUserId: auditActor(req.sessionUser!.userId),
          },
        })
        const created = await transaction.funeralIssueRecord.create({
          data: {
            ...input,
            entryNumber,
            itemDescription: item.name,
            itemClass: item.category,
            createdByUserId: auditActor(req.sessionUser!.userId),
          },
          include: {
            inventoryItem: { select: { name: true, itemCode: true } },
            funeralCase: { select: { reference: true } },
          },
        })
        await transaction.auditLog.create({
          data: {
            actorUserId: auditActor(req.sessionUser!.userId),
            entityType: 'funeral_issue',
            entityId: created.id,
            actionType: 'CREATE',
            detailsJson: { entryNumber, itemCode: item.itemCode, quantity: input.quantity },
          },
        })
        return created
      })
      res.status(201).json(issue)
    } catch (error) {
      if (error instanceof ResourceNotFoundError) {
        res.status(404).json({ code: 'not_found', message: 'The selected funeral case was not found.' })
        return
      }
      if (error instanceof ResourceConflictError) {
        res.status(409).json({ code: 'stock_unavailable', message: error.message })
        return
      }
      next(error)
    }
  })

  router.post('/admin/resources/inventory/:itemId/adjustments', requirePermission('stock', 'edit'), async (req, res, next) => {
    const id = uuidSchema.safeParse(req.params.itemId)
    const parsed = stockAdjustmentSchema.safeParse(req.body)
    if (!id.success || !parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: parsed.success ? 'The inventory item identifier is invalid.' : parsed.error.issues[0]?.message ?? 'Enter valid adjustment details.' })
      return
    }
    try {
      const item = await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "funeral_inventory_items" WHERE "id" = ${id.data}::uuid FOR UPDATE`
        const current = await transaction.funeralInventoryItem.findUnique({ where: { id: id.data } })
        if (!current) throw new ResourceNotFoundError()
        if (parsed.data.direction === 'DECREASE' && current.quantityOnHand < parsed.data.quantity) {
          throw new ResourceConflictError('The adjustment cannot reduce stock below zero.')
        }
        const updated = await transaction.funeralInventoryItem.update({
          where: { id: id.data },
          data: { quantityOnHand: parsed.data.direction === 'INCREASE'
            ? { increment: parsed.data.quantity }
            : { decrement: parsed.data.quantity } },
        })
        await transaction.funeralStockMovement.create({
          data: {
            inventoryItemId: current.id,
            movementType: 'ADJUSTMENT',
            quantity: parsed.data.quantity,
            occurredAt: parsed.data.occurredAt,
            reference: 'MANUAL ADJUSTMENT',
            remarks: `${parsed.data.direction}: ${parsed.data.reason}`,
            actorUserId: auditActor(req.sessionUser!.userId),
          },
        })
        await transaction.auditLog.create({
          data: {
            actorUserId: auditActor(req.sessionUser!.userId),
            entityType: 'funeral_inventory_item',
            entityId: updated.id,
            actionType: 'UPDATE',
            detailsJson: { direction: parsed.data.direction, quantity: parsed.data.quantity, reason: parsed.data.reason },
          },
        })
        return updated
      })
      res.json(item)
    } catch (error) {
      if (error instanceof ResourceNotFoundError) {
        res.status(404).json({ code: 'not_found', message: 'Inventory item not found.' })
        return
      }
      if (error instanceof ResourceConflictError) {
        res.status(409).json({ code: 'stock_unavailable', message: error.message })
        return
      }
      next(error)
    }
  })

  router.post('/admin/resources/assets/:assetId/maintenance', canEditSomeAsset, async (req, res, next) => {
    const id = uuidSchema.safeParse(req.params.assetId)
    const parsed = maintenanceInputSchema.safeParse(req.body)
    if (!id.success || !parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: parsed.success ? 'The asset identifier is invalid.' : parsed.error.issues[0]?.message ?? 'Enter valid maintenance details.' })
      return
    }
    try {
      const record = await prisma.$transaction(async (transaction) => {
        const asset = await transaction.funeralAsset.findUnique({ where: { id: id.data } })
        if (!asset) throw new ResourceNotFoundError()
        assertCanEditAsset(req, asset.category)
        const maintenance = await transaction.funeralAssetMaintenance.create({
          data: { ...parsed.data, assetId: asset.id },
        })
        if (parsed.data.status !== 'COMPLETED' && asset.category === 'Vehicle') {
          const assigned = await transaction.funeralCaseResourceAssignment.findFirst({
            where: { vehicleAssetId: asset.id, funeralCase: { status: { notIn: ['COMPLETED', 'CANCELLED'] } } },
          })
          if (assigned) throw new ResourceConflictError('This vehicle is assigned to an active funeral case.')
          await transaction.funeralAsset.update({ where: { id: asset.id }, data: { status: 'MAINTENANCE' } })
        }
        await transaction.auditLog.create({
          data: {
            actorUserId: auditActor(req.sessionUser!.userId),
            entityType: 'funeral_asset_maintenance',
            entityId: maintenance.id,
            actionType: 'CREATE',
            detailsJson: { assetCode: asset.assetCode, status: maintenance.status },
          },
        })
        return maintenance
      })
      res.status(201).json(record)
    } catch (error) {
      if (error instanceof ResourceNotFoundError) {
        res.status(404).json({ code: 'not_found', message: 'Asset not found.' })
        return
      }
      if (error instanceof ResourceConflictError) {
        res.status(409).json({ code: 'asset_in_use', message: error.message })
        return
      }
      next(error)
    }
  })

  router.post('/admin/resources/assets/:assetId/custody', canEditSomeAsset, async (req, res, next) => {
    const id = uuidSchema.safeParse(req.params.assetId)
    const parsed = custodyInputSchema.safeParse(req.body)
    if (!id.success || !parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: parsed.success ? 'The asset identifier is invalid.' : parsed.error.issues[0]?.message ?? 'Enter valid custody details.' })
      return
    }
    try {
      const record = await prisma.$transaction(async (transaction) => {
        const asset = await transaction.funeralAsset.findUnique({ where: { id: id.data } })
        if (!asset) throw new ResourceNotFoundError()
        assertCanEditAsset(req, asset.category)
        const custody = await transaction.funeralAssetCustody.create({ data: { ...parsed.data, assetId: asset.id } })
        await transaction.auditLog.create({
          data: {
            actorUserId: auditActor(req.sessionUser!.userId),
            entityType: 'funeral_asset_custody',
            entityId: custody.id,
            actionType: 'CREATE',
            detailsJson: { assetCode: asset.assetCode, custodian: custody.custodian },
          },
        })
        return custody
      })
      res.status(201).json(record)
    } catch (error) {
      if (error instanceof ResourceNotFoundError) {
        res.status(404).json({ code: 'not_found', message: 'Asset not found.' })
        return
      }
      next(error)
    }
  })

  router.get('/admin/funeral-cases/:caseId/resources', requirePermission('cases', 'view', 'limited'), async (req, res, next) => {
    const id = uuidSchema.safeParse(req.params.caseId)
    if (!id.success) {
      res.status(422).json({ code: 'invalid_case_id', message: 'The funeral case identifier is invalid.' })
      return
    }
    try {
      // 'limited' is also held by every role with 'view', so it gives the widest set of branches this person may read.
      const scope = branchScope(req, 'cases', 'limited')
      if (!scope.all) {
        const funeralCase = await prisma.funeralCase.findUnique({ where: { id: id.data }, select: { branchId: true } })
        if (!inScope(scope, funeralCase?.branchId)) {
          res.status(404).json({ code: 'not_found', message: 'Funeral case not found.' })
          return
        }
      }
      const assignment = await prisma.funeralCaseResourceAssignment.findUnique({
        where: { caseId: id.data },
        include: { vehicle: true, coffin: true },
      })
      res.json(assignment)
    } catch (error) {
      next(error)
    }
  })

  router.put('/admin/funeral-cases/:caseId/resources', requirePermission('cases', 'edit'), async (req, res, next) => {
    const id = uuidSchema.safeParse(req.params.caseId)
    const parsed = caseResourceAssignmentSchema.safeParse(req.body)
    if (!id.success || !parsed.success) {
      res.status(422).json({
        code: 'validation_failed',
        message: parsed.success ? 'The funeral case identifier is invalid.' : parsed.error.issues[0]?.message ?? 'Enter valid assignment details.',
      })
      return
    }

    try {
      const assignment = await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "funeral_cases" WHERE "id" = ${id.data}::uuid FOR UPDATE`
        const funeralCase = await transaction.funeralCase.findUnique({ where: { id: id.data } })
        // A case outside the person's branches looks the same as a missing one.
        if (!funeralCase || !inScope(branchScope(req, 'cases', 'edit'), funeralCase.branchId)) throw new ResourceNotFoundError()
        if (funeralCase.status === 'COMPLETED' || funeralCase.status === 'CANCELLED') {
          throw new ResourceConflictError('Resources cannot be changed for a completed or cancelled case.')
        }
        const current = await transaction.funeralCaseResourceAssignment.findUnique({ where: { caseId: id.data } })
        const { driverName, vehicleAssetId, coffinInventoryItemId } = parsed.data

        if (vehicleAssetId) {
          await transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "funeral_assets" WHERE "id" = ${vehicleAssetId}::uuid FOR UPDATE`
          const vehicle = await transaction.funeralAsset.findUnique({ where: { id: vehicleAssetId } })
          if (!vehicle || vehicle.category !== 'Vehicle' || vehicle.status !== 'ACTIVE' || !vehicle.isCleared) {
            throw new ResourceConflictError('Choose an active, inspected, and quality-cleared vehicle from the asset register.')
          }
          const vehicleInUse = await transaction.funeralCaseResourceAssignment.findFirst({
            where: {
              vehicleAssetId,
              caseId: { not: id.data },
              funeralCase: { status: { notIn: ['COMPLETED', 'CANCELLED'] } },
            },
          })
          if (vehicleInUse) throw new ResourceConflictError('That vehicle is already assigned to another active case.')
        }

        if (coffinInventoryItemId) {
          const coffin = await transaction.funeralInventoryItem.findUnique({ where: { id: coffinInventoryItemId } })
          if (!coffin || coffin.category !== 'COFFIN' || coffin.status !== 'ACTIVE') {
            throw new ResourceConflictError('Choose an active coffin from inventory.')
          }
        }

        if (current?.coffinInventoryItemId && current.coffinInventoryItemId !== coffinInventoryItemId) {
          await transaction.funeralInventoryItem.update({
            where: { id: current.coffinInventoryItemId },
            data: { quantityOnHand: { increment: 1 } },
          })
          await transaction.funeralStockMovement.create({
            data: {
              inventoryItemId: current.coffinInventoryItemId,
              movementType: 'RELEASE',
              quantity: 1,
              occurredAt: new Date(),
              reference: funeralCase.reference,
              remarks: 'Coffin allocation released from case.',
              caseId: id.data,
              actorUserId: auditActor(req.sessionUser!.userId),
            },
          })
        }

        if (coffinInventoryItemId && current?.coffinInventoryItemId !== coffinInventoryItemId) {
          const stock = await transaction.funeralInventoryItem.updateMany({
            where: { id: coffinInventoryItemId, quantityOnHand: { gt: 0 }, status: 'ACTIVE', category: 'COFFIN' },
            data: { quantityOnHand: { decrement: 1 } },
          })
          if (stock.count !== 1) throw new ResourceConflictError('No coffins of that type are currently available.')
          await transaction.funeralStockMovement.create({
            data: {
              inventoryItemId: coffinInventoryItemId,
              movementType: 'RESERVATION',
              quantity: 1,
              occurredAt: new Date(),
              reference: funeralCase.reference,
              remarks: 'Coffin reserved for funeral case.',
              caseId: id.data,
              actorUserId: auditActor(req.sessionUser!.userId),
            },
          })
        }

        if (!driverName && !vehicleAssetId && !coffinInventoryItemId) {
          if (current) await transaction.funeralCaseResourceAssignment.delete({ where: { id: current.id } })
          await transaction.auditLog.create({
            data: {
              actorUserId: auditActor(req.sessionUser!.userId),
              entityType: 'funeral_case_resources',
              entityId: id.data,
              actionType: 'UPDATE',
              detailsJson: { action: 'clear_resource_assignment' },
            },
          })
          return null
        }

        const updated = await transaction.funeralCaseResourceAssignment.upsert({
          where: { caseId: id.data },
          create: {
            id: randomUUID(),
            caseId: id.data,
            driverName,
            vehicleAssetId,
            coffinInventoryItemId,
          },
          update: { driverName, vehicleAssetId, coffinInventoryItemId },
          include: { vehicle: true, coffin: true },
        })
        await transaction.auditLog.create({
          data: {
            actorUserId: auditActor(req.sessionUser!.userId),
            entityType: 'funeral_case_resources',
            entityId: id.data,
            actionType: 'UPDATE',
            detailsJson: { driverName, vehicleAssetId, coffinInventoryItemId },
          },
        })
        return updated
      })
      res.json(assignment)
    } catch (error) {
      if (error instanceof ResourceNotFoundError) {
        res.status(404).json({ code: 'not_found', message: 'Funeral case not found.' })
        return
      }
      if (error instanceof ResourceConflictError) {
        res.status(409).json({ code: 'resource_unavailable', message: error.message })
        return
      }
      next(error)
    }
  })

  router.use(forbiddenHandler)
  return router
}
