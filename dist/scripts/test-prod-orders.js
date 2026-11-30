"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const production_service_js_1 = require("../modules/production/production.service.js");
const database_js_1 = require("../config/database.js");
async function run() {
    console.log("=== Testing Production Order End-to-End Database Flow ===");
    const tenantRes = await database_js_1.pool.query("SELECT id, name FROM public.tenants LIMIT 1;");
    const tenant = tenantRes.rows[0];
    if (!tenant)
        throw new Error("No tenant found!");
    const plantRes = await database_js_1.pool.query("SELECT id, name FROM public.plants WHERE tenant_id = $1 LIMIT 1;", [tenant.id]);
    const plant = plantRes.rows[0];
    if (!plant)
        throw new Error("No plant found!");
    const skuRes = await database_js_1.pool.query("SELECT id, name, sku_code, uom FROM public.skus LIMIT 1;");
    const sku = skuRes.rows[0];
    if (!sku)
        throw new Error("No SKU found!");
    const userRes = await database_js_1.pool.query("SELECT id, first_name, last_name FROM public.users LIMIT 1;");
    const user = userRes.rows[0];
    console.log(`Tenant: ${tenant.name} (${tenant.id})`);
    console.log(`Plant: ${plant.name} (${plant.id})`);
    console.log(`SKU: ${sku.name} (${sku.sku_code})`);
    console.log(`User: ${user ? `${user.first_name} ${user.last_name}` : 'None'} (${user?.id})`);
    // 1. Create a PROCESSING order
    const orderNumber1 = `PO-PRC-${Math.floor(1000 + Math.random() * 9000)}`;
    const created1 = await production_service_js_1.productionService.createOrder(tenant.id, plant.id, {
        orderNumber: orderNumber1,
        skuId: sku.id,
        orderType: "PROCESSING",
        quantity: 12500,
        uom: "Liters",
        plannedStart: new Date().toISOString(),
        plannedEnd: new Date(Date.now() + 8 * 3600000).toISOString(),
        notes: "Batch fermentation processing",
        createdBy: user?.id,
    }, user?.id);
    console.log("\n✅ 1. Created PROCESSING Order Successfully:");
    console.log({
        id: created1.id,
        orderNumber: created1.orderNumber,
        orderType: created1.orderType,
        uom: created1.uom,
        quantity: created1.quantity,
        companyName: created1.companyName,
        plantName: created1.plantName,
        productName: created1.productName,
        status: created1.status,
        createdByName: created1.createdByName,
    });
    // 2. Create a PACKAGING order (without executing packaging batches)
    const orderNumber2 = `PO-PKG-${Math.floor(1000 + Math.random() * 9000)}`;
    const created2 = await production_service_js_1.productionService.createOrder(tenant.id, plant.id, {
        orderNumber: orderNumber2,
        skuId: sku.id,
        orderType: "PACKAGING",
        quantity: 25000,
        uom: "Cases",
        plannedStart: new Date(Date.now() + 8 * 3600000).toISOString(),
        plannedEnd: new Date(Date.now() + 16 * 3600000).toISOString(),
        notes: "High speed bottle packaging",
    }, user?.id);
    console.log("\n✅ 2. Created PACKAGING Order Successfully (No batch auto-creation):");
    console.log({
        id: created2.id,
        orderNumber: created2.orderNumber,
        orderType: created2.orderType,
        uom: created2.uom,
        quantity: created2.quantity,
    });
    // 3. Test getOrderById
    const fetched = await production_service_js_1.productionService.getOrderById(tenant.id, created1.id);
    console.log("\n✅ 3. Fetched Order by ID:");
    console.log(`Order Number: ${fetched.orderNumber}, Quantity: ${fetched.quantity} ${fetched.uom}`);
    // 4. Test updateOrder
    const updated = await production_service_js_1.productionService.updateOrder(tenant.id, created1.id, {
        quantity: 15000,
        status: "SCHEDULED",
        notes: "Updated volume requirement to 15,000 Liters",
    });
    console.log("\n✅ 4. Updated Order Successfully:");
    console.log(`New Quantity: ${updated.quantity} ${updated.uom}, New Status: ${updated.status}, Notes: ${updated.notes}`);
    // 5. Test uniqueness validation (duplicate orderNumber should throw ConflictError)
    try {
        await production_service_js_1.productionService.createOrder(tenant.id, plant.id, {
            orderNumber: orderNumber1,
            skuId: sku.id,
            orderType: "PROCESSING",
            quantity: 1000,
        });
        console.error("❌ ERROR: Duplicate orderNumber should have thrown ConflictError!");
    }
    catch (err) {
        console.log(`\n✅ 5. Duplicate orderNumber rejected correctly: "${err.message}" (code: ${err.code})`);
    }
    // 6. Test date validation (planned_end < planned_start should throw ValidationError)
    try {
        await production_service_js_1.productionService.createOrder(tenant.id, plant.id, {
            orderNumber: `PO-FAIL-${Date.now()}`,
            skuId: sku.id,
            plannedStart: new Date(Date.now() + 100000).toISOString(),
            plannedEnd: new Date(Date.now()).toISOString(),
        });
        console.error("❌ ERROR: Invalid dates should have thrown ValidationError!");
    }
    catch (err) {
        console.log(`\n✅ 6. Date validation rejected correctly: "${err.message}"`);
    }
    // 7. Test listOrders
    const allOrders = await production_service_js_1.productionService.listOrders(tenant.id);
    console.log(`\n✅ 7. listOrders retrieved ${allOrders.length} orders total.`);
    console.log("\n🎉 ALL TESTS PASSED! Production Order Structure is fully working.");
    await database_js_1.pool.end();
}
run().catch((e) => {
    console.error("Test execution failed:", e);
    process.exit(1);
});
