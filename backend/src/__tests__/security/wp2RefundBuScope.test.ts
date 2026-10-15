import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { withTenant } from "../../shared/db/tenantContext.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import { assertRefundAuthorized, refundPayment, RefundNotAuthorizedError } from "../../modules/payments/paymentService.js";
import { createTestTenant, destroyTestTenant, type TestTenant } from "./testTenant.js";

// WP-2 (refund Business-Unit scope) — real-database tests, same
// discipline as Phase 1.1/WP-1: no mocked Prisma client, real RLS-scoped
// tenants, cleaned up afterward. assertRefundAuthorized/refundPayment
// are exactly what the PATCH /payments/:id/refund route calls in
// production.
describe("WP-2 — refund Business-Unit scope enforcement", () => {
  let tenant: TestTenant;

  async function grantRole(role: string, resources: Resource[]) {
    await setRoleResources(tenant.tenantId, role, resources);
  }

  beforeAll(async () => {
    tenant = await createTestTenant(1);
    await grantRole("TEST_RESTAURANT_ONLY", ["restaurant.pos.refund"]);
    await grantRole("TEST_BAR_ONLY", ["bar.pos.refund"]);
    await grantRole("TEST_COFFEE_ONLY", ["coffeeShop.pos.refund"]);
    await grantRole("TEST_RESTAURANT_AND_BAR", ["restaurant.pos.refund", "bar.pos.refund"]);
    await grantRole("TEST_BROAD_PAYMENTS", ["payments"]);
    await grantRole("TEST_UNRELATED_ONLY", ["spa.dashboard.view"]);
    await grantRole("TEST_NOTHING", []);
    // WP-8A1 — the explicit cross-BU refund authority, the legacy
    // finance combination that implies it, and the new Accommodation key.
    await grantRole("TEST_PAYMENTS_REFUND", ["payments.refund"]);
    await grantRole("TEST_PAYMENTS_AND_ACCOUNTING", ["payments", "accounting"]);
    await grantRole("TEST_ACCOMMODATION_REFUND", ["accommodation.payments.refund"]);
  });

  afterAll(async () => {
    await destroyTestTenant(tenant.tenantId);
  });

  // §17 — the cross-BU matrix, data-driven rather than a Restaurant-vs-Bar
  // special case, proving the fix is architectural.
  const matrix: Array<{ role: string; businessUnitId: string; expected: "allow" | "deny"; label: string }> = [
    { role: "TEST_RESTAURANT_ONLY", businessUnitId: "restaurant", expected: "allow", label: "Case 1 — Restaurant perm + Restaurant payment" },
    { role: "TEST_RESTAURANT_ONLY", businessUnitId: "bar", expected: "deny", label: "Case 2 — Restaurant perm + Bar payment" },
    { role: "TEST_RESTAURANT_ONLY", businessUnitId: "coffee_shop", expected: "deny", label: "Restaurant perm + Coffee Shop payment" },
    { role: "TEST_RESTAURANT_ONLY", businessUnitId: "spa", expected: "deny", label: "Restaurant perm + Spa payment (no BU-specific key exists for Spa)" },
    { role: "TEST_RESTAURANT_ONLY", businessUnitId: "accommodation", expected: "deny", label: "Restaurant perm + Accommodation payment" },
    { role: "TEST_BAR_ONLY", businessUnitId: "bar", expected: "allow", label: "Case 3 — Bar perm + Bar payment" },
    { role: "TEST_BAR_ONLY", businessUnitId: "restaurant", expected: "deny", label: "Case 4 — Bar perm + Restaurant payment" },
    { role: "TEST_COFFEE_ONLY", businessUnitId: "coffee_shop", expected: "allow", label: "Coffee Shop perm + Coffee Shop payment" },
    { role: "TEST_COFFEE_ONLY", businessUnitId: "bar", expected: "deny", label: "Coffee Shop perm + Bar payment" },
    { role: "TEST_RESTAURANT_AND_BAR", businessUnitId: "restaurant", expected: "allow", label: "Case 5 — dual-permission holder, Restaurant payment" },
    { role: "TEST_RESTAURANT_AND_BAR", businessUnitId: "bar", expected: "allow", label: "Case 5 — dual-permission holder, Bar payment" },
    { role: "TEST_RESTAURANT_AND_BAR", businessUnitId: "coffee_shop", expected: "deny", label: "dual-permission holder does not gain a third BU" },
    // WP-8A1 (PF-11) — CHANGED CONTRACT. Before WP-8A1 these five rows
    // asserted ALLOW: the broad `payments` resource (FRONT_DESK's default
    // grant for receiving payments) was a universal, every-BU, full-amount
    // refund authority. That is exactly the vulnerability WP-8A1 was
    // ordered to close (brief §8: "Front Desk cannot refund merely because
    // it has `payments`"), so they now assert DENY. Refund authority comes
    // only from `payments.refund`, a BU's own refund key, or a bypass role.
    { role: "TEST_BROAD_PAYMENTS", businessUnitId: "restaurant", expected: "deny", label: "WP-8A1 — broad payments alone no longer refunds Restaurant" },
    { role: "TEST_BROAD_PAYMENTS", businessUnitId: "spa", expected: "deny", label: "WP-8A1 — broad payments alone no longer refunds Spa" },
    { role: "TEST_BROAD_PAYMENTS", businessUnitId: "accommodation", expected: "deny", label: "WP-8A1 — broad payments alone no longer refunds Accommodation" },
    { role: "TEST_BROAD_PAYMENTS", businessUnitId: "gym", expected: "deny", label: "WP-8A1 — broad payments alone no longer refunds Gym" },
    { role: "TEST_NOTHING", businessUnitId: "restaurant", expected: "deny", label: "Case 6 — no refund permission at all" },
    { role: "TEST_UNRELATED_ONLY", businessUnitId: "spa", expected: "deny", label: "Case 7 — unrelated permission does not grant refund even within the same BU" },
    { role: "TEST_UNRELATED_ONLY", businessUnitId: "restaurant", expected: "deny", label: "Case 7 — unrelated permission grants nothing elsewhere either" },
    { role: "TEST_NOTHING", businessUnitId: "not-a-real-bu", expected: "deny", label: "Case 13 — an unmapped/unrecognized businessUnitId fails closed, not wildcard" },
    { role: "TEST_BROAD_PAYMENTS", businessUnitId: "not-a-real-bu", expected: "deny", label: "WP-8A1 — broad payments alone no longer covers an unrecognized BU either" },
    // WP-8A1 — the explicit cross-BU refund authority covers every BU,
    // including one with no BU-specific key and an unrecognized one.
    { role: "TEST_PAYMENTS_REFUND", businessUnitId: "restaurant", expected: "allow", label: "WP-8A1 — payments.refund covers Restaurant" },
    { role: "TEST_PAYMENTS_REFUND", businessUnitId: "accommodation", expected: "allow", label: "WP-8A1 — payments.refund covers Accommodation" },
    { role: "TEST_PAYMENTS_REFUND", businessUnitId: "spa", expected: "allow", label: "WP-8A1 — payments.refund covers Spa (no BU-specific key exists)" },
    { role: "TEST_PAYMENTS_REFUND", businessUnitId: "not-a-real-bu", expected: "allow", label: "WP-8A1 — payments.refund covers an unrecognized BU" },
    // WP-8A1 — existing tenants: `payments` + `accounting` (GM/ACCOUNTING's
    // legacy combination) implies payments.refund; `payments` alone does not.
    { role: "TEST_PAYMENTS_AND_ACCOUNTING", businessUnitId: "gym", expected: "allow", label: "WP-8A1 — legacy payments+accounting implies payments.refund" },
    // WP-8A1 — Accommodation joins the BU refund map, scoped to itself only.
    { role: "TEST_ACCOMMODATION_REFUND", businessUnitId: "accommodation", expected: "allow", label: "WP-8A1 — accommodation.payments.refund + Accommodation payment" },
    { role: "TEST_ACCOMMODATION_REFUND", businessUnitId: "restaurant", expected: "deny", label: "WP-8A1 — Accommodation-only refund authority cannot refund Restaurant" },
    { role: "TEST_ACCOMMODATION_REFUND", businessUnitId: "spa", expected: "deny", label: "WP-8A1 — Accommodation-only refund authority cannot refund Spa" },
  ];

  for (const { role, businessUnitId, expected, label } of matrix) {
    it(`${label} → ${expected.toUpperCase()}`, async () => {
      if (expected === "allow") {
        await expect(assertRefundAuthorized(tenant.tenantId, role, businessUnitId)).resolves.not.toThrow();
      } else {
        await expect(assertRefundAuthorized(tenant.tenantId, role, businessUnitId)).rejects.toBeInstanceOf(RefundNotAuthorizedError);
      }
    });
  }

  it("Case 14 — OWNER (bypassesPermissionChecks) is authorized for every BU, unchanged", async () => {
    await expect(assertRefundAuthorized(tenant.tenantId, "OWNER", "restaurant")).resolves.not.toThrow();
    await expect(assertRefundAuthorized(tenant.tenantId, "OWNER", "spa")).resolves.not.toThrow();
    await expect(assertRefundAuthorized(tenant.tenantId, "OWNER", "not-a-real-bu")).resolves.not.toThrow();
  });

  it("Case 15 — GM's seeded grants still authorize refunds across BUs, unchanged (now via payments.refund, not via `payments`)", async () => {
    await expect(assertRefundAuthorized(tenant.tenantId, "GM", "restaurant")).resolves.not.toThrow();
    await expect(assertRefundAuthorized(tenant.tenantId, "GM", "spa")).resolves.not.toThrow();
  });

  it("WP-8A1 — seeded FRONT_DESK (holds `payments`) is denied refunds for every BU, Accommodation included", async () => {
    for (const bu of ["accommodation", "restaurant", "bar", "spa"]) {
      await expect(assertRefundAuthorized(tenant.tenantId, "FRONT_DESK", bu)).rejects.toBeInstanceOf(RefundNotAuthorizedError);
    }
  });

  describe("full refundPayment() integration — real Payment rows, real tenant/property scope", () => {
    async function createCompletedPayment(overrides: { businessUnitId: string; gatewayPaymentId?: string }) {
      return withTenant(tenant.tenantId, (tx) =>
        tx.payment.create({
          data: {
            tenantId: tenant.tenantId,
            propertyId: tenant.propertyIds[0],
            businessUnitId: overrides.businessUnitId,
            amount: 1000,
            method: "CASH",
            status: "COMPLETED",
            gatewayPaymentId: overrides.gatewayPaymentId,
          },
        }),
      );
    }

    it("Case 8 — same tenant + same property + wrong BU permission is denied end-to-end", async () => {
      const payment = await createCompletedPayment({ businessUnitId: "restaurant" });
      await expect(
        refundPayment(tenant.tenantId, payment.id, { reason: "test" }, tenant.propertyIds[0], "TEST_BAR_ONLY"),
      ).rejects.toBeInstanceOf(RefundNotAuthorizedError);

      // Nothing changed — proves the denial happened before any mutation.
      const unchanged = await withTenant(tenant.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id: payment.id } }));
      expect(unchanged.status).toBe("COMPLETED");
      expect(unchanged.refundedAt).toBeNull();
    });

    it("Cases 9/12 — client cannot spoof authorization: refundPayment takes no businessUnitId input at all, only the actor's role and the payment's own id", async () => {
      // There is no businessUnitId parameter on refundPayment to spoof —
      // this test documents and proves that by construction: the only
      // way the target BU enters the decision is via the loaded Payment
      // row itself.
      const payment = await createCompletedPayment({ businessUnitId: "bar" });
      const result = await refundPayment(tenant.tenantId, payment.id, { reason: "test" }, tenant.propertyIds[0], "TEST_BAR_ONLY");
      expect(result.status).toBe("REFUNDED");
    });

    it("correct-BU permission succeeds end-to-end", async () => {
      const payment = await createCompletedPayment({ businessUnitId: "restaurant" });
      const result = await refundPayment(tenant.tenantId, payment.id, { reason: "test" }, tenant.propertyIds[0], "TEST_RESTAURANT_ONLY");
      expect(result.status).toBe("REFUNDED");
    });

    it("Case 16 — authorization denial happens before any external gateway side effect", async () => {
      // A payment with a (fake) gatewayPaymentId would, if authorization
      // passed, hit refundRazzoPayPayment — a real network call this
      // test must never trigger. Denial must happen strictly before that
      // branch. A clean RefundNotAuthorizedError (not a network/fetch
      // error) is the proof: it's only possible if execution never
      // reached the gateway call at all.
      const payment = await createCompletedPayment({ businessUnitId: "restaurant", gatewayPaymentId: "fake-gateway-id-should-never-be-called" });
      await expect(
        refundPayment(tenant.tenantId, payment.id, { reason: "test" }, tenant.propertyIds[0], "TEST_BAR_ONLY"),
      ).rejects.toBeInstanceOf(RefundNotAuthorizedError);

      const unchanged = await withTenant(tenant.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id: payment.id } }));
      expect(unchanged.status).toBe("COMPLETED");
    });

    it("Case 10 — cross-property denial is unaffected by this change (Phase 1.1 branch isolation still applies first)", async () => {
      const otherTenant = await createTestTenant(1);
      const payment = await createCompletedPayment({ businessUnitId: "restaurant" });
      // Wrong property context entirely (belongs to a different tenant's
      // property) — assertPropertyContextMatch should reject before
      // authorization is even reached.
      await expect(
        refundPayment(tenant.tenantId, payment.id, { reason: "test" }, otherTenant.propertyIds[0], "TEST_RESTAURANT_ONLY"),
      ).rejects.toThrow();
      await destroyTestTenant(otherTenant.tenantId);
    });
  });
});
