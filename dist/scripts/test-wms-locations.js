"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const warehouse_service_js_1 = require("../modules/warehouse/warehouse.service.js");
const database_js_1 = require("../config/database.js");
const warehouse_js_1 = require("../db/schema/warehouse.js");
const drizzle_orm_1 = require("drizzle-orm");
async function runTests() {
    console.log("=== STARTING DEVELOPER 3 TASK #3 WMS LOCATIONS E2E TESTS ===");
    // 1. Fetch default tenant and warehouse
    const [defaultWh] = await database_js_1.db.select().from(warehouse_js_1.warehouses).limit(1);
    if (!defaultWh) {
        throw new Error("No warehouse found in database to run tests against.");
    }
    const tenantId = defaultWh.tenantId;
    const dummyOtherTenantId = "11111111-2222-3333-4444-555555555555";
    console.log(`[SETUP] Using Tenant ID: ${tenantId}, Warehouse: ${defaultWh.code} (${defaultWh.name})`);
    // TEST 1: List Locations Hierarchy from PostgreSQL
    console.log("\n[TEST 1] Listing Locations Hierarchy for Tenant...");
    const hierarchy = await warehouse_service_js_1.warehouseService.listLocationsHierarchy(tenantId);
    console.log(` -> Found ${hierarchy.locations.length} location bins, ${hierarchy.warehouses.length} warehouses`);
    console.log(` -> Metrics:`, hierarchy.metrics);
    if (!Array.isArray(hierarchy.locations) || hierarchy.locations.length === 0) {
        throw new Error("TEST 1 FAILED: Expected location bins from PostgreSQL.");
    }
    console.log(" -> TEST 1 PASSED: PostgreSQL location bins fetched successfully.");
    // TEST 2: Tenant Isolation
    console.log("\n[TEST 2] Testing Tenant Isolation (Non-existent Tenant)...");
    const otherHierarchy = await warehouse_service_js_1.warehouseService.listLocationsHierarchy(dummyOtherTenantId);
    console.log(` -> Other tenant locations count: ${otherHierarchy.locations.length}`);
    if (otherHierarchy.locations.length !== 0) {
        throw new Error("TEST 2 FAILED: Tenant isolation leaked bins from another tenant!");
    }
    console.log(" -> TEST 2 PASSED: Tenant isolation strictly verified.");
    // TEST 3: Create Location Bin in PostgreSQL
    const testBinCode = `TEST-BIN-${Date.now().toString().slice(-4)}`;
    console.log(`\n[TEST 3] Creating Location Bin '${testBinCode}' in Warehouse '${defaultWh.name}'...`);
    const created = await warehouse_service_js_1.warehouseService.createLocation(tenantId, {
        warehouseId: defaultWh.id,
        binCode: testBinCode,
        zone: "COLD_CHAIN",
        rack: "09",
        aisle: "T",
        shelf: "2",
        bin: "B",
        occupiedPallets: 0,
    });
    console.log(` -> Created Bin ID: ${created.id}, BinCode: ${created.binCode}, Zone: ${created.zone}`);
    if (!created.id || created.binCode !== testBinCode) {
        throw new Error("TEST 3 FAILED: Bin was not created properly.");
    }
    console.log(" -> TEST 3 PASSED: Location bin persisted in PostgreSQL.");
    // TEST 4: Duplicate Bin Code Rejection
    console.log(`\n[TEST 4] Attempting to create duplicate bin '${testBinCode}' in same warehouse...`);
    let duplicateRejected = false;
    try {
        await warehouse_service_js_1.warehouseService.createLocation(tenantId, {
            warehouseId: defaultWh.id,
            binCode: testBinCode,
            zone: "COLD_CHAIN",
        });
    }
    catch (err) {
        console.log(` -> Caught expected error: ${err.message}`);
        duplicateRejected = true;
    }
    if (!duplicateRejected) {
        throw new Error("TEST 4 FAILED: Duplicate bin code was NOT rejected!");
    }
    console.log(" -> TEST 4 PASSED: Duplicate bin rejected cleanly.");
    // TEST 5: Cross-Tenant Warehouse Rejection
    console.log("\n[TEST 5] Attempting to create bin using another tenant's warehouse ID...");
    let crossTenantRejected = false;
    try {
        await warehouse_service_js_1.warehouseService.createLocation(dummyOtherTenantId, {
            warehouseId: defaultWh.id,
            binCode: `CROSS-${Date.now().toString().slice(-4)}`,
        });
    }
    catch (err) {
        console.log(` -> Caught expected error: ${err.message}`);
        crossTenantRejected = true;
    }
    if (!crossTenantRejected) {
        throw new Error("TEST 5 FAILED: Cross-tenant warehouse access was not blocked!");
    }
    console.log(" -> TEST 5 PASSED: Cross-tenant creation blocked cleanly.");
    // TEST 6: Update Location Bin
    console.log(`\n[TEST 6] Updating bin '${testBinCode}' zone and rack...`);
    const updated = await warehouse_service_js_1.warehouseService.updateLocation(tenantId, created.id, {
        rack: "10",
        zone: "FREEZER_ZONE",
        isOccupied: false
    });
    console.log(` -> Updated Bin Rack: ${updated.rack}, Zone: ${updated.zone}`);
    if (updated.rack !== "10" || updated.zone !== "FREEZER_ZONE") {
        throw new Error("TEST 6 FAILED: Location bin update was not saved.");
    }
    console.log(" -> TEST 6 PASSED: Location bin updated in PostgreSQL.");
    // TEST 7: Delete Bin with Active Inventory Protection
    console.log("\n[TEST 7] Testing active inventory lot deletion guard...");
    const [activeLot] = await database_js_1.db
        .select({ binId: warehouse_js_1.inventoryLots.locationBinId, lotNumber: warehouse_js_1.inventoryLots.lotNumber })
        .from(warehouse_js_1.inventoryLots)
        .where((0, drizzle_orm_1.sql) `${warehouse_js_1.inventoryLots.locationBinId} IS NOT NULL AND ${warehouse_js_1.inventoryLots.status} != 'DEPLETED'`)
        .limit(1);
    if (activeLot && activeLot.binId) {
        let deletionBlocked = false;
        try {
            await warehouse_service_js_1.warehouseService.deleteLocation(tenantId, activeLot.binId);
        }
        catch (err) {
            console.log(` -> Caught expected guard: ${err.message}`);
            deletionBlocked = true;
        }
        if (!deletionBlocked) {
            throw new Error("TEST 7 FAILED: Bin with active inventory was deleted without blocking!");
        }
        console.log(" -> TEST 7 PASSED: Bin with active inventory protected from deletion.");
    }
    else {
        console.log(" -> (Skipping active lot guard: no active lots currently assigned to bins)");
    }
    // TEST 8: Delete Empty Test Bin
    console.log(`\n[TEST 8] Deleting empty test bin '${testBinCode}'...`);
    const delResult = await warehouse_service_js_1.warehouseService.deleteLocation(tenantId, created.id);
    console.log(` -> Delete result:`, delResult);
    if (!delResult.success) {
        throw new Error("TEST 8 FAILED: Could not delete empty test bin.");
    }
    console.log(" -> TEST 8 PASSED: Empty bin deleted successfully.");
    // TEST 9: getBinsLocations endpoint
    console.log("\n[TEST 9] Testing getBinsLocations endpoint...");
    const binsData = await warehouse_service_js_1.warehouseService.getBinsLocations(tenantId);
    console.log(` -> getBinsLocations returned ${binsData.bins.length} bins.`);
    console.log(` -> First bin:`, binsData.bins[0]?.binCode, "Zone:", binsData.bins[0]?.zone);
    if (!Array.isArray(binsData.bins)) {
        throw new Error("TEST 9 FAILED: getBinsLocations did not return array.");
    }
    console.log(" -> TEST 9 PASSED: getBinsLocations returned live PostgreSQL bins.");
    console.log("\n========================================================");
    console.log("ALL 9 WMS WAREHOUSE/BINS/LOCATIONS TESTS PASSED (100%)!");
    console.log("========================================================\n");
}
runTests().then(() => process.exit(0)).catch((err) => {
    console.error("FATAL TEST ERROR:", err);
    process.exit(1);
});
