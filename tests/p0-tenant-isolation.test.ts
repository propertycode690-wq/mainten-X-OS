import { describe, it, expect, vi, afterEach } from "vitest";
import { buildApp } from "../src/app.js";
import { adminService } from "../src/modules/admin/admin.service.js";
import { warehouseService } from "../src/modules/warehouse/warehouse.service.js";
import * as requireModuleMod from "../src/middleware/requireModule.js";
import { db, pool } from "../src/config/database.js";
import { users, roles, tenants, subscriptions } from "../src/db/schema/index.js";

const TENANT_A = "00000000-0000-4000-8000-000000000101";
const TENANT_B = "00000000-0000-4000-8000-000000000202";

const USERS = {
  tenantA: {
    admin: "00000000-0000-4000-8000-000000001001",
    quality: "00000000-0000-4000-8000-000000001002",
    supervisor: "00000000-0000-4000-8000-000000001003",
    operator: "00000000-0000-4000-8000-000000001004",
  },
  tenantB: {
    admin: "00000000-0000-4000-8000-000000002001",
    quality: "00000000-0000-4000-8000-000000002002",
    supervisor: "00000000-0000-4000-8000-000000002003",
    operator: "00000000-0000-4000-8000-000000002004",
  },
};

function makeThenableQuery<T>(rows: T[]) {
  const promise = Promise.resolve(rows);
  const chain: any = {
    from: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => promise,
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  };
  return chain;
}

function mockAuthDb(userId: string, tenantId: string, roleCode: string, subRows: any[] = []) {
  vi.spyOn(db, "select").mockImplementation(() => {
    const chain: any = {
      from: (table: any) => {
        if (table === users) {
          return makeThenableQuery([
            {
              id: userId,
              tenantId,
              plantId: null,
              roleId: "00000000-0000-4000-8000-00000000r001",
              isMasterAdmin: false,
              status: "ACTIVE",
            },
          ]);
        }
        if (table === roles) {
          return makeThenableQuery([
            {
              id: "00000000-0000-4000-8000-00000000r001",
              tenantId,
              code: roleCode,
            },
          ]);
        }
        if (table === tenants) {
          return makeThenableQuery([
            {
              id: tenantId,
              status: "ACTIVE",
              plan: "Plant Pilot",
            },
          ]);
        }
        if (table === subscriptions) {
          return makeThenableQuery(subRows);
        }
        return makeThenableQuery([]);
      },
    };
    return chain;
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Task 4: Tenant & Role Isolation (P0-10, P0-11, P0-12, P0-15)", () => {
  describe("4.1 (P0-12): Tenant-scoped userRoles & role validation", () => {
    it("returns 404 when Tenant A admin tries to update a Tenant B user", async () => {
      vi.spyOn(db, "select").mockImplementation(() => makeThenableQuery([]));

      await expect(
        adminService.editUser(TENANT_A, USERS.tenantB.operator, { role: "supervisor" })
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it("returns 404 when Tenant A admin tries to remap role of a Tenant B user", async () => {
      vi.spyOn(db, "select").mockImplementation(() => makeThenableQuery([]));

      await expect(
        adminService.updateUserRoleMapping(TENANT_A, USERS.tenantB.operator, "supervisor")
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it("returns 400 when assigning a role that does not exist", async () => {
      vi.spyOn(db, "select").mockImplementation(() => ({
        from: (table: any) => {
          if (table === users) {
            return makeThenableQuery([
              { id: USERS.tenantA.operator, tenantId: TENANT_A, email: "op@a.com", status: "ACTIVE" },
            ]);
          }
          return makeThenableQuery([]);
        },
      }) as any);

      await expect(
        adminService.updateUserRoleMapping(TENANT_A, USERS.tenantA.operator, "non_existent_role")
      ).rejects.toMatchObject({ statusCode: 400 });
    });
  });

  describe("4.2 (P0-11): Block editing global/shared or cross-tenant roles", () => {
    it("returns 403 when Tenant A admin tries to edit a global/system role", async () => {
      const globalRoleId = "00000000-0000-4000-8000-000000009001";
      vi.spyOn(adminService as any, "ensurePermissionsSeeded").mockResolvedValue(undefined);

      let roleCall = 0;
      vi.spyOn(db, "select").mockImplementation(() => ({
        from: (table: any) => {
          if (table === roles) {
            roleCall += 1;
            // First roles query is tenant-scoped (empty), second is global roles (matches)
            if (roleCall === 1) return makeThenableQuery([]);
            return makeThenableQuery([{ id: globalRoleId, code: "operator", name: "Operator", tenantId: null, isSystem: true }]);
          }
          return makeThenableQuery([]);
        },
      }) as any);

      await expect(
        adminService.updatePermissionMatrix(TENANT_A, {
          roleKey: "operator",
          permissions: { admin: { manage: true } },
        })
      ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("returns 404 when Tenant A admin tries to edit another tenant's role (not visible in Tenant A)", async () => {
      vi.spyOn(adminService as any, "ensurePermissionsSeeded").mockResolvedValue(undefined);
      vi.spyOn(db, "select").mockImplementation(() => makeThenableQuery([]));

      await expect(
        adminService.updatePermissionMatrix(TENANT_A, {
          roleKey: "tenant_b_custom_role",
          permissions: { produce: { view: true } },
        })
      ).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe("4.3 (P0-10): Traceability batch tenant isolation & role limits", () => {
    it("returns 404 when Tenant A tries to delete a Tenant B batch", async () => {
      vi.spyOn(pool, "query").mockResolvedValue({ rows: [], rowCount: 0 } as any);

      await expect(
        warehouseService.deleteTraceabilityBatch(TENANT_A, "BAT-TENANT-B")
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it("blocks warehouse update from setting batch status to RELEASED (403)", async () => {
      vi.spyOn(pool, "query").mockResolvedValue({
        rows: [{ id: "00000000-0000-4000-8000-00000000b001", batch_number: "BAT-A-1", tenant_id: TENANT_A, status: "HOLD" }],
        rowCount: 1,
      } as any);

      await expect(
        warehouseService.updateTraceabilityBatch(TENANT_A, "BAT-A-1", { status: "RELEASED" })
      ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("blocks deleting a batch that has CCP/QA/Hold records (422)", async () => {
      const querySpy = vi.spyOn(pool, "query");
      querySpy
        .mockResolvedValueOnce({
          rows: [{ id: "00000000-0000-4000-8000-00000000b002", batch_number: "BAT-A-2", tenant_id: TENANT_A }],
          rowCount: 1,
        } as any)
        .mockResolvedValueOnce({
          rows: [{ n: "2" }],
          rowCount: 1,
        } as any);

      await expect(
        warehouseService.deleteTraceabilityBatch(TENANT_A, "BAT-A-2")
      ).rejects.toMatchObject({ statusCode: 422 });
    });

    it("returns 403 when operator calls DELETE /api/v1/warehouse/traceability/batch/:id or /api/v1/admin/users", async () => {
      const app = await buildApp();
      const opToken = app.jwt.sign({
        userId: USERS.tenantA.operator,
        tenantId: TENANT_A,
        role: "operator",
        email: "op@tenanta.com",
      });

      mockAuthDb(USERS.tenantA.operator, TENANT_A, "operator", [
        {
          tenantId: TENANT_A,
          planName: "MaintenX OS Complete",
          status: "ACTIVE",
          currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          createdAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
        },
      ]);

      const delRes = await app.inject({
        method: "DELETE",
        url: "/api/v1/warehouse/traceability/batch/BAT-A-1",
        headers: { authorization: `Bearer ${opToken}` },
      });
      expect(delRes.statusCode).toBe(403);

      const adminRes = await app.inject({
        method: "GET",
        url: "/api/v1/admin/users",
        headers: { authorization: `Bearer ${opToken}` },
      });
      expect(adminRes.statusCode).toBe(403);
    }, 15000);
  });

  describe("4.4 (P0-15): Centralized planModules, /me/entitlements & requireModule", () => {
    it("GET /api/v1/me/entitlements returns tenant module entitlements and subscription status", async () => {
      const app = await buildApp();
      const plannerToken = app.jwt.sign({
        userId: USERS.tenantA.supervisor,
        tenantId: TENANT_A,
        role: "planner",
        email: "planner@tenanta.com",
      });

      mockAuthDb(USERS.tenantA.supervisor, TENANT_A, "planner");
      vi.spyOn(requireModuleMod, "getTenantEntitlements").mockResolvedValue({
        planName: "Plant Pilot",
        subscriptionStatus: "TRIAL",
        inGracePeriod: false,
        isSubscriptionBlocked: false,
        modules: { plan: false, produce: true, verify: false, maintain: false, move: false, people: false, improve: false, intelligence: false },
      });

      const res = await app.inject({
        method: "GET",
        url: "/api/v1/me/entitlements",
        headers: { authorization: `Bearer ${plannerToken}` },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.data.planName).toBe("Plant Pilot");
      expect(body.data.modules.produce).toBe(true);
      expect(body.data.modules.plan).toBe(false);
    });

    it("requireModule respects MODULE_ENFORCEMENT (report logs & allows; enforce returns 403 for missing module and 402 for expired subscription)", async () => {
      const app = await buildApp();
      const plannerToken = app.jwt.sign({
        userId: USERS.tenantA.supervisor,
        tenantId: TENANT_A,
        role: "planner",
        email: "planner@tenanta.com",
      });

      mockAuthDb(USERS.tenantA.supervisor, TENANT_A, "planner");

      // 1. Report mode allows unentitled module and logs warning
      process.env.MODULE_ENFORCEMENT = "report";
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(requireModuleMod, "getTenantEntitlements").mockResolvedValue({
        planName: "Plant Pilot",
        subscriptionStatus: "TRIAL",
        inGracePeriod: false,
        isSubscriptionBlocked: false,
        modules: { plan: false, produce: true, verify: false, maintain: false, move: false, people: false, improve: false, intelligence: false },
      });

      const reportHook = requireModuleMod.requireModule("plan");
      const mockReply = { code: vi.fn().mockReturnThis(), send: vi.fn() } as any;
      const mockReq = {
        user: { userId: USERS.tenantA.supervisor, tenantId: TENANT_A, role: "planner" },
        method: "GET",
        url: "/api/v1/planning/dashboard",
        log: { warn: warnSpy },
      } as any;

      await expect(reportHook(mockReq, mockReply)).resolves.toBeUndefined();
      expect(warnSpy).toHaveBeenCalled();

      // 2. Enforce mode returns 403 for unentitled module
      process.env.MODULE_ENFORCEMENT = "enforce";
      const enforceRes = await app.inject({
        method: "GET",
        url: "/api/v1/planning/dashboard",
        headers: { authorization: `Bearer ${plannerToken}` },
      });
      expect(enforceRes.statusCode).toBe(403);

      // 3. Enforce mode returns 402 for expired subscription past grace period
      mockAuthDb(USERS.tenantA.supervisor, TENANT_A, "planner", [
        {
          tenantId: TENANT_A,
          planName: "MaintenX OS Complete",
          status: "EXPIRED",
          currentPeriodEnd: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
          createdAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
        },
      ]);

      const expiredRes = await app.inject({
        method: "GET",
        url: "/api/v1/planning/dashboard",
        headers: { authorization: `Bearer ${plannerToken}` },
      });
      expect(expiredRes.statusCode).toBe(402);

      delete process.env.MODULE_ENFORCEMENT;
    });
  });
});
