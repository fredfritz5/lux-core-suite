import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { createTestTenant, destroyTestTenant, type TestTenant } from "../security/testTenant.js";
import { login, startHarness, type Actor, type Harness } from "./p2Harness.js";

describe("Owner Accommodation portfolio API (real Postgres)", { timeout: 60_000 }, () => {
  let h: Harness;
  let owner: Actor;
  let manager: Actor;
  let tenant: TestTenant;
  let otherTenant: TestTenant;

  beforeAll(async () => {
    tenant = await createTestTenant(2);
    otherTenant = await createTestTenant(1);
    const [branchA, branchB] = tenant.propertyIds;
    await installUnit(tenant.tenantId, "accommodation", "ACTIVE", undefined, branchA);
    await installUnit(tenant.tenantId, "accommodation", "ACTIVE", undefined, branchB);
    owner = await login(tenant.tenantId, "OWNER", { propertyId: null });
    manager = await login(tenant.tenantId, "GM", { propertyId: branchA });
    h = await startHarness();
  }, 120_000);

  afterAll(async () => {
    await h?.close();
    for (const t of [tenant, otherTenant]) if (t) await destroyTestTenant(t.tenantId);
  }, 120_000);

  it("rejects unauthenticated and branch-manager access to organization-wide setup", async () => {
    expect((await h.call(null, "GET", "/owner/accommodation/portfolio")).status).toBe(401);
    expect((await h.call(manager, "GET", "/owner/accommodation/portfolio")).status).toBe(403);
    expect((await h.call(manager, "PUT", "/owner/accommodation/models", { activeModels: ["HOTEL_LODGE"] })).status).toBe(403);
  });

  it("shows only Accommodation-enabled branches in the verified owner's portfolio", async () => {
    const response = await h.call(owner, "GET", "/owner/accommodation/portfolio");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.branches.map((row: { property: { id: string } }) => row.property.id).sort()).toEqual(tenant.propertyIds.sort());
    expect(body.organizationModels.effective.propertyId).toBeNull();
  });

});
