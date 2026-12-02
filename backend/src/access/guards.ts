import type { NextFunction, Request, RequestHandler, Response } from 'express'
import { roleCan, isStaffRole, type Action, type ModuleName } from './permissions'

type Assignment = { role: string; branchId: string | null }

/** Assignments of the current user that grant `action` in `module`. Customers and unassigned admins get none. */
export function grantingAssignments(req: Request, module: ModuleName, action: Action): Assignment[] {
  const user = req.sessionUser
  if (!user || user.role !== 'ADMIN') return []
  return user.assignments.filter((a) => isStaffRole(a.role) && roleCan(a.role, module, action))
}

export function hasPermission(req: Request, module: ModuleName, action: Action): boolean {
  return grantingAssignments(req, module, action).length > 0
}

/**
 * Server-side permission check. Several actions mean "any of these".
 * 401 with no session, 403 when signed in without the permission.
 */
export function requirePermission(module: ModuleName, ...actions: Action[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.sessionUser) {
      res.status(401).json({ code: 'unauthenticated', message: 'Sign in to continue.' })
      return
    }
    if (!actions.some((action) => hasPermission(req, module, action))) {
      res.status(403).json({ code: 'forbidden', message: 'Your role does not allow this.' })
      return
    }
    next()
  }
}

export type BranchScope = { all: true } | { all: false; branchIds: string[] }

/** Which branches the user may see for `action` in `module`. A role with no branch applies to every branch. */
export function branchScope(req: Request, module: ModuleName, action: Action): BranchScope {
  const grants = grantingAssignments(req, module, action)
  if (grants.some((g) => g.branchId === null)) return { all: true }
  return { all: false, branchIds: [...new Set(grants.map((g) => g.branchId as string))] }
}

/** Prisma `where` fragment limiting a branch-owned table (column `branchId`) to the user's scope. */
export function branchWhere(scope: BranchScope): { branchId?: { in: string[] } } {
  return scope.all ? {} : { branchId: { in: scope.branchIds } }
}

export function inScope(scope: BranchScope, branchId: string | null | undefined): boolean {
  return scope.all || (branchId != null && scope.branchIds.includes(branchId))
}
