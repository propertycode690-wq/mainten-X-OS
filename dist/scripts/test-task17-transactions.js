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
async function runTask17Tests() {
    console.log("=== STARTING TASK 17: INVENTORY TRANSACTIONS FOR RAW-MATERIAL CONSUMPTION TESTS ===");
    let client;
    try {
        client = await index_1.pool.connect();
    }
    catch (err) {
        if (err.code === "28P01") {
            console.log("Trying alternative DB password (aashi@1234)...");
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
        VALUES ('${tenantId}', 'tester_t17@maintenx.com', 'dummy_hash', 'Inventory', 'Auditor', 'ADMIN')
        RETURNING id, first_name, last_name;
      `);
            userId = insUser.rows[0].id;
        }
        const testUser = { id: userId, email: "tester_t17@maintenx.com", firstName: "Inventory", lastName: "Auditor" };
        // Setup Plants & Companies
        const plantQuery = await client.query(`SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 2;`, [tenantId]);
        let plantId = plantQuery.rows[0]?.id;
        let otherPlantId = plantQuery.rows[1]?.id;
        if (!plantId) {
            const insPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Main Processing Plant', 'PLANT-T17-01') RETURNING id;
      `);
            plantId = insPlant.rows[0].id;
        }
        if (!otherPlantId) {
            const insOtherPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Secondary Plant', 'PLANT-T17-02') RETURNING id;
      `);
            otherPlantId = insOtherPlant.rows[0].id;
        }
        const compQuery = await client.query(`SELECT id FROM public.companies LIMIT 2;`);
        let companyId = compQuery.rows[0]?.id;
        let otherCompanyId = compQuery.rows[1]?.id;
        if (!companyId) {
            const insComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('Main Meat Co', 'COMP-T17-01') RETURNING id;
      `);
            companyId = insComp.rows[0].id;
        }
        if (!otherCompanyId) {
            const insOtherComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('Other Meat Co', 'COMP-T17-02') RETURNING id;
      `);
            otherCompanyId = insOtherComp.rows[0].id;
        }
        // Ensure raw_material_consumption & inventory_transactions tables with necessary columns
        await client.query(`
      CREATE TABLE IF NOT EXISTS public.raw_material_consumption (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
        processing_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
        raw_material_id UUID NOT NULL REFERENCES public.skus(id) ON DELETE CASCADE,
        inventory_lot_id UUID NOT NULL REFERENCES public.inventory_lots(id) ON DELETE CASCADE,
        quantity NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL,
        consumed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        inventory_deducted BOOLEAN DEFAULT FALSE NOT NULL,
        inventory_deducted_at TIMESTAMP WITH TIME ZONE,
        created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );
      ALTER TABLE public.raw_material_consumption 
        ADD COLUMN IF NOT EXISTS inventory_deducted BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS inventory_deducted_at TIMESTAMP WITH TIME ZONE;
    `);
        await client.query(`
      CREATE TABLE IF NOT EXISTS public.inventory_transactions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
        company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        plant_id UUID REFERENCES public.plants(id) ON DELETE CASCADE,
        lot_id UUID NOT NULL REFERENCES public.inventory_lots(id) ON DELETE CASCADE,
        sku_id UUID REFERENCES public.skus(id) ON DELETE CASCADE,
        processing_order_id UUID REFERENCES public.production_orders(id) ON DELETE CASCADE,
        actual_consumption_id UUID REFERENCES public.raw_material_consumption(id) ON DELETE CASCADE,
        type VARCHAR(50) NOT NULL,
        quantity NUMERIC(14, 4) NOT NULL,
        uom VARCHAR(50) NOT NULL,
        previous_quantity NUMERIC(14, 4),
        remaining_quantity NUMERIC(14, 4),
        performed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
        notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      );
      ALTER TABLE public.inventory_transactions
        ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS sku_id UUID REFERENCES public.skus(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS processing_order_id UUID REFERENCES public.production_orders(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS actual_consumption_id UUID REFERENCES public.raw_material_consumption(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS previous_quantity NUMERIC(14, 4),
        ADD COLUMN IF NOT EXISTS remaining_quantity NUMERIC(14, 4),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW();

      CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_tx_consumption_unique 
        ON public.inventory_transactions(actual_consumption_id, type) 
        WHERE actual_consumption_id IS NOT NULL;
    `);
        // Clean up test data for T17
        await client.query(`DELETE FROM public.inventory_transactions WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.raw_material_consumption WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}';`);
        await client.query(`DELETE FROM public.production_orders WHERE tenant_id = '${tenantId}' AND (order_number LIKE 'PR-T17-%' OR order_number LIKE 'PKG-T17-%' OR order_number = 'PR-1001');`);
        await client.query(`DELETE FROM public.bom_items WHERE bom_id IN (SELECT id FROM public.boms WHERE tenant_id = '${tenantId}' AND bom_number LIKE 'BOM-T17-%');`);
        await client.query(`DELETE FROM public.boms WHERE tenant_id = '${tenantId}' AND bom_number LIKE 'BOM-T17-%';`);
        await client.query(`DELETE FROM public.skus WHERE tenant_id = '${tenantId}' AND sku_code LIKE 'RM-T17-%';`);
        await client.query(`DELETE FROM public.skus WHERE tenant_id = '${tenantId}' AND sku_code LIKE 'FG-T17-%';`);
        // Setup SKUs
        const fgSku = (await client.query(`
      INSERT INTO public.skus (tenant_id, plant_id, sku_code, name, category, uom)
      VALUES ('${tenantId}', '${plantId}', 'FG-T17-SAUSAGE', 'Chicken Sausage Bulk', 'FINISHED_GOODS', 'KG')
      RETURNING id, name, sku_code;
    `)).rows[0];
        const rmChicken = (await client.query(`
      INSERT INTO public.skus (tenant_id, plant_id, sku_code, name, category, uom)
      VALUES ('${tenantId}', '${plantId}', 'RM-T17-CHICKEN', 'Raw Chicken Meat', 'RAW_MATERIAL', 'KG')
      RETURNING id, name, sku_code;
    `)).rows[0];
        const rmSpices = (await client.query(`
      INSERT INTO public.skus (tenant_id, plant_id, sku_code, name, category, uom)
      VALUES ('${tenantId}', '${plantId}', 'RM-T17-SPICES', 'Organic Sausage Spices', 'RAW_MATERIAL', 'KG')
      RETURNING id, name, sku_code;
    `)).rows[0];
        const rmSalt = (await client.query(`
      INSERT INTO public.skus (tenant_id, plant_id, sku_code, name, category, uom)
      VALUES ('${tenantId}', '${plantId}', 'RM-T17-SALT', 'Pure Sea Salt', 'RAW_MATERIAL', 'KG')
      RETURNING id, name, sku_code;
    `)).rows[0];
        // Setup BOM
        const bom = (await client.query(`
      INSERT INTO public.boms (tenant_id, sku_id, bom_number, name, batch_size, status)
      VALUES ('${tenantId}', '${fgSku.id}', 'BOM-T17-001', 'Standard Chicken Sausage Recipe', 10000, 'ACTIVE')
      RETURNING id;
    `)).rows[0];
        await client.query(`
      INSERT INTO public.bom_items (bom_id, component_sku_id, component_name, quantity, uom, scrap_percentage)
      VALUES 
        ('${bom.id}', '${rmChicken.id}', 'Raw Chicken Meat', 7000, 'KG', 0),
        ('${bom.id}', '${rmSpices.id}', 'Organic Sausage Spices', 300, 'KG', 0),
        ('${bom.id}', '${rmSalt.id}', 'Pure Sea Salt', 200, 'KG', 0);
    `);
        // Setup Processing Orders
        const prOrder = (await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, sku_id, bom_id, order_number, order_type,
        target_quantity, uom, planned_start, planned_end, status
      )
      VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${fgSku.id}', '${bom.id}', 'PR-T17-1001', 'PROCESSING',
        10000, 'KG', NOW(), NOW() + INTERVAL '1 day', 'RELEASED'
      ) RETURNING id, order_number;
    `)).rows[0];
        const pkgOrder = (await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, sku_id, bom_id, order_number, order_type,
        target_quantity, uom, planned_start, planned_end, status
      )
      VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${fgSku.id}', '${bom.id}', 'PKG-T17-2001', 'PACKAGING',
        10000, 'KG', NOW(), NOW() + INTERVAL '1 day', 'RELEASED'
      ) RETURNING id, order_number;
    `)).rows[0];
        // Setup Inventory Lots
        const lotChicken = (await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
      )
      VALUES (
        '${tenantId}', '${plantId}', '${rmChicken.id}', 'LOT-T17-CHICK-01', 'RAW_MATERIAL', 8000, 8000, 0, 'KG', 'RELEASED'
      ) RETURNING id, lot_number, current_quantity as quantity;
    `)).rows[0];
        const lotSpices = (await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
      )
      VALUES (
        '${tenantId}', '${plantId}', '${rmSpices.id}', 'LOT-T17-SPICE-01', 'RAW_MATERIAL', 500, 500, 0, 'KG', 'RELEASED'
      ) RETURNING id, lot_number, current_quantity as quantity;
    `)).rows[0];
        console.log("-> Test environment initialized with clean DB fixtures.");
        // ==========================================
        // TEST 1: Valid Actual Consumption -> Inventory Deduction + Transaction Created
        // ==========================================
        console.log("\n--- Testing Valid Actual Consumption & Transaction Creation ---");
        const rec1Res = await production_service_1.productionService.recordRawMaterialConsumption(tenantId, prOrder.id, {
            raw_material_id: rmChicken.id,
            inventory_lot_id: lotChicken.id,
            quantity: 2500,
            uom: "KG",
            company_id: companyId,
            plant_id: plantId
        }, userId, companyId, plantId);
        const rec1 = rec1Res.record;
        const deductRes1 = await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, rec1.id, {
            companyId,
            plantId,
            user: testUser
        });
        assert(deductRes1.inventoryDeducted === true, 1, "Inventory deduction flagged as true");
        assert(deductRes1.transaction != null, 1, "Inventory transaction record returned in response");
        // ==========================================
        // TEST 2: Transaction type is CONSUMPTION
        // ==========================================
        assert(deductRes1.transaction.transactionType === "CONSUMPTION", 2, "Transaction type is CONSUMPTION");
        // ==========================================
        // TEST 3: Transaction quantity equals actual consumed quantity
        // ==========================================
        assert(Number(deductRes1.transaction.quantity) === 2500, 3, "Transaction quantity equals 2500 KG actual consumed quantity");
        // ==========================================
        // TEST 4: Correct raw material is recorded
        // ==========================================
        assert(deductRes1.transaction.skuId === rmChicken.id, 4, "Transaction has correct raw material SKU ID");
        // ==========================================
        // TEST 5: Correct inventory lot/batch is recorded
        // ==========================================
        assert(deductRes1.transaction.lotId === lotChicken.id, 5, "Transaction has correct inventory lot ID");
        assert(deductRes1.transaction.lotNumber === "LOT-T17-CHICK-01", 5, "Transaction has correct lot number");
        // ==========================================
        // TEST 6: Correct Processing Order is recorded
        // ==========================================
        assert(deductRes1.transaction.processingOrderId === prOrder.id, 6, "Transaction has correct Processing Order ID");
        // ==========================================
        // TEST 7: Correct actual consumption ID is recorded
        // ==========================================
        assert(deductRes1.transaction.actualConsumptionId === rec1.id, 7, "Transaction has correct actual consumption ID reference");
        // ==========================================
        // TEST 8: Correct company and plant are recorded
        // ==========================================
        assert(deductRes1.transaction.companyId === companyId, 8, "Transaction belongs to correct company");
        assert(deductRes1.transaction.plantId === plantId, 8, "Transaction belongs to correct plant");
        // ==========================================
        // TEST 9: Correct authenticated user is recorded
        // ==========================================
        assert(deductRes1.transaction.performedBy === userId, 9, "Transaction performedBy matches authenticated user ID");
        // ==========================================
        // TEST 10: Transaction persists after DB refresh / query
        // ==========================================
        const persistedTx = await client.query(`SELECT * FROM public.inventory_transactions WHERE id = $1;`, [deductRes1.transaction.id]);
        assert(persistedTx.rows.length === 1, 10, "Transaction record is firmly persisted in PostgreSQL");
        assert(persistedTx.rows[0].type === "CONSUMPTION", 10, "Persisted type is CONSUMPTION");
        assert(Number(persistedTx.rows[0].quantity) === 2500, 10, "Persisted quantity is 2500");
        assert(Number(persistedTx.rows[0].previous_quantity) === 8000, 10, "Persisted previous_quantity is 8000");
        assert(Number(persistedTx.rows[0].remaining_quantity) === 5500, 10, "Persisted remaining_quantity is 5500");
        // ==========================================
        // TEST 11 & 12: Duplicate request does NOT create duplicate transaction & does NOT deduct twice
        // ==========================================
        console.log("\n--- Testing Idempotency & Duplicate Prevention ---");
        const dupRes = await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, rec1.id, {
            companyId,
            plantId,
            user: testUser
        });
        assert(dupRes.alreadyDeducted === true, 11, "Duplicate request recognized alreadyDeducted = true");
        assert(dupRes.transaction.id === deductRes1.transaction.id, 11, "Same existing transaction returned without creating a new one");
        const totalTxForCons = await client.query(`SELECT COUNT(*) as count FROM public.inventory_transactions WHERE actual_consumption_id = $1;`, [rec1.id]);
        assert(Number(totalTxForCons.rows[0].count) === 1, 11, "Exactly 1 transaction exists for this consumption event");
        const checkLotStock = await client.query(`SELECT current_quantity as quantity FROM public.inventory_lots WHERE id = $1;`, [lotChicken.id]);
        assert(Number(checkLotStock.rows[0].quantity) === 5500, 12, "Inventory stock remains exactly 5500 KG (no double deduction)");
        // ==========================================
        // TEST 13: Invalid consumption -> rejected
        // ==========================================
        console.log("\n--- Testing Validation Errors & Rejections ---");
        let caughtInvalidCons = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, "00000000-0000-0000-0000-000000000000", { companyId, plantId, user: testUser });
        }
        catch (err) {
            caughtInvalidCons = true;
            assert(err instanceof AppError_1.NotFoundError, 13, "Invalid consumption throws NotFoundError");
        }
        assert(caughtInvalidCons, 13, "Invalid consumption rejected");
        // ==========================================
        // TEST 14: Invalid lot -> rejected
        // ==========================================
        const mismatchedLotCons = (await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id,
        quantity, uom, inventory_deducted
      )
      VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${prOrder.id}', '${rmChicken.id}',
        '${lotSpices.id}', 100, 'KG', FALSE
      ) RETURNING id;
    `)).rows[0];
        let caughtInvalidLot = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, mismatchedLotCons.id, { companyId, plantId, user: testUser });
        }
        catch (err) {
            caughtInvalidLot = true;
            assert(err instanceof AppError_1.BadRequestError || err instanceof AppError_1.ValidationError, 14, "Invalid/mismatched lot rejected with proper error");
        }
        assert(caughtInvalidLot, 14, "Consumption with invalid lot rejected");
        // ==========================================
        // TEST 15: PACKAGING order -> rejected
        // ==========================================
        let caughtPackaging = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, pkgOrder.id, rec1.id, { companyId, plantId, user: testUser });
        }
        catch (err) {
            caughtPackaging = true;
            assert(err instanceof AppError_1.ValidationError || err instanceof AppError_1.BadRequestError, 15, "PACKAGING order rejected with ValidationError/BadRequestError");
        }
        assert(caughtPackaging, 15, "Non-PROCESSING order rejected");
        // ==========================================
        // TEST 16: Company mismatch -> rejected
        // ==========================================
        let caughtCompanyMismatch = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, rec1.id, { companyId: otherCompanyId, plantId, user: testUser });
        }
        catch (err) {
            caughtCompanyMismatch = true;
            assert(err instanceof AppError_1.ValidationError || err instanceof AppError_1.BadRequestError, 16, "Company mismatch rejected");
        }
        assert(caughtCompanyMismatch, 16, "Company mismatch properly rejected");
        // ==========================================
        // TEST 17: Plant mismatch -> rejected
        // ==========================================
        let caughtPlantMismatch = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, rec1.id, { companyId, plantId: otherPlantId, user: testUser });
        }
        catch (err) {
            caughtPlantMismatch = true;
            assert(err instanceof AppError_1.ValidationError || err instanceof AppError_1.BadRequestError, 17, "Plant mismatch rejected");
        }
        assert(caughtPlantMismatch, 17, "Plant mismatch properly rejected");
        // ==========================================
        // TEST 18: Zero quantity -> rejected
        // ==========================================
        const zeroCons = (await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id,
        quantity, uom, inventory_deducted
      )
      VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${prOrder.id}', '${rmChicken.id}',
        '${lotChicken.id}', 0, 'KG', FALSE
      ) RETURNING id;
    `)).rows[0];
        let caughtZero = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, zeroCons.id, { companyId, plantId, user: testUser });
        }
        catch (err) {
            caughtZero = true;
            assert(err instanceof AppError_1.ValidationError || err instanceof AppError_1.BadRequestError, 18, "Zero quantity consumption rejected");
        }
        assert(caughtZero, 18, "Zero quantity rejected");
        // ==========================================
        // TEST 19: Negative quantity -> rejected
        // ==========================================
        const negCons = (await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id,
        quantity, uom, inventory_deducted
      )
      VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${prOrder.id}', '${rmChicken.id}',
        '${lotChicken.id}', -50, 'KG', FALSE
      ) RETURNING id;
    `)).rows[0];
        let caughtNeg = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, negCons.id, { companyId, plantId, user: testUser });
        }
        catch (err) {
            caughtNeg = true;
            assert(err instanceof AppError_1.ValidationError || err instanceof AppError_1.BadRequestError, 19, "Negative quantity consumption rejected");
        }
        assert(caughtNeg, 19, "Negative quantity rejected");
        // ==========================================
        // TEST 20: Database failure during transaction creation -> inventory deduction is rolled back
        // ==========================================
        console.log("\n--- Testing Atomicity & Rollback Integrity ---");
        // Create an un-deducted consumption
        const testConsRollback = (await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id,
        quantity, uom, inventory_deducted
      )
      VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${prOrder.id}', '${rmSpices.id}',
        '${lotSpices.id}', 100, 'KG', FALSE
      ) RETURNING id;
    `)).rows[0];
        const initialSpiceQty = 500;
        // Simulate DB constraint violation on transaction insertion by adding a trigger that fails for testConsRollback
        await client.query(`
      CREATE OR REPLACE FUNCTION fail_inventory_tx_test() RETURNS TRIGGER AS $$
      BEGIN
        IF NEW.actual_consumption_id = '${testConsRollback.id}' THEN
          RAISE EXCEPTION 'Simulated DB failure during inventory transaction insertion';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS trg_fail_inventory_tx ON public.inventory_transactions;
      CREATE TRIGGER trg_fail_inventory_tx
        BEFORE INSERT ON public.inventory_transactions
        FOR EACH ROW EXECUTE FUNCTION fail_inventory_tx_test();
    `);
        let caughtSimulatedFailure = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, testConsRollback.id, { companyId, plantId, user: testUser });
        }
        catch (err) {
            caughtSimulatedFailure = true;
            console.log("-> Caught expected simulated DB failure:", err.message);
        }
        assert(caughtSimulatedFailure, 20, "Simulated DB failure triggered rollback");
        // Verify lot stock was NOT deducted (rolled back)
        const spiceLotCheck = await client.query(`SELECT current_quantity as quantity FROM public.inventory_lots WHERE id = $1;`, [lotSpices.id]);
        assert(Number(spiceLotCheck.rows[0].quantity) === initialSpiceQty, 20, "Inventory deduction was completely rolled back (stock = 500 KG)");
        // Verify consumption remains NOT deducted
        const consCheck = await client.query(`SELECT inventory_deducted FROM public.raw_material_consumption WHERE id = $1;`, [testConsRollback.id]);
        assert(consCheck.rows[0].inventory_deducted === false, 20, "Consumption record remains un-deducted");
        // Verify NO inventory transaction was created
        const txCheck = await client.query(`SELECT COUNT(*) as count FROM public.inventory_transactions WHERE actual_consumption_id = $1;`, [testConsRollback.id]);
        assert(Number(txCheck.rows[0].count) === 0, 20, "No inventory transaction was persisted after rollback");
        // Clean up trigger
        await client.query(`DROP TRIGGER IF EXISTS trg_fail_inventory_tx ON public.inventory_transactions;`);
        await client.query(`DROP FUNCTION IF EXISTS fail_inventory_tx_test;`);
        // ==========================================
        // TEST 21: Inventory deduction failure -> transaction is NOT created
        // ==========================================
        // If lot has insufficient inventory (e.g. 500 KG available, but consumption asks for 99999 KG)
        const excessCons = (await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id, inventory_lot_id,
        quantity, uom, inventory_deducted
      )
      VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${prOrder.id}', '${rmSpices.id}',
        '${lotSpices.id}', 99999, 'KG', FALSE
      ) RETURNING id;
    `)).rows[0];
        let caughtInsufficient = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, excessCons.id, { companyId, plantId, user: testUser });
        }
        catch (err) {
            caughtInsufficient = true;
        }
        assert(caughtInsufficient, 21, "Insufficient inventory deduction rejected");
        const noTxForExcess = await client.query(`SELECT COUNT(*) as count FROM public.inventory_transactions WHERE actual_consumption_id = $1;`, [excessCons.id]);
        assert(Number(noTxForExcess.rows[0].count) === 0, 21, "Transaction is NOT created when deduction fails");
        // ==========================================
        // TEST 22: Verify inventory quantity and transaction record remain consistent
        // ==========================================
        // Now perform valid deduction on testConsRollback (100 KG from 500 KG)
        const validSpiceRes = await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, testConsRollback.id, { companyId, plantId, user: testUser });
        assert(Number(validSpiceRes.previousQuantity) === 500, 22, "Previous quantity matches 500 KG");
        assert(Number(validSpiceRes.remainingQuantity) === 400, 22, "Remaining quantity matches 400 KG");
        assert(Number(validSpiceRes.transaction.previousQuantity) === 500, 22, "Transaction recorded previous_quantity 500");
        assert(Number(validSpiceRes.transaction.remainingQuantity) === 400, 22, "Transaction recorded remaining_quantity 400");
        // Check read endpoint getInventoryTransactionsForOrder
        const orderTxs = await production_service_1.productionService.getInventoryTransactionsForOrder(tenantId, prOrder.id);
        assert(orderTxs.count === 2, 22, "Order has exactly 2 valid inventory transactions (Chicken 2500 KG + Spices 100 KG)");
        console.log("-> Read endpoint returned transactions count:", orderTxs.count);
        // ==========================================
        // FINAL END-TO-END TEST FROM SPEC:
        // Before:
        // Inventory Lot: RM-CHICK-001 = 8,000 KG
        // Actual Consumption: CON-1001 = 2,500 KG
        // Execute deduction:
        // Inventory: 8,000 -> 5,500 KG
        // inventory_transactions: TXN-1001, Type = CONSUMPTION, Quantity = 2,500 KG, Lot = RM-CHICK-001
        // Repeat same operation:
        // Inventory remains: 5,500 KG
        // Only one transaction: TXN-1001
        // ==========================================
        console.log("\n--- EXECUTING SPECIFIED FINAL END-TO-END TEST ---");
        const e2eLot = (await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity, reserved_quantity, uom, status
      )
      VALUES (
        '${tenantId}', '${plantId}', '${rmChicken.id}', 'RM-CHICK-001', 'RAW_MATERIAL', 8000, 8000, 0, 'KG', 'RELEASED'
      ) RETURNING id, lot_number, current_quantity as quantity;
    `)).rows[0];
        console.log(`[E2E] Created fresh lot ${e2eLot.lot_number} with Initial Stock: ${e2eLot.quantity} KG`);
        const e2eOrder = (await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, sku_id, bom_id, order_number, order_type,
        target_quantity, uom, planned_start, planned_end, status
      )
      VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${fgSku.id}', '${bom.id}', 'PR-1001', 'PROCESSING',
        10000, 'KG', NOW(), NOW() + INTERVAL '1 day', 'RELEASED'
      ) RETURNING id, order_number;
    `)).rows[0];
        const e2eConsRes = await production_service_1.productionService.recordRawMaterialConsumption(tenantId, e2eOrder.id, {
            raw_material_id: rmChicken.id,
            inventory_lot_id: e2eLot.id,
            quantity: 2500,
            uom: "KG",
            company_id: companyId,
            plant_id: plantId
        }, userId, companyId, plantId);
        const e2eCons = e2eConsRes.record;
        console.log(`[E2E] Recorded actual consumption: CON-${e2eCons.id.slice(0, 4)} for 2,500 KG`);
        // Step 1: Execute deduction
        const e2eDeduct1 = await production_service_1.productionService.deductInventoryForConsumption(tenantId, e2eOrder.id, e2eCons.id, {
            companyId,
            plantId,
            user: testUser
        });
        console.log(`[E2E] First deduction executed!`);
        console.log(`      Stock: ${e2eDeduct1.previousQuantity} KG -> ${e2eDeduct1.remainingQuantity} KG`);
        console.log(`      Tx ID: ${e2eDeduct1.transaction.id}, Type: ${e2eDeduct1.transaction.transactionType}, Qty: ${e2eDeduct1.transaction.quantity} KG`);
        assert(Number(e2eDeduct1.previousQuantity) === 8000, "E2E-1", "Previous inventory quantity was 8,000 KG");
        assert(Number(e2eDeduct1.remainingQuantity) === 5500, "E2E-1", "After inventory quantity is 5,500 KG");
        assert(e2eDeduct1.transaction.transactionType === "CONSUMPTION", "E2E-1", "Transaction type is CONSUMPTION");
        assert(Number(e2eDeduct1.transaction.quantity) === 2500, "E2E-1", "Transaction quantity is 2,500 KG");
        assert(e2eDeduct1.transaction.lotId === e2eLot.id, "E2E-1", "Lot is RM-CHICK-001");
        assert(e2eDeduct1.transaction.processingOrderId === e2eOrder.id, "E2E-1", "Order is PR-1001");
        assert(e2eDeduct1.transaction.actualConsumptionId === e2eCons.id, "E2E-1", "Consumption reference is CON-1001");
        // Step 2: Call the same operation again
        const e2eDeduct2 = await production_service_1.productionService.deductInventoryForConsumption(tenantId, e2eOrder.id, e2eCons.id, {
            companyId,
            plantId,
            user: testUser
        });
        console.log(`[E2E] Repeated deduction called again.`);
        console.log(`      alreadyDeducted: ${e2eDeduct2.alreadyDeducted}`);
        console.log(`      Stock remains: ${e2eDeduct2.remainingQuantity} KG`);
        console.log(`      Tx ID matches: ${e2eDeduct2.transaction.id === e2eDeduct1.transaction.id}`);
        assert(e2eDeduct2.alreadyDeducted === true, "E2E-2", "Repeated call flags alreadyDeducted = true");
        assert(Number(e2eDeduct2.remainingQuantity) === 5500, "E2E-2", "Inventory remains strictly 5,500 KG");
        assert(e2eDeduct2.transaction.id === e2eDeduct1.transaction.id, "E2E-2", "Only one transaction exists (same ID)");
        const finalTxCount = await client.query(`SELECT COUNT(*) as count FROM public.inventory_transactions WHERE actual_consumption_id = $1;`, [e2eCons.id]);
        assert(Number(finalTxCount.rows[0].count) === 1, "E2E-2", "Database verifies strictly 1 transaction record");
        console.log("\n==========================================================");
        console.log(`ALL TESTS PASSED! (${passedTests}/${totalTests} checks passed)`);
        console.log("==========================================================");
    }
    finally {
        if (client) {
            client.release();
        }
    }
}
runTask17Tests()
    .then(() => {
    console.log("Task 17 test run completed successfully.");
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 17 test run failed with error:", err);
    process.exit(1);
});
