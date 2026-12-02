import { prisma } from '../lib/prisma'

export type OptionChoice = {
  id: string
  label: string
  priceDelta: number
}

export type OptionGroup = {
  id: string
  label: string
  choices: OptionChoice[]
}

export type Personalisation = {
  label: string
  placeholder: string
  maxLength: number
  required?: boolean
}

export type Fulfilment = 'delivery' | 'service'

export type MarketplaceItem = {
  id: string
  category: string
  title: string
  description: string
  price: number
  accent: string
  image?: string
  provider?: string
  leadTime?: string
  fulfilment?: Fulfilment
  details?: string
  includes?: string[]
  options?: OptionGroup[]
  personalisation?: Personalisation
}

export type OrderLineInput = {
  itemId: string
  options: Record<string, string>
  quantity: number
  personalisation?: string
}

export type PricedLine = {
  itemId: string
  title: string
  provider?: string
  image?: string
  optionLabels: string[]
  quantity: number
  unitPrice: number
  lineTotal: number
  personalisation?: string
  fulfilment: Fulfilment
}

export const DELIVERY_FEE = 25
export const MAX_QUANTITY = 10
export const DELIVERY_TOWNS = ['Harare', 'Bulawayo', 'Mutare', 'Gweru', 'Chitungwiza'] as const

const toDataUri = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`

const frame = (background: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" preserveAspectRatio="xMidYMid slice">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">${background}</linearGradient></defs>
  <rect width="640" height="480" fill="url(#bg)"/>${body}</svg>`

const stops = (a: string, b: string) => `<stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/>`

const petals = (cx: number, cy: number, r: number, count: number, fill: string, size: number) =>
  Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2
    return `<circle cx="${(cx + Math.cos(angle) * r).toFixed(1)}" cy="${(cy + Math.sin(angle) * r).toFixed(1)}" r="${size}" fill="${fill}"/>`
  }).join('')

const plaqueArt = toDataUri(
  frame(
    stops('#d9d2c5', '#b9b0a0'),
    `<path d="M215 390V200a105 105 0 0 1 210 0V390Z" fill="#2e2e33"/>
     <path d="M231 380V202a89 89 0 0 1 178 0V380Z" fill="none" stroke="#8f8a7d" stroke-width="2"/>
     <path d="M320 150v52M298 172h44" stroke="#d8c48a" stroke-width="5" stroke-linecap="round"/>
     <rect x="262" y="232" width="116" height="8" rx="4" fill="#cfc7b2"/>
     <rect x="278" y="258" width="84" height="6" rx="3" fill="#8f8a7d"/>
     <rect x="288" y="284" width="64" height="6" rx="3" fill="#8f8a7d"/>
     <rect x="180" y="390" width="280" height="30" rx="6" fill="#4b4b52"/>
     <rect x="150" y="420" width="340" height="22" rx="6" fill="#5b5b63"/>`,
  ),
)

const wreathArt = toDataUri(
  frame(
    stops('#e8efe1', '#c9d8bf'),
    `<circle cx="320" cy="240" r="128" fill="none" stroke="#4f7a4a" stroke-width="46"/>
     ${petals(320, 240, 128, 14, '#f4f0e6', 22)}
     ${petals(320, 240, 128, 9, '#c8102e', 14)}
     ${petals(320, 240, 128, 7, '#e2c37b', 9)}
     <path d="M290 372l30 56 30-56z" fill="#c8102e" opacity="0.9"/>`,
  ),
)

const repatriationArt = toDataUri(
  frame(
    stops('#bcd6e6', '#eaf3f4'),
    `<ellipse cx="170" cy="120" rx="70" ry="22" fill="#fff" opacity="0.8"/>
     <ellipse cx="490" cy="90" rx="56" ry="18" fill="#fff" opacity="0.7"/>
     <path d="M110 300 L520 190 Q560 180 570 200 Q560 224 520 230 L330 282 L250 360 L222 354 L268 286 L170 312 L140 350 L112 344 L134 300 Z" fill="#2e4c63"/>
     <path d="M40 410 Q320 350 600 410" stroke="#7fa3b8" stroke-width="3" fill="none" stroke-dasharray="10 12"/>`,
  ),
)

const marqueeArt = toDataUri(
  frame(
    stops('#f3e7cf', '#e6d2a8'),
    `<path d="M90 300 L320 110 L550 300 Z" fill="#fbf8f0" stroke="#c9b27a" stroke-width="4"/>
     <path d="M90 300 H550 V380 H90 Z" fill="#efe6d0" stroke="#c9b27a" stroke-width="4"/>
     <path d="M200 380 V300 M320 380 V300 M440 380 V300" stroke="#c9b27a" stroke-width="4"/>
     ${[150, 210, 270, 330, 390, 450].map((x) => `<rect x="${x}" y="400" width="34" height="34" rx="6" fill="#8a6a1f" opacity="0.75"/>`).join('')}`,
  ),
)

const videoArt = toDataUri(
  frame(
    stops('#3b3358', '#c8635a'),
    `<rect x="120" y="120" width="400" height="250" rx="20" fill="#16131f" opacity="0.88"/>
     <circle cx="320" cy="245" r="52" fill="#e2c37b"/>
     <path d="M304 218l50 27-50 27z" fill="#16131f"/>
     <rect x="150" y="338" width="340" height="8" rx="4" fill="#4b4560"/>
     <rect x="150" y="338" width="150" height="8" rx="4" fill="#e2c37b"/>`,
  ),
)

const stationeryArt = toDataUri(
  frame(
    stops('#efe6d8', '#dccdb5'),
    `<g transform="rotate(-8 250 250)"><rect x="150" y="100" width="230" height="310" rx="10" fill="#fffdf8" stroke="#cdbb95" stroke-width="3"/>
       <rect x="185" y="150" width="160" height="10" rx="5" fill="#8a6a1f"/>
       <rect x="185" y="190" width="120" height="6" rx="3" fill="#b9b0a0"/>
       <rect x="185" y="215" width="150" height="6" rx="3" fill="#b9b0a0"/>
       <rect x="185" y="240" width="135" height="6" rx="3" fill="#b9b0a0"/></g>
     <g transform="rotate(7 400 260)"><rect x="300" y="130" width="200" height="280" rx="10" fill="#f7f0e1" stroke="#cdbb95" stroke-width="3"/>
       <path d="M400 200v50M380 225h40" stroke="#c8102e" stroke-width="5" stroke-linecap="round"/>
       <rect x="340" y="290" width="120" height="8" rx="4" fill="#b9b0a0"/></g>`,
  ),
)

export const MARKETPLACE_CATALOGUE: MarketplaceItem[] = [
  {
    category: 'Memorial',
    id: 'granite-plaque',
    title: 'Granite remembrance plaque',
    description: 'Hand-finished headstone options with personalised engraving and family wording.',
    price: 420,
    accent: '✦',
    image: plaqueArt,
    provider: 'Bulawayo Stone Works',
    leadTime: '10 to 14 days',
    fulfilment: 'delivery',
    details:
      'Cut, polished and engraved by hand in Bulawayo. We send you a proof of the wording before anything is engraved, so there are no surprises.',
    includes: ['Hand-polished granite or marble', 'Engraving of your wording', 'Free proof before engraving', 'Fixing kit'],
    options: [
      {
        id: 'material',
        label: 'Material',
        choices: [
          { id: 'black', label: 'Black granite', priceDelta: 0 },
          { id: 'grey', label: 'Grey granite', priceDelta: -40 },
          { id: 'marble', label: 'White marble', priceDelta: 90 },
        ],
      },
      {
        id: 'size',
        label: 'Size',
        choices: [
          { id: 'standard', label: 'Standard, 40 × 30 cm', priceDelta: 0 },
          { id: 'large', label: 'Large, 60 × 40 cm', priceDelta: 160 },
        ],
      },
    ],
    personalisation: {
      label: 'Engraving wording',
      placeholder: 'Grace Nyathi\n1949 – 2025\nA mother to many',
      maxLength: 120,
      required: true,
    },
  },
  {
    category: 'Flowers',
    id: 'wreath-package',
    title: 'Wreath & sympathy package',
    description: 'Fresh floral arrangements for church services, graveside ceremonies and family spaces.',
    price: 180,
    accent: '❀',
    image: wreathArt,
    provider: 'Msasa Florists',
    leadTime: 'Next day',
    fulfilment: 'delivery',
    details:
      'Arranged on the morning of delivery from seasonal flowers, with a handwritten card. We can deliver to a church, a home or the graveside.',
    includes: ['Fresh seasonal flowers', 'Handwritten card with your message', 'Delivery to the venue of your choice'],
    options: [
      {
        id: 'size',
        label: 'Size',
        choices: [
          { id: 'standard', label: 'Standard', priceDelta: 0 },
          { id: 'large', label: 'Large', priceDelta: 60 },
          { id: 'premium', label: 'Premium', priceDelta: 140 },
        ],
      },
    ],
    personalisation: { label: 'Message on the card', placeholder: 'With love and deepest sympathy', maxLength: 140 },
  },
  {
    category: 'Services',
    id: 'repatriation-coordination',
    title: 'Repatriation coordination',
    description: 'Trusted transport and document guidance for families arranging funerals across borders.',
    price: 1200,
    accent: '✈',
    image: repatriationArt,
    provider: 'Safe Passage Logistics',
    leadTime: 'Starts within 24 hours',
    fulfilment: 'service',
    details:
      'A named coordinator handles transport, permits and paperwork between countries, and keeps your family updated at every stage.',
    includes: ['A named coordinator', 'Permits and documentation', 'Cross-border transport', 'Updates to the family by WhatsApp'],
    options: [
      {
        id: 'region',
        label: 'Destination',
        choices: [
          { id: 'sadc', label: 'Within Southern Africa', priceDelta: 0 },
          { id: 'africa', label: 'Elsewhere in Africa', priceDelta: 800 },
          { id: 'world', label: 'International', priceDelta: 2400 },
        ],
      },
    ],
  },
  {
    category: 'Venue',
    id: 'marquee-hire',
    title: 'Marquee & seating hire',
    description: 'Chairs, canopies and guest comfort packages for gatherings and memorial venues.',
    price: 680,
    accent: '▣',
    image: marqueeArt,
    provider: 'Highveld Events',
    leadTime: 'Book 3 days ahead',
    fulfilment: 'service',
    details: 'Set up the day before and collected the day after, so your family never has to think about it.',
    includes: ['Marquee or canopy', 'Chairs and tables', 'Set-up and collection'],
    options: [
      {
        id: 'guests',
        label: 'Seating for',
        choices: [
          { id: '50', label: '50 guests', priceDelta: 0 },
          { id: '100', label: '100 guests', priceDelta: 320 },
          { id: '200', label: '200 guests', priceDelta: 780 },
        ],
      },
    ],
  },
  {
    category: 'Media',
    id: 'video-tribute',
    title: 'Memorial video tribute',
    description: 'A professionally composed tribute video built from family photos, voice notes and stories.',
    price: 340,
    accent: '◉',
    image: videoArt,
    provider: 'Remembered Studio',
    leadTime: '5 working days',
    fulfilment: 'service',
    details: 'Send us photographs, voice notes and a few favourite stories; we will compose them into a film for the service and for the family to keep.',
    includes: ['Editing of your photos and clips', 'Music licensing', 'A copy for the family'],
    options: [
      {
        id: 'length',
        label: 'Length',
        choices: [
          { id: '3', label: 'About 3 minutes', priceDelta: 0 },
          { id: '5', label: 'About 5 minutes', priceDelta: 120 },
        ],
      },
    ],
  },
  {
    category: 'Services',
    id: 'stationery-pack',
    title: 'Programme & stationery pack',
    description: 'Printed funeral programmes, keepsakes and order-of-service stationery for the ceremony.',
    price: 260,
    accent: '✎',
    image: stationeryArt,
    provider: 'Fine Print Zimbabwe',
    leadTime: '3 working days',
    fulfilment: 'delivery',
    details: 'Programmes on quality card with a portrait on the cover, ready for the service.',
    includes: ['Designed programme', 'Printing on quality card', 'Delivery to the family'],
    options: [
      {
        id: 'count',
        label: 'Quantity',
        choices: [
          { id: '50', label: '50 programmes', priceDelta: 0 },
          { id: '100', label: '100 programmes', priceDelta: 90 },
          { id: '200', label: '200 programmes', priceDelta: 210 },
        ],
      },
    ],
    personalisation: { label: 'Name for the cover', placeholder: 'In loving memory of…', maxLength: 80, required: true },
  },
]

let seeded = false

export async function ensureMarketplaceProductsSeeded(): Promise<void> {
  if (seeded) return
  try {
    for (const item of MARKETPLACE_CATALOGUE) {
      await prisma.marketplaceProduct.upsert({
        where: { sku: item.id },
        update: {
          name: item.title,
          category: item.category,
          description: item.description,
          price: item.price,
          isActive: true,
        },
        create: {
          sku: item.id,
          name: item.title,
          category: item.category,
          description: item.description,
          price: item.price,
          stockQuantity: 100,
          isActive: true,
        },
      })
    }
    seeded = true
  } catch {
    // Non-fatal: static catalogue still serves reads if DB is temporarily unavailable
  }
}

export function resolveOptions(item: MarketplaceItem, chosen: Record<string, string>) {
  const groups = item.options ?? []
  if (Object.keys(chosen).some((groupId) => !groups.some((group) => group.id === groupId))) return null

  const labels: string[] = []
  const selected: Record<string, string> = {}
  let delta = 0
  for (const group of groups) {
    const choice = group.choices.find((candidate) => candidate.id === (chosen[group.id] ?? group.choices[0]?.id))
    if (!choice) return null
    labels.push(choice.label)
    selected[group.id] = choice.id
    delta += choice.priceDelta
  }
  return { labels, delta, selected }
}

export type PricingResult =
  | { ok: true; lines: PricedLine[]; subtotal: number; deliveryFee: number; total: number }
  | { ok: false; details: Record<string, string> }

export function priceLines(requested: OrderLineInput[], catalogue: MarketplaceItem[] = MARKETPLACE_CATALOGUE): PricingResult {
  if (requested.length === 0) return { ok: false, details: { lines: 'Your basket is empty' } }
  if (requested.length > 20) return { ok: false, details: { lines: 'Too many different items in one order' } }

  const lines: PricedLine[] = []
  for (const [index, request] of requested.entries()) {
    const key = `lines.${index}`
    const item = catalogue.find((candidate) => candidate.id === request.itemId)
    if (!item) return { ok: false, details: { [key]: 'That item is no longer available' } }

    if (!Number.isInteger(request.quantity) || request.quantity < 1 || request.quantity > MAX_QUANTITY) {
      return { ok: false, details: { [key]: `Choose a quantity between 1 and ${MAX_QUANTITY}` } }
    }

    const resolved = resolveOptions(item, request.options ?? {})
    if (!resolved) return { ok: false, details: { [key]: 'One of the chosen options isn’t available' } }

    const text = request.personalisation?.trim() ?? ''
    if (item.personalisation) {
      if (item.personalisation.required && !text) {
        return { ok: false, details: { [key]: `${item.personalisation.label} is needed for this item` } }
      }
      if (text.length > item.personalisation.maxLength) {
        return { ok: false, details: { [key]: `${item.personalisation.label} is too long` } }
      }
    } else if (text) {
      return { ok: false, details: { [key]: 'This item can’t be personalised' } }
    }

    const price = item.price + resolved.delta
    lines.push({
      itemId: item.id,
      title: item.title,
      ...(item.provider && { provider: item.provider }),
      ...(item.image && { image: item.image }),
      optionLabels: resolved.labels,
      quantity: request.quantity,
      unitPrice: price,
      lineTotal: price * request.quantity,
      ...(text && { personalisation: text }),
      fulfilment: item.fulfilment ?? 'delivery',
    })
  }

  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0)
  const deliveryFee = lines.some((line) => line.fulfilment === 'delivery') ? DELIVERY_FEE : 0
  return { ok: true, lines, subtotal, deliveryFee, total: subtotal + deliveryFee }
}
