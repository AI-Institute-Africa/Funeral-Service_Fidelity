import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assetInputSchema,
  caseResourceAssignmentSchema,
  goodsReceivedSchema,
  inventoryInputSchema,
} from './resourceValidation'

test('asset records require a unique-style code, name, and category', () => {
  assert.equal(assetInputSchema.safeParse({ assetCode: 'VH-001', name: 'Toyota Hiace', category: 'Vehicle' }).success, true)
  assert.equal(assetInputSchema.safeParse({ assetCode: '', name: 'Van', category: 'Vehicle' }).success, false)
})

test('inventory quantities cannot be negative', () => {
  assert.equal(inventoryInputSchema.safeParse({
    itemCode: 'CF-001',
    name: 'Standard coffin',
    category: 'COFFIN',
    quantityOnHand: 4,
    reorderLevel: 1,
  }).success, true)
  assert.equal(inventoryInputSchema.safeParse({
    itemCode: 'CF-001',
    name: 'Standard coffin',
    category: 'COFFIN',
    quantityOnHand: -1,
    reorderLevel: 1,
  }).success, false)
})

test('a vehicle cannot be assigned without a named driver', () => {
  const vehicleAssetId = 'c0a80123-4567-4890-8123-456789abcdef'
  assert.equal(caseResourceAssignmentSchema.safeParse({
    driverName: '',
    vehicleAssetId,
    coffinInventoryItemId: null,
  }).success, false)
  assert.equal(caseResourceAssignmentSchema.safeParse({
    driverName: 'Tariro Moyo',
    vehicleAssetId,
    coffinInventoryItemId: null,
  }).success, true)
})

test('goods receipt requires one catalog target and reconciles partial delivery quantities', () => {
  const receipt = {
    receivedAt: '2026-12-02',
    goodsReceived: 'Standard coffin',
    supplier: 'Fidelity supplier',
    quantity: 4,
    quantityExpected: 10,
    purchaseOrder: 'PO-100',
    receiver: 'Storekeeper',
    checker: 'Supervisor',
  }
  assert.equal(goodsReceivedSchema.safeParse({ ...receipt, inventoryItemId: 'c0a80123-4567-4890-8123-456789abcdef' }).success, true)
  assert.equal(goodsReceivedSchema.safeParse(receipt).success, false)
  assert.equal(goodsReceivedSchema.safeParse({
    ...receipt,
    inventoryItemId: 'c0a80123-4567-4890-8123-456789abcdef',
    quantityExpected: 3,
  }).success, false)
})
