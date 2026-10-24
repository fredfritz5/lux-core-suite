import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { createTestTenant, destroyTestTenant, type TestTenant } from "../security/testTenant.js";
import { login, startHarness, type Actor, type Harness } from "./p2Harness.js";

// UX-3 — the guided setup endpoint against real Postgres: progress comes from stored facts, and rooms created
// the ordinary way (no explicit eligibility rows) count as Hotel & Lodge units.
describe("Guided accommodation setup API (real Postgres)", { timeout: 60_000 }, () => {
  let h: Harness;
  let owner: Actor;
  let manager: Actor;
  let tenant: TestTenant;
  let otherTenant: TestTenant;
  let propertyId: string;

  const guide = async (actor: Actor | null, pid = propertyId) => h.call(actor, "GET", `/accommodation/guided-setup?propertyId=${pid}`);
  const step = (body: { steps: { key: string; status: string }[] }, key: string) => body.steps.find((s) => s.key === key)!;

  beforeAll(async () => {
    tenant = await createTestTenant(1);
    otherTenant = await createTestTenant(1);
    propertyId = tenant.propertyIds[0];
    await installUnit(tenant.tenantId, "accommodation", "ACTIVE", undefined, propertyId);
    owner = await login(tenant.tenantId, "OWNER", { propertyId: null });
    manager = await login(tenant.tenantId, "GM", { propertyId });
    h = await startHarness();
  }, 120_000);

  afterAll(async () => {
    await h?.close();
    for (const t of [tenant, otherTenant]) if (t) await destroyTestTenant(t.tenantId);
  }, 120_000);

  it("needs a signed-in user with property permission, and never crosses tenants", async () => {
    expect((await guide(null)).status).toBe(401);
    expect((await guide(owner, otherTenant.propertyIds[0])).status).toBeGreaterThanOrEqual(403);
  });

  it("starts with nothing done and says what to do next", async () => {
    const res = await guide(owner);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.steps.map((s: { key: string }) => s.key)).toEqual(["models", "property", "units", "pricing", "team", "open"]);
    expect(step(body, "units").status).toBe("TODO");
    expect(step(body, "open").status).not.toBe("DONE");
    expect(body.complete).toBe(false);
    expect(body.nextStepKey).toBe("models");
  });

  it("counts an ordinarily created room and a priced room type, and opens bookings for Hotel & Lodge", async () => {
    await withTenant(tenant.tenantId, async (tx) => {
      const type = await tx.roomType.create({ data: { tenantId: tenant.tenantId, propertyId, name: "Standard", basePrice: 6500 } });
      await tx.room.create({ data: { tenantId: tenant.tenantId, propertyId, roomTypeId: type.id, label: "101" } });
    });
    const body = await (await guide(owner)).json();
    expect(step(body, "units").status).toBe("DONE");
    expect(step(body, "pricing").status).toBe("DONE");
    expect(step(body, "open").status).toBe("DONE");
  });
});
