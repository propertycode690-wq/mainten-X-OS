"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const production_service_js_1 = require("../modules/production/production.service.js");
async function runTask2SeparationTests() {
    console.log("=== STARTING TASK 2: PROCESSING VS PACKAGING SEPARATION VERIFICATION ===");
    const tenantRes = await database_js_1.pool.query(`SELECT id FROM public.tenants LIMIT 1;`);
    const tenantId = tenantRes.rows[0]?.id || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const plantRes = await database_js_1.pool.query(`SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 1;`, [tenantId]);
    const plantId = plantRes.rows[0]?.id;
    const skuRes = await database_js_1.pool.query(`SELECT id FROM public.skus LIMIT 1;`);
    const skuId = skuRes.rows[0]?.id;
    console.log(`Using Tenant: ${tenantId}, Plant: ${plantId}, SKU: ${skuId}`);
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
    // 1. Validation Test: Missing order_type
    console.log("\n--- TEST 1: Missing order_type rejection ---");
    try {
        await production_service_js_1.productionService.createOrder(tenantId, plantId, {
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
    // 2. Validation Test: Invalid order_type
    console.log("\n--- TEST 2: Invalid order_type rejection ---");
    try {
        await production_service_js_1.productionService.createOrder(tenantId, plantId, {
            skuId,
            orderType: "ASSEMBLY",
            quantity: 500,
            uom: "kg",
        });
        assert(false, "Should have rejected invalid order_type 'ASSEMBLY'");
    }
    catch (err) {
        assert(err.message.includes("Invalid order_type") || err.message.includes("either 'PROCESSING' or 'PACKAGING'"), `Rejected invalid order_type: "${err.message}"`);
    }
    // 3. Separation Test: Create PROCESSING order
    console.log("\n--- TEST 3: Create PROCESSING Order & Verify Workflow ---");
    const procOrderNumber = `PO-PROC-TEST-${Date.now()}`;
    const procOrder = await production_service_js_1.productionService.createOrder(tenantId, plantId, {
        orderNumber: procOrderNumber,
        orderType: "PROCESSING",
        skuId,
        quantity: 1250,
        uom: "Liters",
        status: "PLANNED",
    });
    assert(procOrder.orderType === "PROCESSING", "Order type is PROCESSING");
    assert(procOrder.workflow.workflowType === "PROCESSING", "Workflow identified as PROCESSING");
    assert(procOrder.materialFlow === "Raw Material → Processing → WIP", "Material flow is Raw Material → Processing → WIP");
    assert(procOrder.workflow.executionScope === "DEVELOPER_1_PROCESSING", "Execution scope is DEVELOPER_1_PROCESSING");
    assert(procOrder.workflow.stage === "BULK_PROCESSING", "Stage is BULK_PROCESSING");
    // 4. Separation Test: Create PACKAGING order
    console.log("\n--- TEST 4: Create PACKAGING Order & Verify Workflow ---");
    const packOrderNumber = `PO-PACK-TEST-${Date.now()}`;
    const packOrder = await production_service_js_1.productionService.createOrder(tenantId, plantId, {
        orderNumber: packOrderNumber,
        orderType: "PACKAGING",
        skuId,
        quantity: 5000,
        uom: "Bottles",
        status: "PLANNED",
    });
    assert(packOrder.orderType === "PACKAGING", "Order type is PACKAGING");
    assert(packOrder.workflow.workflowType === "PACKAGING", "Workflow identified as PACKAGING");
    assert(packOrder.materialFlow === "WIP → Packaging → Finished Goods", "Material flow is WIP → Packaging → Finished Goods");
    assert(packOrder.workflow.executionScope === "DEVELOPER_2_PACKAGING", "Execution scope is DEVELOPER_2_PACKAGING");
    assert(packOrder.workflow.stage === "FINAL_PACKAGING", "Stage is FINAL_PACKAGING");
    // 5. Cross-Workflow Boundary Enforcement
    console.log("\n--- TEST 5: Cross-Workflow Boundary Enforcement ---");
    // A. Processing order executed in Processing workflow -> OK
    const procExec = await production_service_js_1.productionService.executeProcessingWorkflow(tenantId, procOrder.id);
    assert(procExec.success === true, "Processing order allowed in Processing workflow");
    assert(procExec.workflow.workflowType === "PROCESSING", "Processing workflow confirmed");
    // B. Processing order attempted in Packaging workflow -> REJECT
    try {
        await production_service_js_1.productionService.executePackagingWorkflow(tenantId, procOrder.id);
        assert(false, "Should have rejected Processing order in Packaging workflow");
    }
    catch (err) {
        assert(err.message.includes("Cross-workflow boundary violation"), `Blocked Processing order in Packaging workflow: "${err.message}"`);
    }
    // C. Packaging order attempted in Processing workflow -> REJECT
    try {
        await production_service_js_1.productionService.executeProcessingWorkflow(tenantId, packOrder.id);
        assert(false, "Should have rejected Packaging order in Processing workflow");
    }
    catch (err) {
        assert(err.message.includes("Cross-workflow boundary violation"), `Blocked Packaging order in Processing workflow: "${err.message}"`);
    }
    // D. Packaging order executed in Packaging workflow -> Boundary OK without batch execution
    const packExec = await production_service_js_1.productionService.executePackagingWorkflow(tenantId, packOrder.id);
    assert(packExec.success === true, "Packaging order recognized in Packaging workflow");
    assert(packExec.developerScope === "DEVELOPER_2_PACKAGING", "Developer 2 scope recognized");
    assert(packExec.executionImplemented === false, "Packaging execution NOT executed (Developer 2 scope preserved)");
    // 6. Test getOrderWorkflow query
    console.log("\n--- TEST 6: Test getOrderWorkflow helper ---");
    const procWf = await production_service_js_1.productionService.getOrderWorkflow(tenantId, procOrder.id);
    assert(procWf.orderType === "PROCESSING", "getOrderWorkflow returns PROCESSING orderType");
    assert(procWf.materialFlow.source === "RAW_MATERIAL", "Source is RAW_MATERIAL");
    assert(procWf.materialFlow.target === "WIP", "Target is WIP");
    const packWf = await production_service_js_1.productionService.getOrderWorkflow(tenantId, packOrder.id);
    assert(packWf.orderType === "PACKAGING", "getOrderWorkflow returns PACKAGING orderType");
    assert(packWf.materialFlow.source === "WIP", "Source is WIP");
    assert(packWf.materialFlow.target === "FINISHED_GOODS", "Target is FINISHED_GOODS");
    // 7. Cleanup test records
    console.log("\n--- CLEANUP: Removing test orders ---");
    await database_js_1.pool.query(`DELETE FROM public.production_orders WHERE id IN ($1, $2);`, [procOrder.id, packOrder.id]);
    console.log("Cleaned up test orders successfully.");
    console.log(`\n========================================`);
    console.log(`ALL TESTS PASSED: ${passedTests}/${totalTests} assertions succeeded.`);
    console.log(`========================================\n`);
    process.exit(0);
}
runTask2SeparationTests().catch((err) => {
    console.error("Test execution failed:", err);
    process.exit(1);
});
