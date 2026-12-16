import { beforeEach, describe, expect, it, vi } from "vitest";

const { selectMock } = vi.hoisted(() => ({ selectMock: vi.fn() }));
vi.mock("../src/config/database.js", () => ({ db: { select: selectMock } }));

import { authenticate } from "../src/middleware/authenticate.js";
import { authorizeMasterAdmin, authorizeRoles, authorize } from "../src/middleware/authorize.js";

function query(rows: any[]) {
  const builder: any = {
    from: () => builder,
    innerJoin: () => builder,
    where: () => builder,
    limit: async () => rows,
    then: (resolve: any, reject: any) => Promise.resolve(rows).then(resolve, reject),
  };
  return builder;
}

function req(user: any = undefined, headers: Record<string, string> = {}) {
  const request: any = {
    headers,
    user,
    jwtVerify: vi.fn(async () => {
      if (!user) throw new Error("missing token");
      request.user = user;
    }),
  };
  return request;
}

describe("authentication and role authorization", () => {
  beforeEach(() => selectMock.mockReset());

  it("returns 401 when no token is present", async () => {
    await expect(authenticate(req(), {} as any)).rejects.toMatchObject({ statusCode: 401 });
    expect(selectMock).not.toHaveBeenCalled();
  });

  it("returns 401 when the token is invalid or expired", async () => {
    const request = req({ userId: "user-a", tenantId: "tenant-a" });
    request.jwtVerify.mockRejectedValueOnce(new Error("expired"));
    await expect(authenticate(request, {} as any)).rejects.toMatchObject({ statusCode: 401 });
    expect(selectMock).not.toHaveBeenCalled();
  });

  it("rejects a client tenant header that differs from the signed tenant", async () => {
    const request = req({ userId: "user-a", tenantId: "tenant-a" }, { "x-tenant-id": "tenant-b" });
    await expect(authenticate(request, {} as any)).rejects.toMatchObject({ statusCode: 401 });
    expect(selectMock).not.toHaveBeenCalled();
  });

  it("removes a stale Admin role from an unassigned user instead of trusting token claims", async () => {
    const identity = {
      id: "user-a", tenantId: "tenant-a", plantId: null, roleId: null,
      isMasterAdmin: false, status: "ACTIVE",
    };
    const request = req({
      userId: "user-a", tenantId: "tenant-a", role: "admin", roleId: "stale-role",
      permissions: ["*"], isMasterAdmin: true,
    });
    selectMock
      .mockReturnValueOnce(query([identity]))
      .mockReturnValueOnce(query([]))
      .mockReturnValueOnce(query([{ id: "tenant-a", status: "ACTIVE" }]));

    await authenticate(request, {} as any);

    expect(request.user.role).toBe("");
    expect(request.user.roleId).toBeUndefined();
    expect(request.user.isMasterAdmin).toBe(false);
    await expect(authorizeRoles(["admin"])(request, {} as any)).rejects.toMatchObject({ statusCode: 403 });
    await expect(authorize(["sku_master.create"])(request, {} as any)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("requires the explicit database-backed Master Admin flag", async () => {
    await expect(authorizeMasterAdmin()(req({ role: "master_admin", isMasterAdmin: false }), {} as any))
      .rejects.toMatchObject({ statusCode: 403 });
    await expect(authorizeMasterAdmin()(req({ role: "master_admin", isMasterAdmin: true }), {} as any))
      .resolves.toBeUndefined();
  });

  it("returns 403 when an authenticated tenant user lacks the route role", async () => {
    await expect(authorizeRoles(["planner"])(req({ role: "warehouse", isMasterAdmin: false }), {} as any))
      .rejects.toMatchObject({ statusCode: 403 });
    await expect(authorizeRoles(["planner"])(req({ role: "planner", isMasterAdmin: false }), {} as any))
      .resolves.toBeUndefined();
  });
});
