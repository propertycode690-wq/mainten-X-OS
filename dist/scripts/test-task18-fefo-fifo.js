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
async function runTask18Tests() {
    console.log("=== STARTING TASK 18: FIFO / FEFO RAW-MATERIAL LOT SELECTION TESTS ===");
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
        // Setup Plants & Companies
        const plantQuery = await client.query(`SELECT id FROM public.plants WHERE tenant_id = $1 LIMIT 2;`, [tenantId]);
        let plantId = plantQuery.rows[0]?.id;
        let otherPlantId = plantQuery.rows[1]?.id;
        if (!plantId) {
            const insPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Main Processing Plant', 'PLANT-T18-01') RETURNING id;
      `);
            plantId = insPlant.rows[0].id;
        }
        if (!otherPlantId) {
            const insOtherPlant = await client.query(`
        INSERT INTO public.plants (tenant_id, name, code)
        VALUES ('${tenantId}', 'Secondary Plant', 'PLANT-T18-02') RETURNING id;
      `);
            otherPlantId = insOtherPlant.rows[0].id;
        }
        const compQuery = await client.query(`SELECT id FROM public.companies LIMIT 2;`);
        let companyId = compQuery.rows[0]?.id;
        let otherCompanyId = compQuery.rows[1]?.id;
        if (!companyId) {
            const insComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('Main Meat Co', 'COMP-T18-01') RETURNING id;
      `);
            companyId = insComp.rows[0].id;
        }
        if (!otherCompanyId) {
            const insOtherComp = await client.query(`
        INSERT INTO public.companies (name, code)
        VALUES ('Other Meat Co', 'COMP-T18-02') RETURNING id;
      `);
            otherCompanyId = insOtherComp.rows[0].id;
        }
        // Ensure database columns
        await client.query(`
      ALTER TABLE public.inventory_lots
        ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS received_date TIMESTAMP WITH TIME ZONE;

      ALTER TABLE public.skus
        ADD COLUMN IF NOT EXISTS picking_policy VARCHAR(50);
    `);
        // Clean up test fixtures for T18
        await client.query(`DELETE FROM public.inventory_lots WHERE tenant_id = '${tenantId}' AND lot_number LIKE '%-T18-%';`);
        await client.query(`DELETE FROM public.production_orders WHERE tenant_id = '${tenantId}' AND (order_number LIKE 'PR-T18-%' OR order_number LIKE 'PKG-T18-%');`);
        await client.query(`DELETE FROM public.bom_items WHERE bom_id IN (SELECT id FROM public.boms WHERE tenant_id = '${tenantId}' AND bom_number LIKE 'BOM-T18-%');`);
        await client.query(`DELETE FROM public.boms WHERE tenant_id = '${tenantId}' AND bom_number LIKE 'BOM-T18-%';`);
        await client.query(`DELETE FROM public.skus WHERE tenant_id = '${tenantId}' AND sku_code LIKE '%-T18-%';`);
        // Setup SKUs
        // Raw Material 1: Chicken Meat (perishable with shelf life -> default FEFO)
        const rmChicken = (await client.query(`
      INSERT INTO public.skus (tenant_id, plant_id, sku_code, name, category, uom, shelf_life_days)
      VALUES ('${tenantId}', '${plantId}', 'RM-T18-CHICKEN', 'Raw Chicken Meat', 'RAW_MATERIAL', 'KG', 30)
      RETURNING id, name, sku_code;
    `)).rows[0];
        // Raw Material 2: Pure Sea Salt (non-perishable, no shelf life, explicit FIFO)
        const rmSalt = (await client.query(`
      INSERT INTO public.skus (tenant_id, plant_id, sku_code, name, category, uom, shelf_life_days, picking_policy)
      VALUES ('${tenantId}', '${plantId}', 'RM-T18-SALT', 'Pure Sea Salt', 'RAW_MATERIAL', 'KG', NULL, 'FIFO')
      RETURNING id, name, sku_code;
    `)).rows[0];
        // Finished Goods SKU
        const fgSausage = (await client.query(`
      INSERT INTO public.skus (tenant_id, plant_id, sku_code, name, category, uom)
      VALUES ('${tenantId}', '${plantId}', 'FG-T18-SAUSAGE', 'Chicken Sausage Bulk', 'FINISHED_GOODS', 'KG')
      RETURNING id, name, sku_code;
    `)).rows[0];
        // Setup BOM
        const bom = (await client.query(`
      INSERT INTO public.boms (tenant_id, sku_id, bom_number, name, batch_size, status)
      VALUES ('${tenantId}', '${fgSausage.id}', 'BOM-T18-001', 'Chicken Sausage Recipe', 10000, 'ACTIVE')
      RETURNING id;
    `)).rows[0];
        await client.query(`
      INSERT INTO public.bom_items (bom_id, component_sku_id, component_name, sku_code, quantity, uom)
      VALUES 
        ('${bom.id}', '${rmChicken.id}', 'Raw Chicken Meat', 'RM-T18-CHICKEN', 7000, 'KG'),
        ('${bom.id}', '${rmSalt.id}', 'Pure Sea Salt', 'RM-T18-SALT', 200, 'KG');
    `);
        // Setup Orders: 1 PROCESSING, 1 PACKAGING
        const prOrder = (await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, sku_id, bom_id, order_number, order_type,
        target_quantity, uom, planned_start, planned_end, status
      )
      VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${fgSausage.id}', '${bom.id}', 'PR-T18-1001', 'PROCESSING',
        10000, 'KG', NOW(), NOW() + INTERVAL '1 day', 'RELEASED'
      ) RETURNING id, order_number;
    `)).rows[0];
        const pkgOrder = (await client.query(`
      INSERT INTO public.production_orders (
        tenant_id, company_id, plant_id, sku_id, bom_id, order_number, order_type,
        target_quantity, uom, planned_start, planned_end, status
      )
      VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${fgSausage.id}', '${bom.id}', 'PKG-T18-2001', 'PACKAGING',
        10000, 'KG', NOW(), NOW() + INTERVAL '1 day', 'RELEASED'
      ) RETURNING id, order_number;
    `)).rows[0];
        // Record initial inventory counts, consumption count, and transaction count
        const initialLotCount = Number((await client.query(`SELECT COUNT(*) FROM public.inventory_lots WHERE tenant_id = $1;`, [tenantId])).rows[0].count);
        const initialConsCount = Number((await client.query(`SELECT COUNT(*) FROM public.raw_material_consumption WHERE tenant_id = $1;`, [tenantId])).rows[0].count);
        const initialTxCount = Number((await client.query(`SELECT COUNT(*) FROM public.inventory_transactions WHERE tenant_id = $1;`, [tenantId])).rows[0].count);
        // ==========================================
        // SETUP FEFO TEST LOTS (Chicken Meat):
        // Lot A: RM-001, Received: 2026-09-01, Expiry: 2026-09-20, Qty: 2,000 KG
        // Lot B: RM-002, Received: 2026-09-05, Expiry: 2026-09-15, Qty: 3,000 KG (Expires FIRST!)
        // Lot C: RM-003, Received: 2026-09-10, Expiry: 2026-09-30, Qty: 4,000 KG
        // Lot D: RM-004, Received: 2026-08-15, Expiry: NULL,       Qty: 1,000 KG (No expiry -> must NOT outrank valid earlier expiry lots)
        // ==========================================
        const lotA = (await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${rmChicken.id}', 'LOT-T18-CHICK-A', 'RAW_MATERIAL',
        2000, 2000, 0, 'KG', 'RELEASED', NOW() - INTERVAL '20 days', NOW() + INTERVAL '10 days'
      ) RETURNING id, lot_number;
    `)).rows[0];
        const lotB = (await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${rmChicken.id}', 'LOT-T18-CHICK-B', 'RAW_MATERIAL',
        3000, 3000, 0, 'KG', 'RELEASED', NOW() - INTERVAL '15 days', NOW() + INTERVAL '5 days'
      ) RETURNING id, lot_number;
    `)).rows[0];
        const lotC = (await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${rmChicken.id}', 'LOT-T18-CHICK-C', 'RAW_MATERIAL',
        4000, 4000, 0, 'KG', 'RELEASED', NOW() - INTERVAL '10 days', NOW() + INTERVAL '20 days'
      ) RETURNING id, lot_number;
    `)).rows[0];
        const lotD = (await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${rmChicken.id}', 'LOT-T18-CHICK-D-NOEXP', 'RAW_MATERIAL',
        1000, 1000, 0, 'KG', 'RELEASED', NOW() - INTERVAL '30 days', NULL
      ) RETURNING id, lot_number;
    `)).rows[0];
        // ==========================================
        // EXCLUSION TEST LOTS (Should be excluded):
        // Zero quantity, Negative quantity, Quarantined status, Expired date, Other plant, Other company
        // ==========================================
        // Zero quantity
        await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${rmChicken.id}', 'LOT-T18-ZERO-QTY', 'RAW_MATERIAL',
        500, 0, 0, 'KG', 'RELEASED', NOW() - INTERVAL '20 days', NOW() + INTERVAL '15 days'
      );
    `);
        // Quarantined / Blocked status
        await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${rmChicken.id}', 'LOT-T18-QUARANTINED', 'RAW_MATERIAL',
        500, 500, 0, 'KG', 'QUARANTINED', NOW() - INTERVAL '20 days', NOW() + INTERVAL '15 days'
      );
    `);
        // Expired lot (past expiry)
        await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${rmChicken.id}', 'LOT-T18-ALREADY-EXPIRED', 'RAW_MATERIAL',
        500, 500, 0, 'KG', 'RELEASED', NOW() - INTERVAL '40 days', NOW() - INTERVAL '5 days'
      );
    `);
        // Other Plant lot
        await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${companyId}', '${otherPlantId}', '${rmChicken.id}', 'LOT-T18-OTHER-PLANT', 'RAW_MATERIAL',
        1500, 1500, 0, 'KG', 'RELEASED', NOW() - INTERVAL '20 days', NOW() + INTERVAL '15 days'
      );
    `);
        // Other Company lot
        await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${otherCompanyId}', '${plantId}', '${rmChicken.id}', 'LOT-T18-OTHER-COMP', 'RAW_MATERIAL',
        1500, 1500, 0, 'KG', 'RELEASED', NOW() - INTERVAL '20 days', NOW() + INTERVAL '15 days'
      );
    `);
        // ==========================================
        // SETUP FIFO TEST LOTS (Salt - non-perishable):
        // Salt Lot 1: Received 15 days ago, Qty: 500 KG
        // Salt Lot 2: Received 10 days ago, Qty: 800 KG
        // Salt Lot 3: Received 5 days ago, Qty: 1200 KG
        // ==========================================
        const saltLot1 = (await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${rmSalt.id}', 'LOT-T18-SALT-01', 'RAW_MATERIAL',
        500, 500, 0, 'KG', 'RELEASED', NOW() - INTERVAL '15 days', NULL
      ) RETURNING id, lot_number;
    `)).rows[0];
        const saltLot2 = (await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${rmSalt.id}', 'LOT-T18-SALT-02', 'RAW_MATERIAL',
        800, 800, 0, 'KG', 'RELEASED', NOW() - INTERVAL '10 days', NULL
      ) RETURNING id, lot_number;
    `)).rows[0];
        const saltLot3 = (await client.query(`
      INSERT INTO public.inventory_lots (
        tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
        reserved_quantity, uom, status, received_date, expiry_date
      ) VALUES (
        '${tenantId}', '${companyId}', '${plantId}', '${rmSalt.id}', 'LOT-T18-SALT-03', 'RAW_MATERIAL',
        1200, 1200, 0, 'KG', 'RELEASED', NOW() - INTERVAL '5 days', NULL
      ) RETURNING id, lot_number;
    `)).rows[0];
        console.log("-> Test environment initialized with clean DB fixtures.");
        // ==========================================
        // TEST 1: Multiple lots with different expiry dates -> FEFO orders earliest expiry first
        // ==========================================
        console.log("\n--- Testing FEFO Priority Ordering ---");
        const fefoRes = await production_service_1.productionService.getRawMaterialLotSelectionPriority(tenantId, prOrder.id, rmChicken.id, { companyId, plantId });
        console.log("Returned lots:", fefoRes.lots.map((l) => ({ lotNumber: l.lotNumber, expiryDate: l.expiryDate, qty: l.availableQuantity })));
        assert(fefoRes.selectionMethod === "FEFO", 1, "Selection method resolved to FEFO for perishable Chicken Meat");
        assert(fefoRes.lots.length === 4, 1, "Exactly 4 eligible lots returned (zero, quarantined, expired, plant/company mismatched excluded)");
        // Lot B (expiry 2026-09-15) must be Priority 1!
        assert(fefoRes.lots[0].lotNumber === "LOT-T18-CHICK-B", 1, "Lot B (expiry 2026-09-15) is Priority 1");
        assert(fefoRes.lots[0].priority === 1, 1, "Priority is explicitly 1");
        assert(Number(fefoRes.lots[0].availableQuantity) === 3000, 1, "Available quantity matches 3,000 KG");
        // Lot A (expiry 2026-09-20) must be Priority 2!
        assert(fefoRes.lots[1].lotNumber === "LOT-T18-CHICK-A", 1, "Lot A (expiry 2026-09-20) is Priority 2");
        assert(fefoRes.lots[1].priority === 2, 1, "Priority is explicitly 2");
        // Lot C (expiry 2026-09-30) must be Priority 3!
        assert(fefoRes.lots[2].lotNumber === "LOT-T18-CHICK-C", 1, "Lot C (expiry 2026-09-30) is Priority 3");
        assert(fefoRes.lots[2].priority === 3, 1, "Priority is explicitly 3");
        // ==========================================
        // TEST 2: Multiple lots without applicable expiry -> FIFO orders earliest received first
        // ==========================================
        console.log("\n--- Testing FIFO Priority Ordering ---");
        const fifoRes = await production_service_1.productionService.getRawMaterialLotSelectionPriority(tenantId, prOrder.id, rmSalt.id, { companyId, plantId });
        assert(fifoRes.selectionMethod === "FIFO", 2, "Selection method resolved to FIFO for Salt");
        assert(fifoRes.lots.length === 3, 2, "Returned 3 lots for Salt");
        assert(fifoRes.lots[0].lotNumber === "LOT-T18-SALT-01", 2, "Salt Lot 1 (received 2026-09-01) is Priority 1");
        assert(fifoRes.lots[0].priority === 1, 2, "Priority is explicitly 1");
        assert(fifoRes.lots[1].lotNumber === "LOT-T18-SALT-02", 2, "Salt Lot 2 (received 2026-09-08) is Priority 2");
        assert(fifoRes.lots[1].priority === 2, 2, "Priority is explicitly 2");
        assert(fifoRes.lots[2].lotNumber === "LOT-T18-SALT-03", 2, "Salt Lot 3 (received 2026-09-15) is Priority 3");
        assert(fifoRes.lots[2].priority === 3, 2, "Priority is explicitly 3");
        // ==========================================
        // TEST 3: Earlier received lot but later expiry -> FEFO must prioritize earlier expiry
        // Lot A was received on 2026-09-01, Lot B received on 2026-09-05.
        // In FEFO, Lot B (expiry Sep 15) must outrank Lot A (expiry Sep 20).
        // ==========================================
        const lotBIndex = fefoRes.lots.findIndex((l) => l.lotNumber === "LOT-T18-CHICK-B");
        const lotAIndex = fefoRes.lots.findIndex((l) => l.lotNumber === "LOT-T18-CHICK-A");
        assert(lotBIndex < lotAIndex, 3, "Lot B (later received, earlier expiry) outranks Lot A (earlier received, later expiry)");
        // ==========================================
        // TEST 4: Earlier received lot with no expiry -> does not incorrectly outrank valid FEFO lots
        // Lot D was received on 2026-08-15 (earliest of all), but has NO expiry date.
        // It must come AFTER all lots with valid expiry dates!
        // ==========================================
        const lotDIndex = fefoRes.lots.findIndex((l) => l.lotNumber === "LOT-T18-CHICK-D-NOEXP");
        assert(lotDIndex === 3, 4, "Lot D with no expiry date ranked last among active lots (#4), after all valid expiry lots");
        // ==========================================
        // TEST 5: Zero-quantity lot -> excluded
        // ==========================================
        const hasZeroQty = fefoRes.lots.some((l) => l.lotNumber === "LOT-T18-ZERO-QTY");
        assert(!hasZeroQty, 5, "Zero-quantity lot is completely excluded");
        // ==========================================
        // TEST 6: Negative-quantity lot -> excluded / rejected by DB constraint
        // ==========================================
        let preventedByDb = false;
        try {
            await client.query(`
        INSERT INTO public.inventory_lots (
          tenant_id, company_id, plant_id, sku_id, lot_number, lot_type, initial_quantity, current_quantity,
          reserved_quantity, uom, status, received_date, expiry_date
        ) VALUES (
          '${tenantId}', '${companyId}', '${plantId}', '${rmChicken.id}', 'LOT-T18-NEGATIVE-QTY', 'RAW_MATERIAL',
          100, -50, 0, 'KG', 'RELEASED', '2026-09-01T10:00:00Z', '2026-09-12T10:00:00Z'
        );
      `);
        }
        catch (err) {
            if (err.constraint === "inventory_lots_current_quantity_check" || err.code === "23514") {
                preventedByDb = true;
            }
        }
        if (preventedByDb) {
            assert(true, 6, "Negative-quantity lot is completely prevented and excluded by database check constraint");
        }
        else {
            const checkNegRes = await production_service_1.productionService.getRawMaterialLotSelectionPriority(tenantId, prOrder.id, rmChicken.id);
            const hasNegQty = checkNegRes.lots.some((l) => l.lotNumber === "LOT-T18-NEGATIVE-QTY");
            assert(!hasNegQty, 6, "Negative-quantity lot is completely excluded");
        }
        // ==========================================
        // TEST 7: Invalid/ineligible lot status -> excluded according to existing rules
        // (QUARANTINED and EXPIRED lots must be excluded)
        // ==========================================
        const hasQuarantined = fefoRes.lots.some((l) => l.lotNumber === "LOT-T18-QUARANTINED");
        assert(!hasQuarantined, 7, "QUARANTINED lot is completely excluded");
        const hasExpired = fefoRes.lots.some((l) => l.lotNumber === "LOT-T18-ALREADY-EXPIRED");
        assert(!hasExpired, 7, "Already expired lot is completely excluded");
        // ==========================================
        // TEST 8: Company mismatch -> rejected/excluded
        // ==========================================
        const hasOtherCompany = fefoRes.lots.some((l) => l.lotNumber === "LOT-T18-OTHER-COMP");
        assert(!hasOtherCompany, 8, "Lot belonging to another company is completely excluded");
        let caughtCompanyMismatch = false;
        try {
            await production_service_1.productionService.getRawMaterialLotSelectionPriority(tenantId, prOrder.id, rmChicken.id, {
                companyId: otherCompanyId,
                plantId
            });
        }
        catch (err) {
            caughtCompanyMismatch = true;
            assert(err instanceof AppError_1.BadRequestError || err instanceof AppError_1.ValidationError, 8, "Order with mismatched company rejected");
        }
        assert(caughtCompanyMismatch, 8, "Request with mismatched company rejected");
        // ==========================================
        // TEST 9: Plant mismatch -> rejected/excluded
        // ==========================================
        const hasOtherPlant = fefoRes.lots.some((l) => l.lotNumber === "LOT-T18-OTHER-PLANT");
        assert(!hasOtherPlant, 9, "Lot belonging to another plant is completely excluded");
        let caughtPlantMismatch = false;
        try {
            await production_service_1.productionService.getRawMaterialLotSelectionPriority(tenantId, prOrder.id, rmChicken.id, {
                companyId,
                plantId: otherPlantId
            });
        }
        catch (err) {
            caughtPlantMismatch = true;
            assert(err instanceof AppError_1.BadRequestError || err instanceof AppError_1.ValidationError, 9, "Order with mismatched plant rejected");
        }
        assert(caughtPlantMismatch, 9, "Request with mismatched plant rejected");
        // ==========================================
        // TEST 10: Wrong raw material lot -> rejected/excluded
        // ==========================================
        // Salt lots must NOT appear in Chicken selection
        const chickenHasSalt = fefoRes.lots.some((l) => l.lotNumber.includes("SALT"));
        assert(!chickenHasSalt, 10, "Unrelated raw material lots are not returned for Chicken Meat");
        // Requesting a material not in the BOM
        let caughtUnrelatedMat = false;
        try {
            await production_service_1.productionService.getRawMaterialLotSelectionPriority(tenantId, prOrder.id, "00000000-0000-0000-0000-000000000000");
        }
        catch (err) {
            caughtUnrelatedMat = true;
            assert(err instanceof AppError_1.ValidationError, 10, "Material not in BOM rejected with ValidationError");
        }
        assert(caughtUnrelatedMat, 10, "Unrelated material rejected");
        // ==========================================
        // TEST 11: PACKAGING order -> rejected
        // ==========================================
        let caughtPackaging = false;
        try {
            await production_service_1.productionService.getRawMaterialLotSelectionPriority(tenantId, pkgOrder.id, rmChicken.id);
        }
        catch (err) {
            caughtPackaging = true;
            assert(err instanceof AppError_1.BadRequestError || err instanceof AppError_1.ValidationError, 11, "PACKAGING order rejected with BadRequestError/ValidationError");
        }
        assert(caughtPackaging, 11, "PACKAGING order rejected from raw-material lot selection");
        // ==========================================
        // TEST 12: Correct priority is returned consistently
        // ==========================================
        assert(fefoRes.lots[0].priority === 1, 12, "Priority #1 is sequential");
        assert(fefoRes.lots[1].priority === 2, 12, "Priority #2 is sequential");
        assert(fefoRes.lots[2].priority === 3, 12, "Priority #3 is sequential");
        assert(fefoRes.lots[3].priority === 4, 12, "Priority #4 is sequential");
        // ==========================================
        // TEST 13: Refresh returns the same correct ordering from the database
        // ==========================================
        const refreshRes = await production_service_1.productionService.getRawMaterialLotSelectionPriority(tenantId, prOrder.id, rmChicken.id, { companyId, plantId });
        assert(refreshRes.lots[0].lotNumber === fefoRes.lots[0].lotNumber, 13, "Priority ordering is deterministic and identical across repeated queries");
        assert(refreshRes.lots[1].lotNumber === fefoRes.lots[1].lotNumber, 13, "Priority ordering matches exactly on refresh");
        // ==========================================
        // TEST 14: Inventory quantity remains unchanged
        // ==========================================
        const lotACheck = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotA.id]);
        const lotBCheck = await client.query(`SELECT current_quantity FROM public.inventory_lots WHERE id = $1;`, [lotB.id]);
        assert(Number(lotACheck.rows[0].current_quantity) === 2000, 14, "Lot A quantity remains strictly 2,000 KG");
        assert(Number(lotBCheck.rows[0].current_quantity) === 3000, 14, "Lot B quantity remains strictly 3,000 KG");
        // ==========================================
        // TEST 15: No actual consumption is created
        // ==========================================
        const finalConsCount = Number((await client.query(`SELECT COUNT(*) FROM public.raw_material_consumption WHERE tenant_id = $1;`, [tenantId])).rows[0].count);
        assert(finalConsCount === initialConsCount, 15, "Zero actual consumption records created during lot selection");
        // ==========================================
        // TEST 16: No inventory_transactions are created
        // ==========================================
        const finalTxCount = Number((await client.query(`SELECT COUNT(*) FROM public.inventory_transactions WHERE tenant_id = $1;`, [tenantId])).rows[0].count);
        assert(finalTxCount === initialTxCount, 16, "Zero inventory_transactions created during lot selection");
        // ==========================================
        // TEST 17: Existing Task 10–17 functionality continues working
        // (BOM, allocations, reservations, consumption, deduction, transactions)
        // ==========================================
        console.log("\n--- Testing Task 10-17 Integration ---");
        const testCons = await production_service_1.productionService.recordRawMaterialConsumption(tenantId, prOrder.id, {
            raw_material_id: rmChicken.id,
            inventory_lot_id: lotB.id, // Choose Priority #1 lot
            quantity: 500,
            uom: "KG",
            company_id: companyId,
            plant_id: plantId
        });
        assert(testCons.record != null, 17, "Task 15 consumption recorded successfully using Priority #1 lot");
        const deductRes = await production_service_1.productionService.deductInventoryForConsumption(tenantId, prOrder.id, testCons.record.id, {
            companyId,
            plantId
        });
        assert(deductRes.inventoryDeducted === true, 17, "Task 16 deduction succeeded");
        assert(deductRes.transaction != null, 17, "Task 17 inventory transaction created");
        assert(deductRes.transaction.transactionType === "CONSUMPTION", 17, "Transaction type is CONSUMPTION");
        console.log("\n==========================================================");
        console.log(`ALL 17 TESTS PASSED! (${passedTests}/${totalTests} checks passed)`);
        console.log("==========================================================");
    }
    finally {
        if (client) {
            client.release();
        }
    }
}
runTask18Tests()
    .then(() => {
    console.log("Task 18 test run completed successfully.");
    process.exit(0);
})
    .catch((err) => {
    console.error("Task 18 test run failed with error:", err);
    process.exit(1);
});
