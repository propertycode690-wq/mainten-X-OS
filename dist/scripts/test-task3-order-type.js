"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const production_service_js_1 = require("../modules/production/production.service.js");
async function runTask3OrderTypeTests() {
    console.log("=== STARTING TASK 3: ORDER_TYPE VERIFICATION ===");
    const tenantRes = await database_js_1.pool.query(`SELECT id FROM public.tenants LIMIT 1;`);
    const tenantId = tenantRes.rows[0]?.id || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const plantRes = await database_js_1.pool.query(`SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 1;`, [tenantId]);
    const plantId = plantRes.rows[0]?.id;
    const skuRes = await database_js_1.pool.query(`SELECT id FROM public.skus LIMIT 1;`);
    const skuId = skuRes.rows[0]?.id;
    let passedTests = 0;
    let totalTests = 0;
    function assert(condition, msg) {
        totalTests++;
        if (!condition) {
            console.error(`❌ FAIL: ${msg}`);
            throw new Error(`Assertion failed: ${msg}`);
        }
        else {
            passedTests++;
            console.log(`✅ PASS: ${msg}`);
        }
    }
    // TEST 1: Valid PROCESSING Order (PO-1001)
    console.log("\n--- TEST 1: PO-1001 with order_type = 'PROCESSING' (ACCEPTED) ---");
    const orderNumber1 = `PO-1001-TEST-${Date.now()}`;
    const order1 = await production_service_js_1.productionService.createOrder(tenantId, plantId, {
        orderNumber: orderNumber1,
        orderType: "PROCESSING",
        skuId,
        quantity: 1000,
        uom: "kg",
        status: "PLANNED",
    });
    assert(order1.orderType === "PROCESSING", "PO-1001 has orderType = 'PROCESSING'");
    // Verify directly from PostgreSQL database table
    const dbCheck1 = await database_js_1.pool.query(`SELECT id, order_number, order_type FROM public.production_orders WHERE id = $1;`, [order1.id]);
    assert(dbCheck1.rows[0]?.order_type === "PROCESSING", "Database row has order_type = 'PROCESSING'");
    // TEST 2: Valid PACKAGING Order (PO-1002)
    console.log("\n--- TEST 2: PO-1002 with order_type = 'PACKAGING' (ACCEPTED) ---");
    const orderNumber2 = `PO-1002-TEST-${Date.now()}`;
    const order2 = await production_service_js_1.productionService.createOrder(tenantId, plantId, {
        orderNumber: orderNumber2,
        orderType: "PACKAGING",
        skuId,
        quantity: 2500,
        uom: "Units",
        status: "PLANNED",
    });
    assert(order2.orderType === "PACKAGING", "PO-1002 has orderType = 'PACKAGING'");
    // Verify directly from PostgreSQL database table
    const dbCheck2 = await database_js_1.pool.query(`SELECT id, order_number, order_type FROM public.production_orders WHERE id = $1;`, [order2.id]);
    assert(dbCheck2.rows[0]?.order_type === "PACKAGING", "Database row has order_type = 'PACKAGING'");
    // TEST 3: Invalid order_type = 'ABC' (REJECTED)
    console.log("\n--- TEST 3: order_type = 'ABC' (REJECTED) ---");
    try {
        await production_service_js_1.productionService.createOrder(tenantId, plantId, {
            orderNumber: `PO-ABC-${Date.now()}`,
            orderType: "ABC",
            skuId,
            quantity: 500,
            uom: "kg",
        });
        assert(false, "Should have rejected order_type = 'ABC'");
    }
    catch (err) {
        assert(err.message.includes("Invalid order_type") && err.message.includes("ABC"), `Rejected invalid order_type 'ABC': "${err.message}"`);
    }
    // TEST 4: Invalid order_type = 'XYZ' (REJECTED)
    console.log("\n--- TEST 4: order_type = 'XYZ' (REJECTED) ---");
    try {
        await production_service_js_1.productionService.createOrder(tenantId, plantId, {
            orderNumber: `PO-XYZ-${Date.now()}`,
            orderType: "XYZ",
            skuId,
            quantity: 500,
            uom: "kg",
        });
        assert(false, "Should have rejected order_type = 'XYZ'");
    }
    catch (err) {
        assert(err.message.includes("Invalid order_type"), `Rejected invalid order_type 'XYZ': "${err.message}"`);
    }
    // TEST 5: Missing order_type (null, undefined, empty string) (REJECTED)
    console.log("\n--- TEST 5: Missing order_type (REJECTED) ---");
    try {
        await production_service_js_1.productionService.createOrder(tenantId, plantId, {
            orderNumber: `PO-NO-TYPE-${Date.now()}`,
            skuId,
            quantity: 500,
            uom: "kg",
            // orderType omitted
        });
        assert(false, "Should have rejected missing order_type");
    }
    catch (err) {
        assert(err.message.includes("order_type is required"), `Rejected missing order_type: "${err.message}"`);
    }
    try {
        await production_service_js_1.productionService.createOrder(tenantId, plantId, {
            orderNumber: `PO-EMPTY-TYPE-${Date.now()}`,
            orderType: "",
            skuId,
            quantity: 500,
            uom: "kg",
        });
        assert(false, "Should have rejected empty order_type");
    }
    catch (err) {
        assert(err.message.includes("order_type is required"), `Rejected empty order_type "": "${err.message}"`);
    }
    // TEST 6: Direct PostgreSQL CHECK Constraint (chk_prod_orders_order_type)
    console.log("\n--- TEST 6: PostgreSQL Database CHECK Constraint enforcement ---");
    try {
        await database_js_1.pool.query(`
      INSERT INTO public.production_orders (
        tenant_id, plant_id, order_number, sku_id, order_type, uom, target_quantity,
        status, planned_start, planned_end
      ) VALUES (
        $1, $2, 'PO-RAW-FAIL', $3, 'INVALID_RAW_TYPE', 'kg', '100',
        'PLANNED', NOW(), NOW() + INTERVAL '1 hour'
      );
    `, [tenantId, plantId, skuId]);
        assert(false, "PostgreSQL should have thrown check constraint violation");
    }
    catch (dbErr) {
        assert(dbErr.message.includes("chk_prod_orders_order_type") || dbErr.message.includes("violates check constraint"), `PostgreSQL CHECK constraint prevented invalid DB insertion: "${dbErr.message}"`);
    }
    // TEST 7: Updating order with invalid order_type is rejected
    console.log("\n--- TEST 7: updateOrder with invalid order_type (REJECTED) ---");
    try {
        await production_service_js_1.productionService.updateOrder(tenantId, order1.id, {
            orderType: "ABC",
        });
        assert(false, "Should have rejected update with orderType = 'ABC'");
    }
    catch (err) {
        assert(err.message.includes("Invalid order_type") && err.message.includes("ABC"), `Rejected update with invalid order_type: "${err.message}"`);
    }
    // CLEANUP
    console.log("\n--- CLEANUP: Removing test orders ---");
    await database_js_1.pool.query(`DELETE FROM public.production_orders WHERE id IN ($1, $2);`, [order1.id, order2.id]);
    console.log("Cleaned up test orders successfully.");
    console.log(`\n========================================`);
    console.log(`ALL TASK 3 TESTS PASSED: ${passedTests}/${totalTests} assertions succeeded.`);
    console.log(`========================================\n`);
    process.exit(0);
}
runTask3OrderTypeTests().catch((err) => {
    console.error("Test execution failed:", err);
    process.exit(1);
});
