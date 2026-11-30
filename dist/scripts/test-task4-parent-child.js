"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const production_service_js_1 = require("../modules/production/production.service.js");
async function runTask4ParentChildTests() {
    console.log("=== STARTING TASK 4 & 5: PARENT / CHILD PRODUCTION ORDERS VERIFICATION ===");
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
    // TEST 1: Create Parent Order (PO-1000, 10,000 KG Chicken Sausage)
    console.log("\n--- TEST 1: Create Parent Order (PO-1000) ---");
    const parentOrderNumber = `PO-1000-TEST-${Date.now()}`;
    const parentOrder = await production_service_js_1.productionService.createOrder(tenantId, plantId, {
        orderNumber: parentOrderNumber,
        orderType: "PROCESSING",
        skuId,
        quantity: 10000,
        uom: "KG",
        status: "PLANNED",
        notes: "Master Parent Order for 10,000 KG Chicken Sausage",
    });
    assert(parentOrder.orderNumber === parentOrderNumber, "Parent order created with matching order number");
    assert(parentOrder.parent === null, "Parent order has no parent");
    assert(parentOrder.parentProductionOrderId === null, "parent_production_order_id is null in DB");
    // TEST 2: Create Processing Child Order (PO-1001, PROCESSING)
    console.log("\n--- TEST 2: Create Processing Child Order (PO-1001) linked to PO-1000 ---");
    const child1OrderNumber = `PO-1001-TEST-${Date.now()}`;
    const child1 = await production_service_js_1.productionService.createOrder(tenantId, plantId, {
        orderNumber: child1OrderNumber,
        orderType: "PROCESSING",
        parentProductionOrderId: parentOrder.id,
        skuId,
        quantity: 10000,
        uom: "KG",
        status: "PLANNED",
        notes: "Bulk Sausage Formulation & Emulsification Child Order",
    });
    assert(child1.parentProductionOrderId === parentOrder.id, "Child 1 has parent_production_order_id set");
    assert(child1.parent?.orderNumber === parentOrderNumber, "Child 1 references parent orderNumber");
    assert(child1.workflow.workflowType === "PROCESSING", "Child 1 workflow is PROCESSING");
    assert(child1.materialFlow === "Raw Material → Processing → WIP", "Child 1 material flow is Raw Material → Processing → WIP");
    // Verify Parent order now lists Child 1 in children array
    const parentRefetchedAfterChild1 = await production_service_js_1.productionService.getOrderById(tenantId, parentOrder.id);
    assert(parentRefetchedAfterChild1.children.length === 1, "Parent has exactly 1 child order");
    assert(parentRefetchedAfterChild1.children[0].orderNumber === child1OrderNumber, "Parent lists child 1 in children array");
    // TEST 3: Create Packaging Child Order (PO-1002, PACKAGING) linked to PO-1000
    console.log("\n--- TEST 3: Create Packaging Child Order (PO-1002) linked to PO-1000 (No Packaging Execution) ---");
    const child2OrderNumber = `PO-1002-TEST-${Date.now()}`;
    const child2 = await production_service_js_1.productionService.createOrder(tenantId, plantId, {
        orderNumber: child2OrderNumber,
        orderType: "PACKAGING",
        parentProductionOrderId: parentOrder.id,
        skuId,
        quantity: 20000,
        uom: "Packs",
        status: "PLANNED",
        notes: "Vacuum Packaging & Labeling Child Order",
    });
    assert(child2.parentProductionOrderId === parentOrder.id, "Child 2 has parent_production_order_id set");
    assert(child2.parent?.orderNumber === parentOrderNumber, "Child 2 references parent orderNumber");
    assert(child2.workflow.workflowType === "PACKAGING", "Child 2 workflow is PACKAGING");
    assert(child2.materialFlow === "WIP → Packaging → Finished Goods", "Child 2 material flow is WIP → Packaging → Finished Goods");
    assert(child2.workflow.executionScope === "DEVELOPER_2_PACKAGING", "Execution scope is strictly DEVELOPER_2_PACKAGING");
    // Verify Parent order now lists both Child 1 (Processing) and Child 2 (Packaging)
    const parentRefetchedAfterChild2 = await production_service_js_1.productionService.getOrderById(tenantId, parentOrder.id);
    assert(parentRefetchedAfterChild2.children.length === 2, "Parent has exactly 2 child orders");
    assert(parentRefetchedAfterChild2.childCount === 2, "parent.childCount is 2");
    // TEST 4: getChildOrders query verification
    console.log("\n--- TEST 4: Verify getChildOrders API ---");
    const childrenResult = await production_service_js_1.productionService.getChildOrders(tenantId, parentOrder.id);
    assert(childrenResult.count === 2, "getChildOrders returns count: 2");
    assert(childrenResult.children.some((c) => c.orderNumber === child1OrderNumber && c.orderType === "PROCESSING"), "Child 1 (PROCESSING) present in getChildOrders");
    assert(childrenResult.children.some((c) => c.orderNumber === child2OrderNumber && c.orderType === "PACKAGING"), "Child 2 (PACKAGING) present in getChildOrders");
    // TEST 5: Invalid Parent ID (REJECTED)
    console.log("\n--- TEST 5: Invalid Parent ID rejection ---");
    try {
        await production_service_js_1.productionService.createOrder(tenantId, plantId, {
            orderNumber: `PO-FAIL-PARENT-${Date.now()}`,
            orderType: "PROCESSING",
            parentProductionOrderId: "00000000-0000-0000-0000-000000000000",
            skuId,
            quantity: 500,
            uom: "kg",
        });
        assert(false, "Should have rejected non-existent parent ID");
    }
    catch (err) {
        assert(err.message.includes("does not exist"), `Rejected invalid parent ID: "${err.message}"`);
    }
    // TEST 6: Self-Parenting Prevention (REJECTED)
    console.log("\n--- TEST 6: Self-Parenting rejection ---");
    try {
        await production_service_js_1.productionService.updateOrder(tenantId, child1.id, {
            parentProductionOrderId: child1.id,
        });
        assert(false, "Should have rejected self-parenting");
    }
    catch (err) {
        assert(err.message.includes("own parent"), `Rejected self-parenting: "${err.message}"`);
    }
    // TEST 7: Circular Parent-Child Relationship Prevention (A -> B -> A) (REJECTED)
    console.log("\n--- TEST 7: Circular Parent-Child Relationship rejection ---");
    // Try to set Parent's parent to Child 1 (which already has Parent as its parent!)
    try {
        await production_service_js_1.productionService.updateOrder(tenantId, parentOrder.id, {
            parentProductionOrderId: child1.id,
        });
        assert(false, "Should have rejected circular parent-child assignment");
    }
    catch (err) {
        assert(err.message.includes("Circular parent-child relationship"), `Blocked circular assignment: "${err.message}"`);
    }
    // TEST 8: PostgreSQL Persistence Check across fresh pool connection
    console.log("\n--- TEST 8: Verify real PostgreSQL persistence ---");
    const rawDbCheck = await database_js_1.pool.query(`SELECT id, order_number, parent_production_order_id, order_type 
     FROM public.production_orders 
     WHERE id IN ($1, $2, $3);`, [parentOrder.id, child1.id, child2.id]);
    assert(rawDbCheck.rows.length === 3, "All 3 orders found directly in PostgreSQL table");
    const rawP = rawDbCheck.rows.find((r) => r.id === parentOrder.id);
    const rawC1 = rawDbCheck.rows.find((r) => r.id === child1.id);
    const rawC2 = rawDbCheck.rows.find((r) => r.id === child2.id);
    assert(rawP.parent_production_order_id === null, "DB: Parent parent_production_order_id is NULL");
    assert(rawC1.parent_production_order_id === parentOrder.id, "DB: Child 1 parent_production_order_id points to Parent");
    assert(rawC2.parent_production_order_id === parentOrder.id, "DB: Child 2 parent_production_order_id points to Parent");
    // CLEANUP
    console.log("\n--- CLEANUP: Removing test orders ---");
    await database_js_1.pool.query(`DELETE FROM public.production_orders WHERE id IN ($1, $2, $3);`, [child1.id, child2.id, parentOrder.id]);
    console.log("Cleaned up test parent and child orders successfully.");
    console.log(`\n========================================`);
    console.log(`ALL TASK 4 & 5 TESTS PASSED: ${passedTests}/${totalTests} assertions succeeded.`);
    console.log(`========================================\n`);
    process.exit(0);
}
runTask4ParentChildTests().catch((err) => {
    console.error("Test execution failed:", err);
    process.exit(1);
});
