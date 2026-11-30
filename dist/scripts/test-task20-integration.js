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
async function runTask20IntegrationTests() {
    console.log("================================================================================");
    console.log("   DEVELOPER 1 – TASK 20: RAW-MATERIAL CONSUMPTION + INVENTORY FLOW INTEGRATION   ");
    console.log("================================================================================");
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
        // -------------------------------------------------------------
        // SETUP: Users, Companies, Plants
        // -------------------------------------------------------------
        console.log("\n--- Setting up Companies, Plants and Users ---");
        const userQuery = await client.query(`SELECT id, first_name, last_name FROM public.users WHERE tenant_id = $1 LIMIT 1;`, [tenantId]);
        let userId = userQuery.rows[0]?.id;
        if (!userId) {
            const insUser = await client.query(`
        INSERT INTO public.users (tenant_id, email, password_hash, first_name, last_name, role)
        VALUES ('${tenantId}', 'integrator_t20@maintenx.com', 'dummy_hash', 'Production', 'Supervisor', 'ADMIN')
        RETURNING id, first_name, last_name;
      `);
            userId = insUser.rows[0].id;
        }
        const testUser = { id: userId, email: "integrator_t20@maintenx.com", firstName: "Production", lastName: "Supervisor" };
        const plantQuery = await client.query(`SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 2;`, [tenantId]);
        let plantId = plantQuery.rows[0]?.id;
        let otherPlantId = plantQuery.rows[1]?.id;
        if (!plantId) {
            const insPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Primary Processing Plant A', 'PLANT-T20-01') RETURNING id;
      `);
            plantId = insPlant.rows[0].id;
        }
        if (!otherPlantId) {
            const insOtherPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Secondary Processing Plant B', 'PLANT-T20-02') RETURNING id;
      `);
            otherPlantId = insOtherPlant.rows[0].id;
        }
        const companyQuery = await client.query(`SELECT id FROM public.companies LIMIT 2;`);
        let companyId = companyQuery.rows[0]?.id;
        let otherCompanyId = companyQuery.rows[1]?.id;
        if (!companyId) {
            const insComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('MaintenX Sausage Foods A', 'COMP-T20-01') RETURNING id;
      `);
            companyId = insComp.rows[0].id;
        }
        if (!otherCompanyId) {
            const insOtherComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('Other Comp B', 'COMP-T20-02') RETURNING id;
      `);
            otherCompanyId = insOtherComp.rows[0].id;
        }
        // Clean up any previous test artifacts with T20 prefix
        await client.query(`DELETE FROM public.raw_material_consumption WHERE processing_order_id IN (SELECT id FROM public.production_orders WHERE order_number LIKE '%-T20-%');`);
        await client.query(`DELETE FROM public.inventory_transactions WHERE processing_order_id IN (SELECT id FROM public.production_orders WHERE order_number LIKE '%-T20-%');`);
        await client.query(`DELETE FROM public.raw_material_reservations WHERE processing_order_id IN (SELECT id FROM public.production_orders WHERE order_number LIKE '%-T20-%');`);
        await client.query(`DELETE FROM public.raw_material_allocations WHERE processing_order_id IN (SELECT id FROM public.production_orders WHERE order_number LIKE '%-T20-%');`);
        await client.query(`DELETE FROM public.inventory_lots WHERE lot_number LIKE '%-T20-%';`);
        await client.query(`DELETE FROM public.production_orders WHERE order_number LIKE '%-T20-%';`);
        await client.query(`DELETE FROM public.bom_items WHERE bom_id IN (SELECT id FROM public.boms WHERE bom_number LIKE '%-T20-%');`);
        await client.query(`DELETE FROM public.boms WHERE bom_number LIKE '%-T20-%';`);
        await client.query(`DELETE FROM public.skus WHERE sku_code LIKE '%-T20-%';`);
        // -------------------------------------------------------------
        // REQUIREMENTS 1, 2, 3: Create real test Processing Order PR-1001 & BOM
        // Product: Chicken Sausage (10,000 KG)
        // Ingredients:
        //   Chicken Meat = 7,000 KG
        //   Water        = 1,500 KG
        //   Spices       = 300 KG
        //   Salt         = 200 KG
        // -------------------------------------------------------------
        console.log("\n--- Creating Real SKUs, BOM, and Processing Order PR-1001 ---");
        const rnd = Math.floor(Math.random() * 100000);
        const skuChickenRes = await client.query(`
      INSERT INTO public.skus (tenant_id, sku_code, name, category, uom, plant_id, is_active, shelf_life_days, picking_policy)
      VALUES ($1, 'RM-CHK-T20-' || $2, 'Chicken Meat', 'RAW_MATERIAL', 'KG', $3, true, 30, 'FEFO')
      RETURNING id, sku_code, name, uom;
    `, [tenantId, rnd, plantId]);
        const skuChicken = skuChickenRes.rows[0];
        const skuWaterRes = await client.query(`
      INSERT INTO public.skus (tenant_id, sku_code, name, category, uom, plant_id, is_active, shelf_life_days, picking_policy)
      VALUES ($1, 'RM-WAT-T20-' || $2, 'Water', 'RAW_MATERIAL', 'KG', $3, true, 365, 'FIFO')
      RETURNING id, sku_code, name, uom;
    `, [tenantId, rnd, plantId]);
        const skuWater = skuWaterRes.rows[0];
        const skuSpicesRes = await client.query(`
      INSERT INTO public.skus (tenant_id, sku_code, name, category, uom, plant_id, is_active, shelf_life_days, picking_policy)
      VALUES ($1, 'RM-SPC-T20-' || $2, 'Spices', 'RAW_MATERIAL', 'KG', $3, true, 180, 'FEFO')
      RETURNING id, sku_code, name, uom;
    `, [tenantId, rnd, plantId]);
        const skuSpices = skuSpicesRes.rows[0];
        const skuSaltRes = await client.query(`
      INSERT INTO public.skus (tenant_id, sku_code, name, category, uom, plant_id, is_active, shelf_life_days, picking_policy)
      VALUES ($1, 'RM-SLT-T20-' || $2, 'Salt', 'RAW_MATERIAL', 'KG', $3, true, 730, 'FIFO')
      RETURNING id, sku_code, name, uom;
    `, [tenantId, rnd, plantId]);
        const skuSalt = skuSaltRes.rows[0];
        // Finished Product: Chicken Sausage
        const fgSausageRes = await client.query(`
      INSERT INTO public.skus (tenant_id, sku_code, name, category, uom, plant_id, is_active)
      VALUES ($1, 'FG-SAUS-T20-' || $2, 'Chicken Sausage', 'FINISHED_GOODS', 'KG', $3, true)
      RETURNING id, sku_code, name, uom;
    `, [tenantId, rnd, plantId]);
        const fgSausage = fgSausageRes.rows[0];
        // BOM: Chicken Sausage Recipe (Batch size = 10,000 KG)
        const bomRes = await client.query(`
      INSERT INTO public.boms (tenant_id, sku_id, bom_number, name, version, batch_size, status)
      VALUES ($1, $2, 'BOM-T20-' || $3, 'Chicken Sausage Formula', '1.0', 10000, 'APPROVED')
      RETURNING id, bom_number;
    `, [tenantId, fgSausage.id, rnd]);
        const bomId = bomRes.rows[0].id;
        await client.query(`
      INSERT INTO public.bom_items (bom_id, component_sku_id, component_name, quantity, uom, scrap_percentage)
      VALUES 
        ($1, $2, 'Chicken Meat', 7000, 'KG', 0),
        ($1, $3, 'Water',        1500, 'KG', 0),
        ($1, $4, 'Spices',        300, 'KG', 0),
        ($1, $5, 'Salt',          200, 'KG', 0);
    `, [bomId, skuChicken.id, skuWater.id, skuSpices.id, skuSalt.id]);
        // Processing Order PR-1001
        const orderNumber = `PR-1001-T20-${rnd}`;
        const poRes = await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, order_number, order_type, sku_id, bom_id,
        target_quantity, uom, status, planned_start, planned_end
      ) VALUES (
        $1, $2, $3, $4, 'PROCESSING', $5, $6,
        10000, 'KG', 'RELEASED', NOW(), NOW() + INTERVAL '1 day'
      ) RETURNING id, order_number, order_type, company_id, plant_id, sku_id, target_quantity, uom, status;
    `, [tenantId, companyId, plantId, orderNumber, fgSausage.id, bomId]);
        const order = poRes.rows[0];
        // Verify Requirements 1 & 2
        assert(order.order_number === orderNumber, "1-2a", "Processing Order created with correct order_number PR-1001");
        assert(order.order_type === "PROCESSING", "1-2b", "Order has order_type = PROCESSING");
        assert(String(order.company_id) === String(companyId), "1-2c", "Order has valid company_id");
        assert(String(order.plant_id) === String(plantId), "1-2d", "Order has valid plant_id");
        assert(Number(order.target_quantity) === 10000, "1-2e", "Order planned quantity is 10,000 KG");
        assert(order.uom === "KG", "1-2f", "Order UOM is KG");
        assert(order.status === "RELEASED", "1-2g", "Order status is RELEASED");
        // Verify Requirement 3: Real BOM/Recipe loaded from PostgreSQL
        const loadedIngredients = await production_service_1.productionService.getBOMIngredients(tenantId, order.id);
        assert(loadedIngredients.success === true, "3a", "BOM Ingredients loaded from REAL database");
        assert(loadedIngredients.ingredients.length === 4, "3b", "Loaded exactly 4 ingredients");
        const ingChicken = loadedIngredients.ingredients.find((i) => (i.materialName || i.componentName) === "Chicken Meat");
        const ingWater = loadedIngredients.ingredients.find((i) => (i.materialName || i.componentName) === "Water");
        const ingSpices = loadedIngredients.ingredients.find((i) => (i.materialName || i.componentName) === "Spices");
        const ingSalt = loadedIngredients.ingredients.find((i) => (i.materialName || i.componentName) === "Salt");
        if (!ingChicken || !ingWater || !ingSpices || !ingSalt)
            throw new Error("Expected all 4 BOM ingredients");
        assert(Number(ingChicken.requiredQuantity) === 7000, "3c", "Chicken Meat requirement = 7,000 KG");
        assert(Number(ingWater.requiredQuantity) === 1500, "3d", "Water requirement = 1,500 KG");
        assert(Number(ingSpices.requiredQuantity) === 300, "3e", "Spices requirement = 300 KG");
        assert(Number(ingSalt.requiredQuantity) === 200, "3f", "Salt requirement = 200 KG");
        // -------------------------------------------------------------
        // CREATE REAL INVENTORY LOTS:
        // Chicken Meat:
        //   Lot RM-001 = 4,000 KG (expires in 10 days)
        //   Lot RM-002 = 4,000 KG (expires in 20 days)
        // Water:
        //   Lot RM-003 = 2,000 KG
        // Spices:
        //   Lot RM-004 = 500 KG
        // Salt:
        //   Lot RM-005 = 300 KG
        // -------------------------------------------------------------
        console.log("\n--- Creating Real Inventory Lots in PostgreSQL ---");
        async function createInventoryLot(skuId, lotNum, qty, expDays = null, pId = plantId, cId = companyId) {
            const expInterval = expDays != null ? `${expDays} days` : null;
            const res = await client.query(`
        INSERT INTO public.inventory_lots (
          tenant_id, company_id, plant_id, sku_id, lot_number, lot_type,
          initial_quantity, current_quantity, reserved_quantity, uom, status,
          received_date, expiry_date
        ) VALUES (
          $1, $2, $3, $4, $5, 'RAW_MATERIAL',
          $6, $6, 0, 'KG', 'RELEASED',
          NOW(), CASE WHEN $7::interval IS NOT NULL THEN NOW() + $7::interval ELSE NULL END
        ) RETURNING id, lot_number, current_quantity, reserved_quantity, uom, status, expiry_date;
      `, [tenantId, cId, pId, skuId, lotNum, qty, expInterval]);
            return res.rows[0];
        }
        const lotRM001 = await createInventoryLot(skuChicken.id, `RM-001-T20-${rnd}`, 4000, 10);
        const lotRM002 = await createInventoryLot(skuChicken.id, `RM-002-T20-${rnd}`, 4000, 20);
        const lotRM003 = await createInventoryLot(skuWater.id, `RM-003-T20-${rnd}`, 2000, null);
        const lotRM004 = await createInventoryLot(skuSpices.id, `RM-004-T20-${rnd}`, 500, 60);
        const lotRM005 = await createInventoryLot(skuSalt.id, `RM-005-T20-${rnd}`, 300, null);
        // -------------------------------------------------------------
        // REQUIREMENT 4: Run Raw-Material Availability Check (Task 10)
        // -------------------------------------------------------------
        console.log("\n--- Requirement 4: Checking Raw-Material Availability ---");
        const availRes = await production_service_1.productionService.checkRawMaterialAvailability(tenantId, order.id, companyId, plantId);
        assert(availRes.overallStatus === "ALL_AVAILABLE", "4a", "Availability overall status = ALL_AVAILABLE");
        assert(availRes.materials.length === 4, "4b", "All 4 materials evaluated");
        const availChk = availRes.materials.find((m) => m.materialName === "Chicken Meat");
        const availWat = availRes.materials.find((m) => m.materialName === "Water");
        const availSpc = availRes.materials.find((m) => m.materialName === "Spices");
        const availSlt = availRes.materials.find((m) => m.materialName === "Salt");
        if (!availChk || !availWat || !availSpc || !availSlt)
            throw new Error("Expected all 4 material availability records");
        console.log("Avail Check:", availChk);
        assert(Number(availChk.requiredQuantity) === 7000 && Number(availChk.availableQuantity) === 8000 && availChk.status === "AVAILABLE", "4c", `Chicken Meat: Required = ${availChk.requiredQuantity}, Available = ${availChk.availableQuantity}, Status = ${availChk.status}`);
        assert(availWat.requiredQuantity === 1500 && availWat.availableQuantity === 2000 && availWat.status === "AVAILABLE", "4d", "Water: Required = 1,500, Available = 2,000, Status = AVAILABLE");
        assert(availSpc.requiredQuantity === 300 && availSpc.availableQuantity === 500 && availSpc.status === "AVAILABLE", "4e", "Spices: Required = 300, Available = 500, Status = AVAILABLE");
        assert(availSlt.requiredQuantity === 200 && availSlt.availableQuantity === 300 && availSlt.status === "AVAILABLE", "4f", "Salt: Required = 200, Available = 300, Status = AVAILABLE");
        // -------------------------------------------------------------
        // REQUIREMENT 5: Insufficient Material Handling
        // -------------------------------------------------------------
        console.log("\n--- Requirement 5: Insufficient Material Handling ---");
        // Temporarily reduce Spices lot to 100 KG
        await client.query(`UPDATE public.inventory_lots SET current_quantity = 100 WHERE id = $1;`, [lotRM004.id]);
        const insuffRes = await production_service_1.productionService.checkRawMaterialAvailability(tenantId, order.id, companyId, plantId);
        assert(insuffRes.overallStatus === "INSUFFICIENT_MATERIALS", "5a", "Overall status is INSUFFICIENT_MATERIALS when Spices < 300");
        const insuffSpc = insuffRes.materials.find((m) => m.materialName === "Spices");
        if (!insuffSpc)
            throw new Error("Expected Spices availability record");
        assert(insuffSpc.requiredQuantity === 300 && insuffSpc.availableQuantity === 100 && insuffSpc.status === "INSUFFICIENT", "5b", "Spices: Required = 300, Available = 100, Status = INSUFFICIENT");
        // Restore Spices back to 500 KG
        await client.query(`UPDATE public.inventory_lots SET current_quantity = 500 WHERE id = $1;`, [lotRM004.id]);
        // -------------------------------------------------------------
        // REQUIREMENT 6: Raw-Material Allocation (Task 11)
        // -------------------------------------------------------------
        console.log("\n--- Requirement 6: Raw-Material Allocation ---");
        const allocRes = await production_service_1.productionService.allocateRawMaterials(tenantId, order.id, companyId, plantId);
        assert(allocRes.overallAllocationStatus === "ALLOCATED", "6a", "Overall allocation status = ALLOCATED");
        assert(allocRes.materials.length === 4, "6b", "All 4 materials allocated");
        for (const alloc of allocRes.materials) {
            assert(alloc.allocatedQuantity <= alloc.requiredQuantity, `6c-${alloc.skuCode}`, `${alloc.materialName} allocated <= required (${alloc.allocatedQuantity} <= ${alloc.requiredQuantity})`);
            assert(alloc.status === "ALLOCATED", `6d-${alloc.skuCode}`, `${alloc.materialName} status is ALLOCATED`);
            assert(alloc.remainingQuantity === 0, `6e-${alloc.skuCode}`, `${alloc.materialName} remaining requirement = 0`);
        }
        // -------------------------------------------------------------
        // REQUIREMENT 7: Raw-Material Reservation (Task 12)
        // -------------------------------------------------------------
        console.log("\n--- Requirement 7: Raw-Material Reservation ---");
        const resvRes = await production_service_1.productionService.reserveRawMaterials(tenantId, order.id, companyId, plantId);
        assert(resvRes.overallReservationStatus === "RESERVED", "7a", "Overall reservation status = RESERVED");
        assert(resvRes.materials.length === 4, "7b", "All 4 materials reserved");
        // Physical inventory current_quantity must NOT change during reservation!
        const checkPhysRM001 = await client.query(`SELECT current_quantity, reserved_quantity FROM public.inventory_lots WHERE id = $1;`, [lotRM001.id]);
        assert(Number(checkPhysRM001.rows[0].current_quantity) === 4000, "7c", "Physical inventory lot RM-001 quantity remains strictly 4,000 KG during reservation");
        assert(Number(checkPhysRM001.rows[0].reserved_quantity) > 0, "7d", "Logical reserved_quantity updated in database");
        // -------------------------------------------------------------
        // REQUIREMENTS 8 & 9: Lot Identification & FIFO / FEFO Priority (Task 14 & 18)
        // -------------------------------------------------------------
        console.log("\n--- Requirements 8 & 9: Lot Identification and FIFO / FEFO Priority ---");
        const priorityRes = await production_service_1.productionService.getRawMaterialLotSelectionPriority(tenantId, order.id);
        assert(priorityRes.success === true, "8-9a", "Lot selection priority query succeeded");
        assert(priorityRes.materials.length === 4, "8-9b", "All 4 materials returned with priority lots");
        const chkPriority = priorityRes.materials.find((m) => m.materialName === "Chicken Meat");
        if (!chkPriority)
            throw new Error("Expected Chicken Meat priority record");
        assert(chkPriority.selectionMethod === "FEFO", "8-9c", "Chicken Meat uses FEFO priority (perishable)");
        assert(chkPriority.lots.length >= 2, "8-9d", "Chicken Meat identifies both RM-001 and RM-002 lots");
        // RM-001 expires in 10 days, RM-002 expires in 20 days -> RM-001 must be Priority 1!
        assert(chkPriority.lots[0].lotNumber === lotRM001.lot_number, "8-9e", "RM-001 (earliest expiry) is ranked Priority #1");
        assert(chkPriority.lots[0].priority === 1, "8-9f", "Priority #1 rank explicitly confirmed");
        assert(chkPriority.lots[1].lotNumber === lotRM002.lot_number, "8-9g", "RM-002 (later expiry) is ranked Priority #2");
        const watPriority = priorityRes.materials.find((m) => m.materialName === "Water");
        if (!watPriority)
            throw new Error("Expected Water priority record");
        assert(watPriority.selectionMethod === "FIFO", "8-9h", "Water uses FIFO priority");
        // -------------------------------------------------------------
        // REQUIREMENT 10: Actual Raw-Material Consumption Recording (Task 15)
        // Example:
        //   Chicken Meat RM-001 = 2,500 KG
        //   Water RM-003        = 1,400 KG
        //   Spices RM-004       = 280 KG
        //   Salt RM-005         = 190 KG
        // -------------------------------------------------------------
        console.log("\n--- Requirement 10: Recording Actual Raw-Material Consumption ---");
        const consPayload = [
            { raw_material_id: skuChicken.id, inventory_lot_id: lotRM001.id, quantity: 2500, uom: "KG" },
            { raw_material_id: skuWater.id, inventory_lot_id: lotRM003.id, quantity: 1400, uom: "KG" },
            { raw_material_id: skuSpices.id, inventory_lot_id: lotRM004.id, quantity: 280, uom: "KG" },
            { raw_material_id: skuSalt.id, inventory_lot_id: lotRM005.id, quantity: 190, uom: "KG" }
        ];
        const recordRes = await production_service_1.productionService.recordRawMaterialConsumption(tenantId, order.id, consPayload, userId, companyId, plantId);
        assert(recordRes.success === true, "10a", "Actual consumption recorded successfully");
        assert(recordRes.records.length === 4, "10b", "Exactly 4 consumption records created");
        const consChicken = recordRes.records.find((r) => r.rawMaterialId === skuChicken.id);
        const consWater = recordRes.records.find((r) => r.rawMaterialId === skuWater.id);
        const consSpices = recordRes.records.find((r) => r.rawMaterialId === skuSpices.id);
        const consSalt = recordRes.records.find((r) => r.rawMaterialId === skuSalt.id);
        assert(Number(consChicken.actualConsumedQuantity) === 2500, "10c", "Chicken Meat recorded = 2,500 KG");
        assert(Number(consWater.actualConsumedQuantity) === 1400, "10d", "Water recorded = 1,400 KG");
        assert(Number(consSpices.actualConsumedQuantity) === 280, "10e", "Spices recorded = 280 KG");
        assert(Number(consSalt.actualConsumedQuantity) === 190, "10f", "Salt recorded = 190 KG");
        // Verify inventory not deducted yet in Task 15 (Scope Guarantee)
        assert(consChicken.inventoryDeducted === false, "10g", "Consumption record has inventory_deducted = false");
        // -------------------------------------------------------------
        // REQUIREMENTS 11, 12, 13: Inventory Quantity Deduction & Transactions (Tasks 16 & 17)
        // Expected Inventory:
        //   RM-001: 4,000 → 1,500 KG
        //   RM-003: 2,000 → 600 KG
        //   RM-004: 500 → 220 KG
        //   RM-005: 300 → 110 KG
        // Exactly ONE transaction per deduction!
        // -------------------------------------------------------------
        console.log("\n--- Requirements 11, 12, 13: Inventory Deduction and Atomic Transactions ---");
        // 1. Deduct Chicken Meat
        const dedChicken = await production_service_1.productionService.deductInventoryForConsumption(tenantId, order.id, consChicken.consumptionId, { companyId, plantId, user: testUser });
        assert(dedChicken.success === true, "11a", "Chicken Meat deduction succeeded");
        assert(dedChicken.previousQuantity === 4000, "11b", "Chicken Meat previous stock = 4,000 KG");
        assert(dedChicken.remainingQuantity === 1500, "11c", "Chicken Meat remaining stock = 1,500 KG (4,000 -> 1,500 KG)");
        assert(dedChicken.lotNumber === lotRM001.lot_number, "11d", "Exact lot RM-001 deducted");
        // Verify other lot RM-002 untouched!
        const checkRM002 = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotRM002.id]);
        assert(Number(checkRM002.rows[0].current_quantity) === 4000, "11e", "Unrelated lot RM-002 remained strictly 4,000 KG (lot traceability confirmed)");
        // 2. Deduct Water
        const dedWater = await production_service_1.productionService.deductInventoryForConsumption(tenantId, order.id, consWater.consumptionId, { companyId, plantId, user: testUser });
        assert(dedWater.previousQuantity === 2000 && dedWater.remainingQuantity === 600, "11f", "Water remaining stock = 600 KG (2,000 -> 600 KG)");
        // 3. Deduct Spices
        const dedSpices = await production_service_1.productionService.deductInventoryForConsumption(tenantId, order.id, consSpices.consumptionId, { companyId, plantId, user: testUser });
        assert(dedSpices.previousQuantity === 500 && dedSpices.remainingQuantity === 220, "11g", "Spices remaining stock = 220 KG (500 -> 220 KG)");
        // 4. Deduct Salt
        const dedSalt = await production_service_1.productionService.deductInventoryForConsumption(tenantId, order.id, consSalt.consumptionId, { companyId, plantId, user: testUser });
        assert(dedSalt.previousQuantity === 300 && dedSalt.remainingQuantity === 110, "11h", "Salt remaining stock = 110 KG (300 -> 110 KG)");
        // Verify Requirement 12: Exactly one inventory transaction exists per deduction
        console.log("\n--- Requirement 12: Checking inventory_transactions ---");
        const txQuery = await client.query(`SELECT id, type, quantity, uom, lot_id, processing_order_id, actual_consumption_id, previous_quantity, remaining_quantity
       FROM public.inventory_transactions
       WHERE processing_order_id = $1
       ORDER BY created_at ASC;`, [order.id]);
        assert(txQuery.rows.length === 4, "12a", "Exactly 4 inventory transactions exist for the 4 deductions");
        const txChicken = txQuery.rows.find((t) => t.actual_consumption_id === consChicken.consumptionId);
        assert(txChicken.type === "CONSUMPTION", "12b", "Transaction type is CONSUMPTION");
        assert(Number(txChicken.quantity) === 2500, "12c", "Transaction quantity = 2,500 KG");
        assert(txChicken.lot_id === lotRM001.id, "12d", "Transaction points to lot RM-001");
        assert(Number(txChicken.previous_quantity) === 4000, "12e", "Transaction previous_quantity = 4,000 KG");
        assert(Number(txChicken.remaining_quantity) === 1500, "12f", "Transaction remaining_quantity = 1,500 KG");
        // -------------------------------------------------------------
        // REQUIREMENT 14: Negative Inventory Prevention (Task 19)
        // Chicken Meat RM-001: Available = 1,500 KG.
        // Try consumption: 2,000 KG -> ❌ Rejected!
        // -------------------------------------------------------------
        console.log("\n--- Requirement 14: Negative Inventory Prevention ---");
        // Create consumption for 2,000 KG
        const negConsRes = await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id,
        inventory_lot_id, quantity, uom, consumed_at, inventory_deducted
      ) VALUES (
        $1, $2, $3, $4, $5, $6, 2000, 'KG', NOW(), false
      ) RETURNING id;
    `, [tenantId, companyId, plantId, order.id, skuChicken.id, lotRM001.id]);
        const negConsId = negConsRes.rows[0].id;
        let negInventoryRejected = false;
        try {
            await production_service_1.productionService.deductInventoryForConsumption(tenantId, order.id, negConsId, {
                companyId,
                plantId,
                user: testUser
            });
        }
        catch (err) {
            negInventoryRejected = true;
            assert(err instanceof AppError_1.InsufficientInventoryError || err.code === "INSUFFICIENT_INVENTORY", "14a", "Throws InsufficientInventoryError for negative stock attempt");
            assert(err.availableQuantity === 1500, "14b", "Reports availableQuantity = 1,500 KG");
            assert(err.requestedQuantity === 2000, "14c", "Reports requestedQuantity = 2,000 KG");
        }
        assert(negInventoryRejected, "14d", "Consumption of 2,000 KG against 1,500 KG lot was rejected");
        // Verify stock remains exactly 1,500 KG (no partial deduction!)
        const checkNegStock = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotRM001.id]);
        assert(Number(checkNegStock.rows[0].current_quantity) === 1500, "14e", "Stock remains strictly 1,500 KG (no partial deduction)");
        // Verify NO transaction created for the rejected deduction!
        const checkNegTx = await client.query(`SELECT id FROM public.inventory_transactions WHERE actual_consumption_id = $1;`, [negConsId]);
        assert(checkNegTx.rows.length === 0, "14f", "Zero inventory transactions created for rejected deduction");
        // Clean up temporary rejected test consumption record so it doesn't pollute order state
        await client.query(`DELETE FROM public.raw_material_consumption WHERE id = $1;`, [negConsId]);
        // -------------------------------------------------------------
        // REQUIREMENT 15: Idempotency (Duplicate Deduction Request)
        // -------------------------------------------------------------
        console.log("\n--- Requirement 15: Idempotency Verification ---");
        const dupDeductRes = await production_service_1.productionService.deductInventoryForConsumption(tenantId, order.id, consChicken.consumptionId, { companyId, plantId, user: testUser });
        assert(dupDeductRes.alreadyDeducted === true, "15a", "Duplicate deduction returns alreadyDeducted = true");
        assert(dupDeductRes.remainingQuantity === 1500, "15b", "Stock remains 1,500 KG without double-deduction");
        const checkDupStock = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotRM001.id]);
        assert(Number(checkDupStock.rows[0].current_quantity) === 1500, "15c", "DB stock persists at 1,500 KG");
        const checkDupTxCount = await client.query(`SELECT count(*) FROM public.inventory_transactions WHERE actual_consumption_id = $1;`, [consChicken.consumptionId]);
        assert(Number(checkDupTxCount.rows[0].count) === 1, "15d", "Exactly ONE transaction remains (no duplicate transaction created)");
        // -------------------------------------------------------------
        // REQUIREMENT 16: Concurrency Protection
        // Lot = 1,000 KG. Request A = 700 KG, Request B = 500 KG.
        // Total consumption must never exceed 1,000 KG.
        // -------------------------------------------------------------
        console.log("\n--- Requirement 16: Concurrency Protection ---");
        const concurrentLot = await createInventoryLot(skuChicken.id, `RM-CONCUR-T20-${rnd}`, 1000);
        const concConsA = (await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id,
        inventory_lot_id, quantity, uom, consumed_at, inventory_deducted
      ) VALUES ($1, $2, $3, $4, $5, $6, 700, 'KG', NOW(), false) RETURNING id;
    `, [tenantId, companyId, plantId, order.id, skuChicken.id, concurrentLot.id])).rows[0];
        const concConsB = (await client.query(`
      INSERT INTO public.raw_material_consumption (
        tenant_id, company_id, plant_id, processing_order_id, raw_material_id,
        inventory_lot_id, quantity, uom, consumed_at, inventory_deducted
      ) VALUES ($1, $2, $3, $4, $5, $6, 500, 'KG', NOW(), false) RETURNING id;
    `, [tenantId, companyId, plantId, order.id, skuChicken.id, concurrentLot.id])).rows[0];
        const concResults = await Promise.allSettled([
            production_service_1.productionService.deductInventoryForConsumption(tenantId, order.id, concConsA.id, { companyId, plantId, user: testUser }),
            production_service_1.productionService.deductInventoryForConsumption(tenantId, order.id, concConsB.id, { companyId, plantId, user: testUser })
        ]);
        const successes = concResults.filter(r => r.status === "fulfilled");
        const failures = concResults.filter(r => r.status === "rejected");
        assert(successes.length === 1, "16a", "Exactly one concurrent deduction succeeded");
        assert(failures.length === 1, "16b", "Exactly one concurrent deduction failed with insufficient inventory");
        const checkConcLot = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [concurrentLot.id]);
        const finalConcQty = Number(checkConcLot.rows[0].current_quantity);
        assert(finalConcQty >= 0, "16c", `Inventory never becomes negative (final quantity: ${finalConcQty} KG)`);
        assert(finalConcQty === 300 || finalConcQty === 500, "16d", "Remaining quantity correctly reflects exactly one deduction");
        // Clean up temporary concurrent test rows
        await client.query(`DELETE FROM public.inventory_transactions WHERE actual_consumption_id IN ($1, $2);`, [concConsA.id, concConsB.id]);
        await client.query(`DELETE FROM public.raw_material_consumption WHERE id IN ($1, $2);`, [concConsA.id, concConsB.id]);
        await client.query(`DELETE FROM public.inventory_lots WHERE id = $1;`, [concurrentLot.id]);
        // -------------------------------------------------------------
        // REQUIREMENT 17: Company and Plant Isolation
        // -------------------------------------------------------------
        console.log("\n--- Requirement 17: Company and Plant Isolation ---");
        const otherPlantLot = await createInventoryLot(skuChicken.id, `RM-PLANTB-T20-${rnd}`, 1000, null, otherPlantId, companyId);
        let crossPlantRejected = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, order.id, {
                raw_material_id: skuChicken.id,
                inventory_lot_id: otherPlantLot.id,
                quantity: 100,
                uom: "KG"
            }, userId, companyId, plantId);
        }
        catch (err) {
            crossPlantRejected = true;
            assert(err instanceof AppError_1.ValidationError || err instanceof AppError_1.BadRequestError, "17a", "Cross-plant lot consumption rejected");
        }
        assert(crossPlantRejected, "17b", "Plant mismatch strictly rejected");
        const otherCompLot = await createInventoryLot(skuChicken.id, `RM-COMPB-T20-${rnd}`, 1000, null, plantId, otherCompanyId);
        let crossCompanyRejected = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, order.id, {
                raw_material_id: skuChicken.id,
                inventory_lot_id: otherCompLot.id,
                quantity: 100,
                uom: "KG"
            }, userId, companyId, plantId);
        }
        catch (err) {
            crossCompanyRejected = true;
            assert(err instanceof AppError_1.ValidationError || err instanceof AppError_1.BadRequestError, "17c", "Cross-company lot consumption rejected");
        }
        assert(crossCompanyRejected, "17d", "Company mismatch strictly rejected");
        // -------------------------------------------------------------
        // REQUIREMENT 18: Raw-material / Lot Relationship Mismatch
        // Raw material = Chicken Meat, selected lot belongs to Salt
        // -------------------------------------------------------------
        console.log("\n--- Requirement 18: Raw-material / Lot Relationship Mismatch ---");
        let matLotMismatch = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, order.id, {
                raw_material_id: skuChicken.id,
                inventory_lot_id: lotRM005.id, // Salt lot!
                quantity: 100,
                uom: "KG"
            }, userId, companyId, plantId);
        }
        catch (err) {
            matLotMismatch = true;
            assert(err instanceof AppError_1.ValidationError, "18a", "Throws ValidationError for material/lot mismatch");
        }
        assert(matLotMismatch, "18b", "Chicken Meat with Salt lot strictly rejected");
        // -------------------------------------------------------------
        // REQUIREMENT 19: Order Type Validation (PROCESSING vs PACKAGING)
        // -------------------------------------------------------------
        console.log("\n--- Requirement 19: Order Type Validation ---");
        const pkgOrderRes = await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, order_number, order_type, sku_id,
        target_quantity, uom, status, planned_start, planned_end
      ) VALUES (
        $1, $2, $3, 'PKG-T20-' || $4, 'PACKAGING', $5,
        10000, 'KG', 'RELEASED', NOW(), NOW() + INTERVAL '1 day'
      ) RETURNING id;
    `, [tenantId, companyId, plantId, rnd, fgSausage.id]);
        const pkgOrderId = pkgOrderRes.rows[0].id;
        let pkgRejected = false;
        try {
            await production_service_1.productionService.checkRawMaterialAvailability(tenantId, pkgOrderId);
        }
        catch (err) {
            pkgRejected = true;
            assert(err instanceof AppError_1.ValidationError || err instanceof AppError_1.BadRequestError, "19a", "PACKAGING order rejected from availability check");
        }
        assert(pkgRejected, "19b", "PACKAGING order strictly rejected from raw material flow");
        // -------------------------------------------------------------
        // REQUIREMENT 20: UOM Consistency Validation
        // -------------------------------------------------------------
        console.log("\n--- Requirement 20: UOM Consistency Validation ---");
        let invalidUomRejected = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, order.id, {
                raw_material_id: skuChicken.id,
                inventory_lot_id: lotRM001.id,
                quantity: 100,
                uom: "LITERS" // Incompatible with BOM KG
            }, userId, companyId, plantId);
        }
        catch (err) {
            invalidUomRejected = true;
            assert(err instanceof AppError_1.ValidationError, "20a", "Incompatible UOM rejected with ValidationError");
        }
        assert(invalidUomRejected, "20b", "LITERS rejected for KG material");
        // -------------------------------------------------------------
        // REQUIREMENT 23: Zero / Negative Quantity Validation
        // -------------------------------------------------------------
        console.log("\n--- Requirement 23: Zero and Negative Quantity Validation ---");
        let zeroQtyRejected = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, order.id, {
                raw_material_id: skuChicken.id,
                inventory_lot_id: lotRM001.id,
                quantity: 0,
                uom: "KG"
            }, userId, companyId, plantId);
        }
        catch (err) {
            zeroQtyRejected = true;
            assert(err instanceof AppError_1.ValidationError, "23a", "Zero quantity rejected");
        }
        assert(zeroQtyRejected, "23b", "Zero quantity consumption rejected");
        let negQtyRejected = false;
        try {
            await production_service_1.productionService.recordRawMaterialConsumption(tenantId, order.id, {
                raw_material_id: skuChicken.id,
                inventory_lot_id: lotRM001.id,
                quantity: -50,
                uom: "KG"
            }, userId, companyId, plantId);
        }
        catch (err) {
            negQtyRejected = true;
            assert(err instanceof AppError_1.ValidationError, "23c", "Negative quantity rejected");
        }
        assert(negQtyRejected, "23d", "Negative quantity consumption rejected");
        // -------------------------------------------------------------
        // REQUIREMENTS 21, 24, 25: Database Persistence & Re-fetch Verification
        // -------------------------------------------------------------
        console.log("\n--- Requirements 21, 24, 25: Database Persistence and Verification ---");
        const finalStockRM001 = (await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotRM001.id])).rows[0].current_quantity;
        const finalStockRM003 = (await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotRM003.id])).rows[0].current_quantity;
        const finalStockRM004 = (await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotRM004.id])).rows[0].current_quantity;
        const finalStockRM005 = (await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotRM005.id])).rows[0].current_quantity;
        assert(Number(finalStockRM001) === 1500, "21a", "Persisted Chicken Meat RM-001 = 1,500 KG");
        assert(Number(finalStockRM003) === 600, "21b", "Persisted Water RM-003 = 600 KG");
        assert(Number(finalStockRM004) === 220, "21c", "Persisted Spices RM-004 = 220 KG");
        assert(Number(finalStockRM005) === 110, "21d", "Persisted Salt RM-005 = 110 KG");
        // Re-fetch consumption API summary
        const consumptionsSummary = await production_service_1.productionService.getRawMaterialConsumption(tenantId, order.id);
        assert(consumptionsSummary.success === true, "24a", "Re-fetched consumptions summary successfully");
        assert(consumptionsSummary.consumptions.length === 4, "24b", "Re-fetched 4 consumptions from database");
        assert(consumptionsSummary.consumptions.every((c) => c.inventoryDeducted === true), "24c", "All 4 consumptions persist as inventory_deducted = true");
        // Re-fetch transactions API
        const txSummary = await production_service_1.productionService.getInventoryTransactionsForOrder(tenantId, order.id);
        assert(txSummary.success === true, "24d", "Re-fetched inventory transactions successfully");
        assert(txSummary.transactions.length === 4, "24e", "Re-fetched 4 transactions from database");
        // -------------------------------------------------------------
        // REQUIREMENT 26: Audit & User Information Verification
        // -------------------------------------------------------------
        console.log("\n--- Requirement 26: Audit and User Information Verification ---");
        const auditTx = (await client.query(`
      SELECT performed_by, company_id, plant_id, created_at, updated_at
      FROM public.inventory_transactions
      WHERE processing_order_id = $1 LIMIT 1;
    `, [order.id])).rows[0];
        assert(auditTx.performed_by === userId, "26a", "Transaction has performed_by = test user ID");
        assert(auditTx.company_id === companyId, "26b", "Transaction has company_id");
        assert(auditTx.plant_id === plantId, "26c", "Transaction has plant_id");
        assert(auditTx.created_at != null, "26d", "Transaction has timestamp");
        console.log("\n================================================================================");
        console.log(`   ALL DEVELOPER 1 TASK 20 TESTS PASSED! (${passedTests}/${totalTests} assertions passed)   `);
        console.log("================================================================================");
        return {
            passedTests,
            totalTests,
            orderNumber,
            beforeAfter: {
                chickenMeat: { lot: lotRM001.lot_number, before: 4000, consumed: 2500, after: Number(finalStockRM001) },
                water: { lot: lotRM003.lot_number, before: 2000, consumed: 1400, after: Number(finalStockRM003) },
                spices: { lot: lotRM004.lot_number, before: 500, consumed: 280, after: Number(finalStockRM004) },
                salt: { lot: lotRM005.lot_number, before: 300, consumed: 190, after: Number(finalStockRM005) },
            }
        };
    }
    finally {
        client.release();
    }
}
runTask20IntegrationTests()
    .then((res) => {
    console.log("\nTask 20 Integration completed successfully!");
    console.log(JSON.stringify(res, null, 2));
    process.exit(0);
})
    .catch((err) => {
    console.error("\nTask 20 Integration test failed with error:", err);
    process.exit(1);
});
