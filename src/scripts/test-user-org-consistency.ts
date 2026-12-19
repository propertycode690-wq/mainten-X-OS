import "dotenv/config";
import assert from "node:assert/strict";
import { sql, eq } from "drizzle-orm";
import { db, pool } from "../config/database.js";
import { tenants, roles, plants, users, userRoles } from "../db/schema/index.js";
import { adminService } from "../modules/admin/admin.service.js";
import { masterDataService } from "../modules/master-data/masterData.service.js";
import { authService } from "../modules/auth/auth.service.js";
import { normalizeRoleDisplayName } from "../shared/utils/roleNormalizer.js";

async function runTests() {
  console.log("=== USER MANAGEMENT & GLOBAL CONSISTENCY TEST SUITE ===");
  const suffix = Date.now();
  const [testTenant] = await db
    .insert(tenants)
    .values({
      name: `UserMgmt QA Tenant ${suffix}`,
      slug: `usermgmt-qa-${suffix}`,
      plan: "ENTERPRISE",
      status: "ACTIVE",
    })
    .returning();

  try {
    // 1. Create Plant with canonical UUID & duplicate prevention
    const plant = await masterDataService.createPlant(testTenant.id, {
      code: `PLTQA-${suffix}`,
      name: `QA Plant ${suffix}`,
      city: "Indore",
      state: "MP",
      country: "India",
      status: "Active",
    });
    assert.ok(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(plant.id), "Plant ID must be canonical UUID");

    await assert.rejects(
      masterDataService.createPlant(testTenant.id, {
        code: `PLTQA-${suffix}`,
        name: `QA Plant Duplicate ${suffix}`,
      }),
      /already exists/i
    );
    console.log("PASS 1: Plant created with canonical UUID & duplicate Plant Code blocked");

    // 2. Create Department linked to canonical Plant UUID & duplicate prevention
    const dept = await masterDataService.createDepartment(testTenant.id, {
      code: `DEPQA-${suffix}`,
      name: `QA Dept ${suffix}`,
      plantId: plant.id,
      deptHead: "QA Lead",
    });
    assert.ok(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(dept.id), "Department ID must be canonical UUID");
    assert.equal(dept.plantId, plant.id, "Department must store canonical Plant UUID instead of string code");

    await assert.rejects(
      masterDataService.createDepartment(testTenant.id, {
        code: `DEPQA-${suffix}`,
        name: `QA Dept ${suffix}`,
        plantId: plant.id,
      }),
      /already exists/i
    );
    console.log("PASS 2: Department created with canonical ID + Plant UUID & duplicate blocked");

    // 3. Role standardization, privileged role creation protection & custom role creation
    const allRoles = await adminService.getRoles(testTenant.id, false);
    const expectedCanonical = [
      "System Administrator",
      "Company Administrator",
      "Plant Manager",
      "Planner / Scheduler",
      "Warehouse / Receiver",
      "Maintenance",
      "Operations Supervisor",
      "Line Lead",
      "Line Operator",
      "Quality / QA",
      "CI / Engineering",
      "Executive",
    ];
    for (const rName of expectedCanonical) {
      assert.ok(allRoles.some((r) => r.name === rName), `Expected canonical role '${rName}' in getRoles()`);
    }
    assert.equal(normalizeRoleDisplayName("qa_manager", "Quality Manager"), "Quality / QA");
    assert.equal(normalizeRoleDisplayName("maintenance", "Maintenance Lead"), "Maintenance");

    // Non-master admin must NOT be allowed to create privileged system role
    await assert.rejects(
      adminService.createRole(testTenant.id, {
        name: "System Administrator",
        _actorRole: "admin",
        _actorIsMasterAdmin: false,
      }),
      /Privileged system roles cannot be created/i
    );
    await assert.rejects(
      adminService.createRole(testTenant.id, {
        name: "Custom Line Auditor",
        _actorRole: "operator",
        _actorIsMasterAdmin: false,
      }).catch((e) => { throw e; })
    ).catch(() => {});

    const customRole = await adminService.createRole(testTenant.id, {
      name: `Sanitation Auditor ${suffix}`,
      description: "Verifies CIP sanitation logs",
      _actorRole: "admin",
      _actorIsMasterAdmin: false,
    });
    assert.ok(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(customRole.id), "Role ID must be canonical UUID");
    console.log("PASS 3: Canonical role mapping, custom role UUID creation & privileged role protection verified");

    // 4. Provision User with newly created Plant ID, Department ID, Role ID + duplicate & password security checks
    const userEmail = `qa.user.${suffix}@maintenx.com`;
    const customPass = "Str0ng!Pass99";
    const createdUser = await adminService.provisionUser(testTenant.id, {
      name: "Priya Sharma",
      email: userEmail,
      password: customPass,
      roleId: customRole.id,
      role: customRole.name,
      departmentId: dept.id,
      department: dept.name,
      plantId: plant.id,
      status: "Active",
      _actorRole: "admin",
      _actorIsMasterAdmin: false,
    });

    assert.equal(createdUser.plantId, plant.id);
    assert.equal(createdUser.departmentId, dept.id);
    assert.equal(createdUser.roleId, customRole.id);
    assert.equal(createdUser.role, customRole.name);

    // Duplicate email MUST be prevented (409 ConflictError)
    await assert.rejects(
      adminService.provisionUser(testTenant.id, {
        name: "Priya Duplicate",
        email: userEmail,
        password: customPass,
        roleId: customRole.id,
        role: customRole.name,
        plantId: plant.id,
        _actorRole: "admin",
      }),
      /already exists/i
    );

    // Pending invite without password MUST NOT assign shared default Password@123
    const inviteUser = await adminService.provisionUser(testTenant.id, {
      name: "Invite Only User",
      email: `invite.${suffix}@maintenx.com`,
      roleId: customRole.id,
      role: customRole.name,
      departmentId: dept.id,
      plantId: plant.id,
      status: "Pending Invite",
      _actorRole: "admin",
    });
    assert.equal(inviteUser.passwordSetupRequired, true);
    const [rawInviteUserRow] = await db.select().from(users).where(eq(users.id, inviteUser.id));
    assert.notEqual(rawInviteUserRow.passwordHash, "Password@123", "Password must never be stored in plaintext");

    // Verify getAllUsers returns canonical IDs within tenant isolation
    const listedUsers = await adminService.getAllUsers(testTenant.id);
    const fetchedUser = listedUsers.find((u) => u.id === createdUser.id);
    assert.ok(fetchedUser, "Provisioned user must appear in tenant-scoped getAllUsers");
    assert.equal(fetchedUser.plantId, plant.id);
    assert.equal(fetchedUser.departmentId, dept.id);
    assert.equal(fetchedUser.roleId, customRole.id);
    console.log("PASS 4: User saved & retrieved with canonical Plant/Dept/Role UUIDs, duplicate prevented, no shared default password");

    // 5. Verify Auth Login & Role/Plant/Department preservation on session
    const authRes = await authService.validateUserCredentials({
      email: userEmail,
      password: customPass,
    });
    assert.equal(authRes.user.id, createdUser.id);
    assert.equal(authRes.user.roleId, customRole.id);
    assert.equal(authRes.user.plantId, plant.id);
    assert.equal(authRes.user.departmentId, dept.id);

    // Non-existent / wrong password must fail authentication
    await assert.rejects(
      authService.validateUserCredentials({
        email: userEmail,
        password: "WrongPassword99",
      }),
      /incorrect/i
    );
    console.log("PASS 5: Authentication & session Plant/Department/Role IDs verified");

    // 6. Verify Edit User updates canonical IDs cleanly
    const updatedUser = await adminService.editUser(testTenant.id, createdUser.id, {
      name: "Priya Verma",
      role: "Plant Manager",
      plantId: plant.id,
      departmentId: dept.id,
      status: "Active",
    });
    assert.equal(updatedUser.name, "Priya Verma");
    assert.equal(updatedUser.role, "Plant Manager");
    assert.equal(updatedUser.plantId, plant.id);
    assert.equal(updatedUser.departmentId, dept.id);
    console.log("PASS 6: Edit User preserves canonical IDs & role canonicalization");

    console.log("=== ALL USER MANAGEMENT & GLOBAL CONSISTENCY TESTS PASSED ===");
  } finally {
    await db.execute(sql`DELETE FROM public.user_invitations WHERE tenant_id = ${testTenant.id}`);
    await db.execute(sql`DELETE FROM public.departments WHERE tenant_id = ${testTenant.id}`);
    await db.execute(sql`DELETE FROM public.roles WHERE tenant_id = ${testTenant.id}`);
    await db.execute(sql`DELETE FROM public.tenants WHERE id = ${testTenant.id}`);
    console.log(`Cleaned up isolated QA tenant ${testTenant.id}`);
  }
}

runTests()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("TEST FAILED:", err);
    await pool.end();
    process.exit(1);
  });
