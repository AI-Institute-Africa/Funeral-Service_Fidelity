import type { NextFunction, Request, Response } from 'express'

type Options = {
  /** Window length in milliseconds. */
  windowMs: number
  /** Requests allowed per key in each window. */
  max: number
  /** Names the limit in the response and keeps separate counters per route group. */
  name: string
  /** Defaults to the caller's IP address. */
  key?: (req: Request) => string
}

/**
 * Small in-process fixed-window limiter. It protects a single API instance;
 * put a shared store behind it before running more than one instance.
 */
export function rateLimit({ windowMs, max, name, key }: Options) {
  const hits = new Map<string, { count: number; resetAt: number }>()
  const sweep = setInterval(() => {
    const now = Date.now()
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k)
  }, windowMs)
  sweep.unref()

  return (req: Request, res: Response, next: NextFunction) => {
    const id = `${name}:${key ? key(req) : req.ip ?? 'unknown'}`
    const now = Date.now()
    const entry = hits.get(id)
    if (!entry || entry.resetAt <= now) {
      hits.set(id, { count: 1, resetAt: now + windowMs })
      next()
      return
    }
    entry.count += 1
    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)))
      res.status(429).json({ code: 'rate_limited', message: 'Too many requests. Please wait and try again.' })
      return
    }
    next()
  }
}
