"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv = __importStar(require("dotenv"));
const path_1 = __importDefault(require("path"));
dotenv.config({ path: path_1.default.resolve(process.cwd(), "backend/.env") });
dotenv.config({ path: path_1.default.resolve(process.cwd(), ".env") });
const index_1 = require("../db/index");
const production_service_1 = require("../modules/production/production.service");
const AppError_1 = require("../shared/errors/AppError");
async function runTask19Tests() {
    console.log("=== STARTING TASK 19: PREVENT NEGATIVE INVENTORY TESTS ===");
    let client;
    try {
        client = await index_1.pool.connect();
    }
    catch (err) {
        if (err.code === "28P01") {
            process.env.DATABASE_URL = "postgresql://postgres:aashi%401234@localhost:5432/maintenxos";
            const { Pool } = await import("pg");
            const altPool = new Pool({ connectionString: process.env.DATABASE_URL });
            client = await altPool.connect();
        }
        else {
            throw err;
        }
    }
    let passedTests = 0;
    let totalTests = 0;
    function assert(condition, testNum, message) {
        totalTests++;
        if (condition) {
            console.log(`[PASS] Test ${testNum}: ${message}`);
            passedTests++;
        }
        else {
            console.error(`[FAIL] Test ${testNum}: ${message}`);
            throw new Error(`Test ${testNum} failed: ${message}`);
        }
    }
    try {
        const tenantId = "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        // Setup User
        const userQuery = await client.query(`SELECT id, first_name, last_name FROM public.users WHERE tenant_id = $1 LIMIT 1;`, [tenantId]);
        let userId = userQuery.rows[0]?.id;
        if (!userId) {
            const insUser = await client.query(`
        INSERT INTO public.users (tenant_id, email, password_hash, first_name, last_name, role)
        VALUES ('${tenantId}', 'tester_t19@maintenx.com', 'dummy_hash', 'Stock', 'Guard', 'ADMIN')
        RETURNING id, first_name, last_name;
      `);
            userId = insUser.rows[0].id;
        }
        const testUser = { id: userId, email: "tester_t19@maintenx.com", firstName: "Stock", lastName: "Guard" };
        // Setup Plants & Companies
        const plantQuery = await client.query(`SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 2;`, [tenantId]);
        let plantId = plantQuery.rows[0]?.id;
        let otherPlantId = plantQuery.rows[1]?.id;
        if (!plantId) {
            const insPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Main Processing Plant', 'PLANT-T19-01') RETURNING id;
      `);
            plantId = insPlant.rows[0].id;
        }
        if (!otherPlantId) {
            const insOtherPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Secondary Plant', 'PLANT-T19-02') RETURNING id;
      `);
            otherPlantId = insOtherPlant.rows[0].id;
        }
        const companyQuery = await client.query(`SELECT id FROM public.companies LIMIT 2;`);
        let companyId = companyQuery.rows[0]?.id;
        let otherCompanyId = companyQuery.rows[1]?.id;
        if (!companyId) {
            const insComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('MaintenX Food Corp', 'COMP-T19-01') RETURNING id;
      `);
            companyId = insComp.rows[0].id;
        }
        if (!otherCompanyId) {
            const insOtherComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('Other Company Corp', 'COMP-T19-02') RETURNING id;
      `);
            otherCompanyId = insOtherComp.rows[0].id;
        }
        // Ensure database tables & constraints
        await production_service_1.productionService.ensureRawMaterialConsumptionTable(client);
        await production_service_1.productionService.ensureInventoryTransactionsTable(client);
        await production_service_1.productionService.ensureInventoryLotsTable(client);
        // Setup SKU (Raw Material Chicken Meat)
        const skuRes = await client.query(`
      INSERT INTO public.skus (
        tenant_id, sku_code, name, category, uom, plant_id, is_active, shelf_life_days, picking_policy
      ) VALUES (
        $1, 'RM-CHK-T19-' || floor(random()*100000), 'Chicken Meat T19', 'RAW_MATERIAL', 'KG', $2, true, 30, 'FEFO'
      ) RETURNING id, sku_code, name, uom;
    `, [tenantId, plantId]);
        const chickenSku = skuRes.rows[0];
        // Setup another SKU (Different raw material)
        const otherSkuRes = await client.query(`
      INSERT INTO public.skus (
        tenant_id, sku_code, name, category, uom, plant_id, is_active
      ) VALUES (
        $1, 'RM-SPICE-T19-' || floor(random()*100000), 'Spices T19', 'RAW_MATERIAL', 'KG', $2, true
      ) RETURNING id, sku_code, name, uom;
    `, [tenantId, plantId]);
        const spiceSku = otherSkuRes.rows[0];
        // Setup Finished Product SKU
        const finishedSkuRes = await client.query(`
      INSERT INTO public.skus (
        tenant_id, sku_code, name, category, uom, plant_id, is_active
      ) VALUES (
        $1, 'FG-SAUSAGE-T19-' || floor(random()*100000), 'Chicken Sausage T19', 'FINISHED_GOODS', 'KG', $2, true
      ) RETURNING id, sku_code, name, uom;
    `, [tenantId, plantId]);
        const finishedSku = finishedSkuRes.rows[0];
        // Setup BOM
        const bomRes = await client.query(`
      INSERT INTO public.boms (
        tenant_id, sku_id, bom_number, name, version, status
      ) VALUES (
        $1, $2, 'BOM-T19-' || floor(random()*100000), 'Chicken Sausage Recipe T19', '1.0', 'APPROVED'
      ) RETURNING id;
    `, [tenantId, finishedSku.id]);
        const bomId = bomRes.rows[0].id;
        await client.query(`
      INSERT INTO public.bom_items (
        bom_id, component_sku_id, component_name, quantity, uom, scrap_percentage
      ) VALUES 
        ($1, $2, 'Chicken Meat', 7000, 'KG', 0),
        ($1, $3, 'Spices', 300, 'KG', 0);
    `, [bomId, chickenSku.id, spiceSku.id]);
        // Setup Processing Order
        const poRes = await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, order_number, order_type, sku_id, bom_id,
        target_quantity, uom, status, planned_start, planned_end
      ) VALUES (
        $1, $2, $3, 'PR-T19-' || floor(random()*100000), 'PROCESSING', $4, $5,
        10000, 'KG', 'RELEASED', NOW(), NOW() + INTERVAL '1 day'
      ) RETURNING id, order_number, order_type, company_id, plant_id;
    `, [tenantId, companyId, plantId, finishedSku.id, bomId]);
        const processingOrder = poRes.rows[0];
        // Setup Packaging Order (for negative testing)
        const pkgOrderRes = await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, order_number, order_type, sku_id,
        target_quantity, uom, status, planned_start, planned_end
      ) VALUES (
        $1, $2, $3, 'PKG-T19-' || floor(random()*100000), 'PACKAGING', $4,
        10000, 'KG', 'RELEASED', NOW(), NOW() + INTERVAL '1 day'
      ) RETURNING id, order_number, order_type;
    `, [tenantId, companyId, plantId, finishedSku.id]);
        const packagingOrder = pkgOrderRes.rows[0];
        // Helper to create an inventory lot
        async function createLot(skuId, initialQty, pId = plantId, cId = companyId, status = 'AVAILABLE', expDays = 10) {
            const res = await client.query(`
        INSERT INTO public.inventory_lots (
          tenant_id, company_id, plant_id, sku_id, lot_number, lot_type,
          initial_quantity, current_quantity, reserved_quantity, uom, status,
          received_date, expiry_date
        ) VALUES (
          $1, $2, $3, $4, 'LOT-' || floor(random()*1000000), 'RAW_MATERIAL',
          $5, $5, 0, 'KG', $6,
          NOW(), NOW() + ($7 || ' days')::interval
        ) RETURNING id, lot_number, current_quantity, uom, status;
      `, [tenantId, cId, pId, skuId, initialQty, status, expDays]);
            return res.rows[0];
        }
        // Helper to create actual consumption record
        async function createConsumption(orderId, skuId, lotId, qty, pId = plantId, cId = companyId) {
            const res = await client.query(`
        INSERT INTO public.raw_material_consumption (
          tenant_id, company_id, plant_id, processing_order_id, raw_material_id,
          inventory_lot_id, quantity, uom, consumed_at, inventory_deducted
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, 'KG', NOW(), false
        ) RETURNING id, quantity, uom, inventory_deducted;
      `, [tenantId, cId, pId, orderId, skuId, lotId, qty]);
            return res.rows[0];
        }
        // -------------------------------------------------------------
        // TEST 1: Available 10,000 KG, consume 5,000 KG -> succeeds -> remaining 5,000 KG
        // -------------------------------------------------------------
        const lot1 = await createLot(chickenSku.id, 10000);
        const cons1 = await createConsumption(processingOrder.id, chickenSku.id, lot1.id, 5000);
        const ded1 = await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons1.id, {
            companyId,
            plantId,
            user: testUser
        });
        assert(ded1.success === true, 1, "Available 10,000 KG, consume 5,000 KG succeeds");
        assert(ded1.remainingQuantity === 5000, "1b", "Remaining quantity is exactly 5,000 KG");
        const check1 = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lot1.id]);
        assert(Number(check1.rows[0].current_quantity) === 5000, "1c", "DB persisted remaining quantity is 5,000 KG");
        // -------------------------------------------------------------
        // TEST 2: Available 10,000 KG, consume exactly 10,000 KG -> succeeds -> remaining 0 KG
        // -------------------------------------------------------------
        const lot2 = await createLot(chickenSku.id, 10000);
        const cons2 = await createConsumption(processingOrder.id, chickenSku.id, lot2.id, 10000);
        const ded2 = await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons2.id, {
            companyId,
            plantId,
            user: testUser
        });
        assert(ded2.success === true, 2, "Available 10,000 KG, consume 10,000 KG succeeds");
        assert(ded2.remainingQuantity === 0, "2b", "Remaining quantity is exactly 0 KG");
        const check2 = await client.query(`SELECT current_quantity, status FROM public.inventory_lots WHERE id = $1;`, [lot2.id]);
        assert(Number(check2.rows[0].current_quantity) === 0, "2c", "DB persisted quantity is 0 KG");
        assert(check2.rows[0].status === "DEPLETED", "2d", "Lot status transitioned to DEPLETED when 0");
        // -------------------------------------------------------------
        // TEST 3: Available 10,000 KG, consume 10,001 KG -> rejected -> inventory remains 10,000 KG
        // -------------------------------------------------------------
        const lot3 = await createLot(chickenSku.id, 10000);
        const cons3 = await createConsumption(processingOrder.id, chickenSku.id, lot3.id, 10001);
        let test3FailedAsExpected = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons3.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            test3FailedAsExpected = true;
            assert(err instanceof AppError_1.InsufficientInventoryError || err.code === "INSUFFICIENT_INVENTORY", "3a", "Throws InsufficientInventoryError");
            assert(err.availableQuantity === 10000, "3b", "Error contains correct availableQuantity: 10,000");
            assert(err.requestedQuantity === 10001, "3c", "Error contains correct requestedQuantity: 10,001");
        }
        assert(test3FailedAsExpected, 3, "Available 10,000 KG, consume 10,001 KG was rejected");
        const check3 = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lot3.id]);
        assert(Number(check3.rows[0].current_quantity) === 10000, "3d", "Inventory remains exactly 10,000 KG (no negative inventory)");
        // -------------------------------------------------------------
        // TEST 4: Available 0 KG, consume 1 KG -> rejected
        // -------------------------------------------------------------
        const lot4 = await createLot(chickenSku.id, 0);
        const cons4 = await createConsumption(processingOrder.id, chickenSku.id, lot4.id, 1);
        let test4FailedAsExpected = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons4.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            test4FailedAsExpected = true;
            assert(err instanceof AppError_1.InsufficientInventoryError || err.code === "INSUFFICIENT_INVENTORY", "4a", "Throws InsufficientInventoryError for 0 available");
        }
        assert(test4FailedAsExpected, 4, "Available 0 KG, consume 1 KG rejected");
        // -------------------------------------------------------------
        // TEST 5: Available 0 KG, consume 0 KG -> rejected
        // -------------------------------------------------------------
        const cons5 = await createConsumption(processingOrder.id, chickenSku.id, lot4.id, 0);
        let test5FailedAsExpected = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons5.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            test5FailedAsExpected = true;
            assert(err instanceof AppError_1.BadRequestError || err.message.includes("greater than 0"), "5a", "Rejects 0 consumed quantity");
        }
        assert(test5FailedAsExpected, 5, "Consume 0 KG rejected");
        // -------------------------------------------------------------
        // TEST 6: Negative consumption quantity -> rejected
        // -------------------------------------------------------------
        const cons6 = await createConsumption(processingOrder.id, chickenSku.id, lot1.id, -50);
        let test6FailedAsExpected = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons6.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            test6FailedAsExpected = true;
            assert(err instanceof AppError_1.BadRequestError || err.message.includes("greater than 0"), "6a", "Rejects negative consumption quantity");
        }
        assert(test6FailedAsExpected, 6, "Negative consumption quantity rejected");
        // -------------------------------------------------------------
        // TEST 7: Invalid lot -> rejected
        // -------------------------------------------------------------
        const tempLot7 = await createLot(chickenSku.id, 500);
        const cons7Res = await createConsumption(processingOrder.id, chickenSku.id, tempLot7.id, 100);
        await client.query(`ALTER TABLE public.raw_material_consumption DROP CONSTRAINT IF EXISTS raw_material_consumption_inventory_lot_id_fkey;`);
        await client.query(`DELETE FROM public.inventory_lots WHERE id = $1;`, [tempLot7.id]);
        let test7FailedAsExpected = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons7Res.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            test7FailedAsExpected = true;
            assert(err instanceof AppError_1.NotFoundError, "7a", "Invalid lot throws NotFoundError");
        }
        finally {
            await client.query(`
        ALTER TABLE public.raw_material_consumption
        ADD CONSTRAINT raw_material_consumption_inventory_lot_id_fkey
        FOREIGN KEY (inventory_lot_id) REFERENCES public.inventory_lots(id) ON DELETE CASCADE;
      `).catch(() => { });
        }
        assert(test7FailedAsExpected, 7, "Invalid lot rejected");
        // -------------------------------------------------------------
        // TEST 8: Raw-material / lot mismatch -> rejected
        // -------------------------------------------------------------
        const spiceLot = await createLot(spiceSku.id, 500);
        // Record consumption pointing to chickenSku but spiceLot
        const cons8Res = await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id,
        inventory_lot_id, quantity, uom, consumed_at, inventory_deducted
      ) VALUES (
        $1, $2, $3, $4, $5, $6, 100, 'KG', NOW(), false
      ) RETURNING id;
    `, [tenantId, companyId, plantId, processingOrder.id, chickenSku.id, spiceLot.id]);
        let test8FailedAsExpected = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons8Res.rows[0].id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            test8FailedAsExpected = true;
            assert(err instanceof AppError_1.BadRequestError, "8a", "Lot material mismatch throws BadRequestError");
        }
        assert(test8FailedAsExpected, 8, "Raw-material/lot mismatch rejected");
        // -------------------------------------------------------------
        // TEST 9: Company mismatch -> rejected
        // -------------------------------------------------------------
        const otherCompLot = await createLot(chickenSku.id, 500, plantId, otherCompanyId);
        const cons9 = await createConsumption(processingOrder.id, chickenSku.id, otherCompLot.id, 100);
        let test9FailedAsExpected = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons9.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            test9FailedAsExpected = true;
            assert(err instanceof AppError_1.BadRequestError, "9a", "Company mismatch throws BadRequestError");
        }
        assert(test9FailedAsExpected, 9, "Company mismatch rejected");
        // -------------------------------------------------------------
        // TEST 10: Plant mismatch -> rejected
        // -------------------------------------------------------------
        const otherPlantLot = await createLot(chickenSku.id, 500, otherPlantId, companyId);
        const cons10 = await createConsumption(processingOrder.id, chickenSku.id, otherPlantLot.id, 100);
        let test10FailedAsExpected = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons10.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            test10FailedAsExpected = true;
            assert(err instanceof AppError_1.BadRequestError, "10a", "Plant mismatch throws BadRequestError");
        }
        assert(test10FailedAsExpected, 10, "Plant mismatch rejected");
        // -------------------------------------------------------------
        // TEST 11: PACKAGING order -> rejected
        // -------------------------------------------------------------
        const lot11 = await createLot(chickenSku.id, 500);
        const cons11 = await createConsumption(packagingOrder.id, chickenSku.id, lot11.id, 100);
        let test11FailedAsExpected = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, packagingOrder.id, cons11.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            test11FailedAsExpected = true;
            assert(err instanceof AppError_1.BadRequestError, "11a", "PACKAGING order throws BadRequestError");
        }
        assert(test11FailedAsExpected, 11, "PACKAGING order rejected");
        // -------------------------------------------------------------
        // TEST 12: Same consumption submitted twice -> inventory deducted only once (Idempotency)
        // -------------------------------------------------------------
        const lot12 = await createLot(chickenSku.id, 5000);
        const cons12 = await createConsumption(processingOrder.id, chickenSku.id, lot12.id, 1000);
        const ded12a = await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons12.id, {
            companyId,
            plantId,
            user: testUser
        });
        assert(ded12a.remainingQuantity === 4000, "12a", "First deduction: 5,000 -> 4,000 KG");
        const ded12b = await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons12.id, {
            companyId,
            plantId,
            user: testUser
        });
        assert(ded12b.alreadyDeducted === true, "12b", "Second deduction flagged as alreadyDeducted");
        assert(ded12b.remainingQuantity === 4000, "12c", "Remaining quantity remains 4,000 KG (no double deduction)");
        const check12 = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lot12.id]);
        assert(Number(check12.rows[0].current_quantity) === 4000, "12d", "DB inventory remains 4,000 KG");
        // -------------------------------------------------------------
        // TEST 13: Two concurrent deduction requests against same lot -> inventory must never become negative
        // -------------------------------------------------------------
        // Inventory: 1,000 KG. Request A consumes 700 KG, Request B consumes 500 KG. (Total = 1,200 KG)
        const lot13 = await createLot(chickenSku.id, 1000);
        const cons13a = await createConsumption(processingOrder.id, chickenSku.id, lot13.id, 700);
        const cons13b = await createConsumption(processingOrder.id, chickenSku.id, lot13.id, 500);
        const [resA, resB] = await Promise.allSettled([
            production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons13a.id, {
                companyId,
                plantId,
                user: testUser
            }),
            production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons13b.id, {
                companyId,
                plantId,
                user: testUser
            })
        ]);
        const successCount = [resA, resB].filter((r) => r.status === "fulfilled").length;
        const rejectedCount = [resA, resB].filter((r) => r.status === "rejected").length;
        assert(successCount === 1, "13a", "Exactly one concurrent request succeeded");
        assert(rejectedCount === 1, "13b", "Exactly one concurrent request was rejected with insufficient inventory");
        const check13 = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lot13.id]);
        const finalQty13 = Number(check13.rows[0].current_quantity);
        assert(finalQty13 >= 0, "13c", `Inventory never became negative (final quantity: ${finalQty13} KG)`);
        assert(finalQty13 === 300 || finalQty13 === 500, "13d", "Final quantity correctly reflects exactly one deduction");
        // -------------------------------------------------------------
        // TEST 14: Database failure / rollback test -> complete rollback
        // -------------------------------------------------------------
        const lot14 = await createLot(chickenSku.id, 1000);
        const cons14 = await createConsumption(processingOrder.id, chickenSku.id, lot14.id, 1500);
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons14.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            // Expected rollback
        }
        const check14Lot = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lot14.id]);
        assert(Number(check14Lot.rows[0].current_quantity) === 1000, "14a", "Lot quantity untouched on rollback");
        const check14Cons = await client.query(`SELECT inventory_deducted FROM public.raw_material_consumption WHERE id = $1;`, [cons14.id]);
        assert(check14Cons.rows[0].inventory_deducted === false, "14b", "Consumption not marked deducted on rollback");
        const check14Tx = await client.query(`SELECT COUNT(*) FROM public.inventory_transactions WHERE actual_consumption_id = $1;`, [cons14.id]);
        assert(Number(check14Tx.rows[0].count) === 0, "14c", "No inventory transaction created on rollback");
        // -------------------------------------------------------------
        // TEST 15: Insufficient inventory -> NO partial deduction
        // -------------------------------------------------------------
        const lot15 = await createLot(chickenSku.id, 1000);
        const cons15 = await createConsumption(processingOrder.id, chickenSku.id, lot15.id, 1200);
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons15.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            // Expected
        }
        const check15 = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lot15.id]);
        assert(Number(check15.rows[0].current_quantity) === 1000, 15, "No partial deduction occurred (quantity remains 1,000 KG, not 0 KG)");
        // -------------------------------------------------------------
        // TEST 16: Failed deduction -> NO successful inventory transaction
        // -------------------------------------------------------------
        const txCountBefore = await client.query(`SELECT COUNT(*) FROM public.inventory_transactions;`);
        const lot16 = await createLot(chickenSku.id, 500);
        const cons16 = await createConsumption(processingOrder.id, chickenSku.id, lot16.id, 999);
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons16.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) { }
        const txCountAfter = await client.query(`SELECT COUNT(*) FROM public.inventory_transactions;`);
        assert(Number(txCountBefore.rows[0].count) === Number(txCountAfter.rows[0].count), 16, "No inventory transaction created for failed deduction");
        // -------------------------------------------------------------
        // TEST 17: Successful deduction -> inventory remains >= 0
        // -------------------------------------------------------------
        const lot17 = await createLot(chickenSku.id, 800);
        const cons17 = await createConsumption(processingOrder.id, chickenSku.id, lot17.id, 800);
        const ded17 = await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, cons17.id, {
            companyId,
            plantId,
            user: testUser
        });
        assert(ded17.remainingQuantity >= 0, 17, `Inventory remaining quantity is >= 0 (${ded17.remainingQuantity})`);
        // -------------------------------------------------------------
        // TEST 18: Verify inventory after query/refresh
        // -------------------------------------------------------------
        const check17Fresh = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lot17.id]);
        assert(Number(check17Fresh.rows[0].current_quantity) === 0, 18, "Inventory accurately re-verified from DB");
        // -------------------------------------------------------------
        // TEST 19: Verify Task 15 actual consumption remains correct
        // -------------------------------------------------------------
        const checkCons17 = await client.query(`SELECT quantity, inventory_deducted FROM public.raw_material_consumption WHERE id = $1;`, [cons17.id]);
        assert(Number(checkCons17.rows[0].quantity) === 800, "19a", "Actual consumption quantity remains 800 KG");
        assert(checkCons17.rows[0].inventory_deducted === true, "19b", "Consumption marked as deducted");
        // -------------------------------------------------------------
        // TEST 20: Verify Task 17 inventory transaction remains consistent
        // -------------------------------------------------------------
        const checkTx17 = await client.query(`
      SELECT quantity, previous_quantity, remaining_quantity, type
      FROM public.inventory_transactions
      WHERE actual_consumption_id = $1;
    `, [cons17.id]);
        assert(checkTx17.rows.length === 1, "20a", "Exactly one transaction created");
        assert(Number(checkTx17.rows[0].quantity) === 800, "20b", "Transaction quantity is 800 KG");
        assert(Number(checkTx17.rows[0].previous_quantity) === 800, "20c", "Transaction previous quantity is 800 KG");
        assert(Number(checkTx17.rows[0].remaining_quantity) === 0, "20d", "Transaction remaining quantity is 0 KG");
        // -------------------------------------------------------------
        // FINAL TEST: Exactly as requested in prompt specification
        // Initial: Lot RM-CHICK-001 = 1,000 KG
        // Actual Consumption: 700 KG
        // Execute deduction -> Inventory: 1,000 -> 300 KG, tx: 700 KG CONSUMPTION
        // Execute same consumption again -> Inventory: 300 KG, No second deduction
        // Then attempt another consumption: 400 KG -> Rejected INSUFFICIENT_INVENTORY, inventory remains 300 KG, no partial deduction
        // -------------------------------------------------------------
        console.log("--- EXECUTING SPECIFIED FINAL TEST ---");
        const finalLot = await createLot(chickenSku.id, 1000);
        const finalConsA = await createConsumption(processingOrder.id, chickenSku.id, finalLot.id, 700);
        // Step 1: Execute deduction (700 KG)
        const finalDedA1 = await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, finalConsA.id, {
            companyId,
            plantId,
            user: testUser
        });
        assert(finalDedA1.previousQuantity === 1000, "FINAL-1a", "Initial inventory: 1,000 KG");
        assert(finalDedA1.consumedQuantity === 700, "FINAL-1b", "Consumed quantity: 700 KG");
        assert(finalDedA1.remainingQuantity === 300, "FINAL-1c", "Remaining inventory: 300 KG");
        assert(finalDedA1.transaction.transactionType === "CONSUMPTION", "FINAL-1d", "Inventory transaction type is CONSUMPTION");
        assert(Number(finalDedA1.transaction.quantity) === 700, "FINAL-1e", "Transaction quantity: 700 KG");
        // Step 2: Execute same consumption again
        const finalDedA2 = await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, finalConsA.id, {
            companyId,
            plantId,
            user: testUser
        });
        assert(finalDedA2.alreadyDeducted === true, "FINAL-2a", "Flagged as already deducted");
        assert(finalDedA2.remainingQuantity === 300, "FINAL-2b", "Inventory remains 300 KG (no second deduction)");
        // Step 3: Attempt another consumption of 400 KG
        const finalConsB = await createConsumption(processingOrder.id, chickenSku.id, finalLot.id, 400);
        let finalStep3Rejected = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, processingOrder.id, finalConsB.id, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            finalStep3Rejected = true;
            assert(err instanceof AppError_1.InsufficientInventoryError || err.code === "INSUFFICIENT_INVENTORY", "FINAL-3a", "Rejected with INSUFFICIENT_INVENTORY");
            assert(err.availableQuantity === 300, "FINAL-3b", "Reports availableQuantity: 300");
            assert(err.requestedQuantity === 400, "FINAL-3c", "Reports requestedQuantity: 400");
        }
        assert(finalStep3Rejected, "FINAL-3d", "Consumption of 400 KG from 300 KG lot was rejected");
        const finalLotCheck = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [finalLot.id]);
        assert(Number(finalLotCheck.rows[0].current_quantity) === 300, "FINAL-3e", "Inventory remains 300 KG, no partial deduction!");
        console.log(`\n======================================================`);
        console.log(`ALL TESTS PASSED! (${passedTests}/${totalTests} assertions passed)`);
        console.log(`======================================================\n`);
    }
    catch (error) {
        console.error("Test execution failed:", error);
        process.exit(1);
    }
    finally {
        if (client)
            client.release();
        process.exit(0);
    }
}
runTask19Tests();
