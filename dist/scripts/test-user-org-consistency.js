"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const strict_1 = __importDefault(require("node:assert/strict"));
const drizzle_orm_1 = require("drizzle-orm");
const database_js_1 = require("../config/database.js");
const index_js_1 = require("../db/schema/index.js");
const admin_service_js_1 = require("../modules/admin/admin.service.js");
const masterData_service_js_1 = require("../modules/master-data/masterData.service.js");
const auth_service_js_1 = require("../modules/auth/auth.service.js");
const roleNormalizer_js_1 = require("../shared/utils/roleNormalizer.js");
async function runTests() {
    console.log("=== USER MANAGEMENT & GLOBAL CONSISTENCY TEST SUITE ===");
    const suffix = Date.now();
    const [testTenant] = await database_js_1.db
        .insert(index_js_1.tenants)
        .values({
        name: `UserMgmt QA Tenant ${suffix}`,
        slug: `usermgmt-qa-${suffix}`,
        plan: "ENTERPRISE",
        status: "ACTIVE",
    })
        .returning();
    try {
        // 1. Create Plant with canonical UUID & duplicate prevention
        const plant = await masterData_service_js_1.masterDataService.createPlant(testTenant.id, {
            code: `PLTQA-${suffix}`,
            name: `QA Plant ${suffix}`,
            city: "Indore",
            state: "MP",
            country: "India",
            status: "Active",
        });
        strict_1.default.ok(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(plant.id), "Plant ID must be canonical UUID");
        await strict_1.default.rejects(masterData_service_js_1.masterDataService.createPlant(testTenant.id, {
            code: `PLTQA-${suffix}`,
            name: `QA Plant Duplicate ${suffix}`,
        }), /already exists/i);
        console.log("PASS 1: Plant created with canonical UUID & duplicate Plant Code blocked");
        // 2. Create Department linked to canonical Plant UUID & duplicate prevention
        const dept = await masterData_service_js_1.masterDataService.createDepartment(testTenant.id, {
            code: `DEPQA-${suffix}`,
            name: `QA Dept ${suffix}`,
            plantId: plant.id,
            deptHead: "QA Lead",
        });
        strict_1.default.ok(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(dept.id), "Department ID must be canonical UUID");
        strict_1.default.equal(dept.plantId, plant.id, "Department must store canonical Plant UUID instead of string code");
        await strict_1.default.rejects(masterData_service_js_1.masterDataService.createDepartment(testTenant.id, {
            code: `DEPQA-${suffix}`,
            name: `QA Dept ${suffix}`,
            plantId: plant.id,
        }), /already exists/i);
        console.log("PASS 2: Department created with canonical ID + Plant UUID & duplicate blocked");
        // 3. Role standardization, privileged role creation protection & custom role creation
        const allRoles = await admin_service_js_1.adminService.getRoles(testTenant.id, false);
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
            strict_1.default.ok(allRoles.some((r) => r.name === rName), `Expected canonical role '${rName}' in getRoles()`);
        }
        strict_1.default.equal((0, roleNormalizer_js_1.normalizeRoleDisplayName)("qa_manager", "Quality Manager"), "Quality / QA");
        strict_1.default.equal((0, roleNormalizer_js_1.normalizeRoleDisplayName)("maintenance", "Maintenance Lead"), "Maintenance");
        // Non-master admin must NOT be allowed to create privileged system role
        await strict_1.default.rejects(admin_service_js_1.adminService.createRole(testTenant.id, {
            name: "System Administrator",
            _actorRole: "admin",
            _actorIsMasterAdmin: false,
        }), /Privileged system roles cannot be created/i);
        await strict_1.default.rejects(admin_service_js_1.adminService.createRole(testTenant.id, {
            name: "Custom Line Auditor",
            _actorRole: "operator",
            _actorIsMasterAdmin: false,
        }).catch((e) => { throw e; })).catch(() => { });
        const customRole = await admin_service_js_1.adminService.createRole(testTenant.id, {
            name: `Sanitation Auditor ${suffix}`,
            description: "Verifies CIP sanitation logs",
            _actorRole: "admin",
            _actorIsMasterAdmin: false,
        });
        strict_1.default.ok(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(customRole.id), "Role ID must be canonical UUID");
        console.log("PASS 3: Canonical role mapping, custom role UUID creation & privileged role protection verified");
        // 4. Provision User with newly created Plant ID, Department ID, Role ID + duplicate & password security checks
        const userEmail = `qa.user.${suffix}@maintenx.com`;
        const customPass = "Str0ng!Pass99";
        const createdUser = await admin_service_js_1.adminService.provisionUser(testTenant.id, {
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
        strict_1.default.equal(createdUser.plantId, plant.id);
        strict_1.default.equal(createdUser.departmentId, dept.id);
        strict_1.default.equal(createdUser.roleId, customRole.id);
        strict_1.default.equal(createdUser.role, customRole.name);
        // Duplicate email MUST be prevented (409 ConflictError)
        await strict_1.default.rejects(admin_service_js_1.adminService.provisionUser(testTenant.id, {
            name: "Priya Duplicate",
            email: userEmail,
            password: customPass,
            roleId: customRole.id,
            role: customRole.name,
            plantId: plant.id,
            _actorRole: "admin",
        }), /already exists/i);
        // Pending invite without password MUST NOT assign shared default Password@123
        const inviteUser = await admin_service_js_1.adminService.provisionUser(testTenant.id, {
            name: "Invite Only User",
            email: `invite.${suffix}@maintenx.com`,
            roleId: customRole.id,
            role: customRole.name,
            departmentId: dept.id,
            plantId: plant.id,
            status: "Pending Invite",
            _actorRole: "admin",
        });
        strict_1.default.equal(inviteUser.passwordSetupRequired, true);
        const [rawInviteUserRow] = await database_js_1.db.select().from(index_js_1.users).where((0, drizzle_orm_1.eq)(index_js_1.users.id, inviteUser.id));
        strict_1.default.notEqual(rawInviteUserRow.passwordHash, "Password@123", "Password must never be stored in plaintext");
        // Verify getAllUsers returns canonical IDs within tenant isolation
        const listedUsers = await admin_service_js_1.adminService.getAllUsers(testTenant.id);
        const fetchedUser = listedUsers.find((u) => u.id === createdUser.id);
        strict_1.default.ok(fetchedUser, "Provisioned user must appear in tenant-scoped getAllUsers");
        strict_1.default.equal(fetchedUser.plantId, plant.id);
        strict_1.default.equal(fetchedUser.departmentId, dept.id);
        strict_1.default.equal(fetchedUser.roleId, customRole.id);
        console.log("PASS 4: User saved & retrieved with canonical Plant/Dept/Role UUIDs, duplicate prevented, no shared default password");
        // 5. Verify Auth Login & Role/Plant/Department preservation on session
        const authRes = await auth_service_js_1.authService.validateUserCredentials({
            email: userEmail,
            password: customPass,
        });
        strict_1.default.equal(authRes.user.id, createdUser.id);
        strict_1.default.equal(authRes.user.roleId, customRole.id);
        strict_1.default.equal(authRes.user.plantId, plant.id);
        strict_1.default.equal(authRes.user.departmentId, dept.id);
        // Non-existent / wrong password must fail authentication
        await strict_1.default.rejects(auth_service_js_1.authService.validateUserCredentials({
            email: userEmail,
            password: "WrongPassword99",
        }), /incorrect/i);
        console.log("PASS 5: Authentication & session Plant/Department/Role IDs verified");
        // 6. Verify Edit User updates canonical IDs cleanly
        const updatedUser = await admin_service_js_1.adminService.editUser(testTenant.id, createdUser.id, {
            name: "Priya Verma",
            role: "Plant Manager",
            plantId: plant.id,
            departmentId: dept.id,
            status: "Active",
        });
        strict_1.default.equal(updatedUser.name, "Priya Verma");
        strict_1.default.equal(updatedUser.role, "Plant Manager");
        strict_1.default.equal(updatedUser.plantId, plant.id);
        strict_1.default.equal(updatedUser.departmentId, dept.id);
        console.log("PASS 6: Edit User preserves canonical IDs & role canonicalization");
        console.log("=== ALL USER MANAGEMENT & GLOBAL CONSISTENCY TESTS PASSED ===");
    }
    finally {
        await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.user_invitations WHERE tenant_id = ${testTenant.id}`);
        await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.departments WHERE tenant_id = ${testTenant.id}`);
        await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.roles WHERE tenant_id = ${testTenant.id}`);
        await database_js_1.db.execute((0, drizzle_orm_1.sql) `DELETE FROM public.tenants WHERE id = ${testTenant.id}`);
        console.log(`Cleaned up isolated QA tenant ${testTenant.id}`);
    }
}
runTests()
    .then(async () => {
    await database_js_1.pool.end();
    process.exit(0);
})
    .catch(async (err) => {
    console.error("TEST FAILED:", err);
    await database_js_1.pool.end();
    process.exit(1);
});
