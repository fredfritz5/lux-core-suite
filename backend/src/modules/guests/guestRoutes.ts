import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { searchGuests, toSafeGuest } from "./guestService.js";
import { recordAuditEvent, summarizeChanges, type FieldTreatment } from "../../shared/audit/auditLog.js";

// WP-8B — guest audit payloads never hold complete contact details: phone
// and email are masked, the name is recorded only as "changed". (Guest ID
// numbers are not editable through these routes and never enter the log.)
const GUEST_AUDIT_FIELDS: Record<string, FieldTreatment> = { name: "redact", phone: "phone", email: "email" };

// WP-8A1 (PF-09b, PF-10d) — every route here used to check only "is
// logged in": any staff role (Kitchen, Laundry, Security, Housekeeping)
// could list, search, read and EDIT guest name/phone/email, and the
// guest detail returned stays from every branch. Now:
//   - reads require `guests.view`; create/edit require `guests.manage`
//     (existing tenants' Front Desk/GM receive both via `reservations`,
//     Accounting receives `guests.view` via `payments` — see
//     LEGACY_IMPLIED_RESOURCES);
//   - GET /guests/:id returns only stays at the caller's authorized
//     property (a shared tenant-wide guest identity no longer implies
//     access to every stay attached to it);
//   - POST /guests now runs attachPropertyContext like every other route
//     here (fail-closed NO_ACCESS for unassigned staff in multi-branch
//     tenants).
// Guest self-service (/guest/*) is a separate auth domain and untouched.
const router = Router();

// Powers the "existing guest found" search-as-you-type on guest-entry
// forms (New Reservation, etc.) — registered before /guests/:id-shaped
// routes would ever be added, same "search" ahead of ":id" convention as
// reservationRoutes.ts. Property-scoped the same way the plain list above
// is (a guest has no propertyId of its own, so "at property X" means "has
// a reservation there") — a branch-restricted user's search stays within
// their own branch's guests, consistent with the rest of Part 1.
router.get(
  "/guests/search",
  requireAuth,
  attachPropertyContext,
  requirePermission("guests.view"),
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q) {
      res.json([]);
      return;
    }
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    const guests = await withTenant(tenantId, async (tx) => {
      const matches = await searchGuests(tx, tenantId, q);
      if (!propertyId) return matches;
      const scoped = await tx.guest.findMany({
        where: { id: { in: matches.map((g) => g.id) }, reservations: { some: { propertyId } } },
        select: { id: true },
      });
      const allowed = new Set(scoped.map((g) => g.id));
      return matches.filter((g) => allowed.has(g.id));
    });
    res.json(guests.map(toSafeGuest));
  }),
);

router.get(
  "/guests",
  requireAuth,
  attachPropertyContext,
  requirePermission("guests.view"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    // Guest has no propertyId of its own — a guest belongs to the tenant,
    // not to a single property — so "guests at property X" means "guests
    // with at least one reservation there," filtered via the relation
    // rather than a column on Guest itself.
    //
    // A real reservation *count* (not a capped, most-recent-only array)
    // is what actually lets the frontend tell a first-time guest from a
    // returning one — this loads on every visit to the Guests page, so
    // it stays a cheap aggregate here; the full stay history for one
    // specific guest is its own separate, only-fetched-on-demand route
    // below (GET /guests/:id).
    const guests = await withTenant(tenantId, (tx) =>
      tx.guest.findMany({
        where: propertyId ? { reservations: { some: { propertyId } } } : undefined,
        include: { _count: { select: { reservations: true } } },
        orderBy: { createdAt: "desc" },
      }),
    );
    // This is the tenant's full guest list, loaded on every visit to the
    // Guests page — the single most-fetched place a passwordHash/reset
    // token could otherwise have leaked from.
    res.json(guests.map(({ _count, ...guest }) => ({ ...toSafeGuest(guest), reservationCount: _count.reservations })));
  }),
);

// The full picture for one specific guest — their real stay history, not
// just a count — fetched only when someone actually opens that guest's
// detail view, not on every list load.
router.get(
  "/guests/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("guests.view"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    const guest = await withTenant(tenantId, (tx) =>
      tx.guest.findFirst({
        where: { id: req.params.id, ...(propertyId ? { reservations: { some: { propertyId } } } : {}) },
        include: {
          reservations: {
            // WP-8A1 (PF-10d / R7) — stay history is filtered to the
            // caller's authorized property. Before this, a branch-limited
            // user who could see the guest at all (one stay at their
            // branch) received every stay at every branch, with property
            // details. undefined propertyId (Owner, "All properties") still
            // returns the full history.
            where: propertyId ? { propertyId } : undefined,
            orderBy: { checkIn: "desc" },
            include: { room: { include: { roomType: true } }, property: true },
          },
        },
      }),
    );
    if (!guest) {
      res.status(404).json({ error: "Guest not found" });
      return;
    }
    const { reservations, ...safe } = guest;
    res.json({ ...toSafeGuest(safe), reservations });
  }),
);

const updateGuestSchema = z.object({
  name: z.string().min(1).optional(),
  phone: z.string().min(1).optional(),
  email: z.string().email().optional(),
});

router.patch(
  "/guests/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("guests.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateGuestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    const guest = await withTenant(tenantId, async (tx) => {
      const existing = await tx.guest.findFirst({
        where: { id: req.params.id, ...(propertyId ? { reservations: { some: { propertyId } } } : {}) },
      });
      if (!existing) return null;
      const updated = await tx.guest.update({ where: { id: req.params.id }, data: parsed.data });
      // WP-8B — same transaction as the edit; values redacted/masked.
      const changes = summarizeChanges(existing as unknown as Record<string, unknown>, parsed.data, GUEST_AUDIT_FIELDS);
      if (changes.length > 0) {
        await recordAuditEvent(tx, tenantId, {
          action: "guest.updated",
          resourceType: "guest",
          resourceId: updated.id,
          propertyId: propertyId ?? null,
          changes,
        });
      }
      return updated;
    });
    if (!guest) {
      res.status(404).json({ error: "Guest not found" });
      return;
    }
    res.json(toSafeGuest(guest));
  }),
);

const createGuestSchema = z.object({
  name: z.string().min(1),
  phone: z.string().min(1).optional(),
  email: z.string().email().optional(),
});

router.post(
  "/guests",
  requireAuth,
  attachPropertyContext,
  requirePermission("guests.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createGuestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const tenantId = req.auth!.tenantId;
    const guest = await withTenant(tenantId, async (tx) => {
      const created = await tx.guest.create({ data: { tenantId, ...parsed.data } });
      await recordAuditEvent(tx, tenantId, {
        action: "guest.created",
        resourceType: "guest",
        resourceId: created.id,
        propertyId: req.propertyContext?.propertyId ?? null,
        changes: summarizeChanges(null, parsed.data, GUEST_AUDIT_FIELDS),
      });
      return created;
    });
    res.status(201).json(toSafeGuest(guest));
  }),
);

export default router;
