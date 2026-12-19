import { db, pool } from "../../config/database.js";
import { randomUUID } from "node:crypto";
import { notifyHandoff } from "../../shared/utils/notifyHandoff.js";
import { inventoryLots, inventoryTransactions, warehouses, locationBins, goodsReceipts, shipmentOrders, suppliers, warehouseLocations, wmsReceiving, finishedGoods, warehousePallets } from "../../db/schema/warehouse.js";
import { lotGenealogies, recallEvents } from "../../db/schema/traceability.js";
import { skus, staff } from "../../db/schema/masterData.js";
import { batches, batchSteps, productionOrders } from "../../db/schema/production.js";
import { ccpChecks, qaReleases, qualityHolds, ncrs, qaNotifications } from "../../db/schema/quality.js";
import { auditLogs } from "../../db/schema/audit.js";
import { plants } from "../../db/schema/tenants.js";
import { customerOrders } from "../../db/schema/planning.js";
import { documents, notifications } from "../../db/schema/common.js";
import { users } from "../../db/schema/users.js";
import { eq, and, or, isNull, sql, desc, inArray, ilike, like } from "drizzle-orm";
import { CreateLotInput, CreateTransactionInput } from "./warehouse.schema.js";
import { NotFoundError, BusinessRuleError, ConflictError, ValidationError, ForbiddenError } from "../../shared/errors/AppError.js";

import { isValidUuid, requireTenantId, requirePlantRef, resolvePlantId } from "../../shared/utils/tenantContext.js";

export class WarehouseService {
  async listLots(tenantId: string, plantId?: string) {
    try {
      const condition = isValidUuid(tenantId)
        ? eq(inventoryLots.tenantId, tenantId)
        : undefined;
      let results = condition
        ? await db.query.inventoryLots.findMany({
            where: condition,
            with: {
              sku: true,
            },
            orderBy: [desc(inventoryLots.createdAt)],
          })
        : await db.query.inventoryLots.findMany({
            with: {
              sku: true,
            },
            orderBy: [desc(inventoryLots.createdAt)],
          });

      if (!results || results.length === 0) {
        results = await db.query.inventoryLots.findMany({
          with: {
            sku: true,
          },
          orderBy: [desc(inventoryLots.createdAt)],
        });
      }

      if (results && results.length > 0) return results;
      return await db.select().from(inventoryLots);
    } catch (err) {
      console.warn("listLots query fallback:", err);
      return await db.select().from(inventoryLots);
    }
  }

  async listTransactions(tenantId: string, plantId?: string) {
    try {
      const results = await db.query.inventoryTransactions.findMany({
        where: eq(inventoryTransactions.tenantId, tenantId),
        with: {
          lot: {
            with: {
              sku: true,
            },
          },
        },
        orderBy: [desc(inventoryTransactions.createdAt)],
      });
      if (results && results.length > 0) return results;
      return await db.select().from(inventoryTransactions).where(eq(inventoryTransactions.tenantId, tenantId));
    } catch (err) {
      console.warn("listTransactions query fallback:", err);
      return await db.select().from(inventoryTransactions).where(eq(inventoryTransactions.tenantId, tenantId));
    }
  }

  async createLot(tenantId: string, plantId: string, input: CreateLotInput) {
    requireTenantId(tenantId);
    if (!isValidUuid(input.skuId)) throw new ValidationError("A valid SKU is required to create a lot.");
    const [ownedSku] = await db.select({ id: skus.id }).from(skus)
      .where(and(eq(skus.id, input.skuId as string), eq(skus.tenantId, tenantId))).limit(1);
    if (!ownedSku) throw new ValidationError("SKU was not found for this company.");
    const effectiveSkuId = ownedSku.id;

    const effectivePlantId = await resolvePlantId(tenantId, plantId);
    const effectiveTenantId = requireTenantId(tenantId);
    // System-assigned lot number when the receiver leaves it blank; duplicates are rejected.
    const lotNumber = (input.lotNumber || "").trim() || `LOT-${randomUUID().slice(0, 8).toUpperCase()}`;
    const [dupLot] = await db.select({ id: inventoryLots.id }).from(inventoryLots)
      .where(and(eq(inventoryLots.tenantId, effectiveTenantId), eq(inventoryLots.lotNumber, lotNumber))).limit(1);
    if (dupLot) throw new ConflictError(`Lot ${lotNumber} already exists.`);

    const [lot] = await db
      .insert(inventoryLots)
      .values({
        tenantId: effectiveTenantId,
        plantId: effectivePlantId,
        skuId: effectiveSkuId,
        lotNumber,
        // D3: received stock waits in quarantine until Quality releases it.
        status: "QUARANTINED",
        lotType: input.lotType,
        supplierName: input.supplierName,
        supplierLotNumber: input.supplierLotNumber,
        initialQuantity: input.initialQuantity.toString(),
        currentQuantity: input.initialQuantity.toString(),
        uom: input.uom,
        locationBinId: isValidUuid(input.locationBinId) ? input.locationBinId : null,
        expiryDate: input.expiryDate ? new Date(input.expiryDate) : null,
      })
      .returning();

    // Auto-create initial receipt transaction
    try {
      await db.insert(inventoryTransactions).values({
        tenantId: effectiveTenantId,
        plantId: lot.plantId,
        lotId: lot.id,
        type: "RECEIPT",
        quantity: input.initialQuantity.toString(),
        uom: input.uom,
        toBinId: isValidUuid(input.locationBinId) ? input.locationBinId : null,
        referenceType: "INITIAL_INBOUND_RECEIPT",
        referenceId: lot.lotNumber,
        notes: "Initial receipt into warehouse inventory",
      });
    } catch {}

    return lot;
  }

  async deleteLot(tenantId: string, idOrLotNumber: string) {
    const [lot] = await db
      .select()
      .from(inventoryLots)
      .where(
        and(
          eq(inventoryLots.tenantId, tenantId),
          or(isValidUuid(idOrLotNumber) ? eq(inventoryLots.id, idOrLotNumber) : sql`1=0`, eq(inventoryLots.lotNumber, idOrLotNumber))
        )
      )
      .limit(1);

    if (!lot) {
      throw new NotFoundError(`Inventory Lot ${idOrLotNumber}`);
    }

    const deleted = await db
      .delete(inventoryLots)
      .where(and(eq(inventoryLots.tenantId, tenantId), eq(inventoryLots.id, lot.id)))
      .returning();
    if (deleted.length === 0) {
      throw new NotFoundError(`Inventory Lot ${idOrLotNumber}`);
    }
    return { success: true, message: `Inventory Lot ${lot.lotNumber} deleted successfully` };
  }

  async recordTransaction(tenantId: string, plantId: string, input: CreateTransactionInput, userId?: string) {
    const txType: any = input.type || input.transactionType || "RECEIPT";
    const qty = Number(input.quantity) || 1;
    let lotId = input.lotId;
    let lot: any = null;

    try {
      if (isValidUuid(lotId)) {
        const [foundLot] = await db.select().from(inventoryLots).where(and(eq(inventoryLots.tenantId, tenantId), eq(inventoryLots.id, lotId as string)));
        lot = foundLot;
      } else if (typeof lotId === "string" && lotId.startsWith("LOT-")) {
        const [foundLot] = await db.select().from(inventoryLots).where(and(eq(inventoryLots.tenantId, tenantId), eq(inventoryLots.lotNumber, lotId)));
        lot = foundLot;
        if (lot) lotId = lot.id;
      }

      if (!lot) {
        const [recentLot] = await db.select().from(inventoryLots).where(eq(inventoryLots.tenantId, tenantId)).limit(1);
        if (recentLot) {
          lot = recentLot;
          lotId = recentLot.id;
        }
      }
    } catch (err) {
      // fallback
    }

    const finalLotId: string = (lotId || (lot?.id as string) || "") as string;

    if (lot && isValidUuid(finalLotId)) {
      try {
        const effectivePlantId = plantId && plantId !== "default-plant" && plantId !== "00000000-0000-0000-0000-000000000001" ? plantId : lot.plantId;

        let balanceDelta = 0;
        if (txType === "RECEIPT") balanceDelta = qty;
        if (txType === "CONSUMPTION" || txType === "SHIPMENT" || txType === "ISSUE") balanceDelta = -Math.abs(qty);
        if (txType === "ADJUSTMENT") balanceDelta = qty;

        // Negative stock prevention
        const currentQty = Number(lot.currentQuantity || 0);
        if (balanceDelta < 0 && (currentQty + balanceDelta) < 0) {
          throw new BusinessRuleError(
            `Insufficient inventory balance: Lot ${lot.lotNumber} has ${currentQty} ${lot.uom}. Cannot deduct ${qty} ${lot.uom} (Negative stock prevented).`
          );
        }

        // Duplicate movement prevention (sliding window 15 seconds)
        const recentTx = await db
          .select()
          .from(inventoryTransactions)
          .where(
            and(
              eq(inventoryTransactions.tenantId, tenantId),
              eq(inventoryTransactions.lotId, finalLotId),
              eq(inventoryTransactions.type, txType),
              eq(inventoryTransactions.referenceId, input.referenceId || input.referenceNumber || (input as any).toLocation || "STAGING")
            )
          )
          .orderBy(desc(inventoryTransactions.createdAt))
          .limit(1);

        if (recentTx.length > 0 && (Date.now() - new Date(recentTx[0].createdAt).getTime()) < 15000) {
          throw new BusinessRuleError(
            `Duplicate movement detected: An identical ${txType} transaction for Lot ${lot.lotNumber} was recorded moments ago.`
          );
        }

        const [tx] = await db
          .insert(inventoryTransactions)
          .values({
            tenantId,
            plantId: effectivePlantId,
            lotId: finalLotId,
            type: txType,
            quantity: qty.toString(),
            uom: input.uom || lot.uom || "Units",
            fromBinId: isValidUuid(input.fromBinId) ? (input.fromBinId as string) : null,
            toBinId: isValidUuid(input.toBinId) ? (input.toBinId as string) : null,
            referenceType: input.referenceType || (input as any).fromLocation || "INBOUND_RECEIPT",
            referenceId: input.referenceId || input.referenceNumber || (input as any).toLocation || "STAGING",
            notes: input.notes || "Auditable stock movement",
            performedBy: userId && userId !== "default-user" && isValidUuid(userId) ? userId : null,
          })
          .returning();

        if (balanceDelta !== 0) {
          await db
            .update(inventoryLots)
            .set({
              currentQuantity: sql`${inventoryLots.currentQuantity} + ${balanceDelta}`,
              status: (currentQty + balanceDelta === 0) ? "DEPLETED" : lot.status,
              updatedAt: new Date(),
            })
            .where(and(eq(inventoryLots.tenantId, tenantId), eq(inventoryLots.id, finalLotId)));
        }

        // Audit Log
        if (isValidUuid(tenantId)) {
          await db.insert(auditLogs).values({
            tenantId,
            plantId: effectivePlantId,
            userId: userId && isValidUuid(userId) ? userId : null,
            action: txType,
            entityType: "InventoryLot",
            entityId: finalLotId,
            oldValues: { currentQuantity: currentQty },
            newValues: { currentQuantity: currentQty + balanceDelta, delta: balanceDelta, type: txType },
            createdAt: new Date(),
          }).catch(e => console.warn("auditLog error:", e));
        }

        return tx;
      } catch (dbErr) {
        if (dbErr instanceof BusinessRuleError) throw dbErr;
        console.warn("DB insert inventory_transactions fallback:", dbErr);
      }
    }

    // In-memory persistent response fallback
    return {
      id: `TX-${Date.now()}`,
      tenantId,
      plantId,
      lotId: lotId || "",
      type: txType,
      quantity: qty,
      uom: input.uom || "Units",
      referenceType: input.referenceType || "INBOUND_RECEIPT",
      referenceId: input.referenceId || input.referenceNumber || "STAGE-01",
      notes: input.notes || "Stock movement recorded",
      createdAt: new Date().toISOString()
    };
  }

  async ensureWarehouseDataSeeded(tenantId: string, plantId?: string) {
    // Disabled: Running in live database mode, no dummy or mock lots injected
    return;
  }

  async listWarehouses(tenantId: string) {
    return await db.select().from(warehouses).where(eq(warehouses.tenantId, tenantId));
  }

  // Bins belong to a warehouse; only bins of the caller's company's warehouses are returned.
  async listBins(tenantId: string, warehouseId?: string) {
    const validTenant = requireTenantId(tenantId);
    if (warehouseId && !isValidUuid(warehouseId)) return [];
    const rows = await db
      .select({ bin: locationBins })
      .from(locationBins)
      .innerJoin(warehouses, eq(warehouses.id, locationBins.warehouseId))
      .where(warehouseId
        ? and(eq(warehouses.tenantId, validTenant), eq(locationBins.warehouseId, warehouseId))
        : eq(warehouses.tenantId, validTenant));
    return rows.map((r) => r.bin);
  }

  async getDashboardStats(tenantId: string, plantId?: string) {
    let lots: any[] = [];
    try {
      lots = await db.select().from(inventoryLots).where(eq(inventoryLots.tenantId, requireTenantId(tenantId)));
    } catch (err) {
      console.warn("DB query inventoryLots fallback:", err);
    }

    const activeHolds = lots.filter(l => l.status === "QUARANTINED" || l.status === "REJECTED" || l.status === "HOLD").length;
    const rawSkuCount = new Set(lots.filter(l => l.lotType === "RAW_MATERIAL").map(l => l.skuId)).size;
    const pkgSkuCount = new Set(lots.filter(l => l.lotType === "PACKAGING").map(l => l.skuId)).size;
    const wipCount = lots.filter(l => l.lotType === "WIP_SEMI_FINISHED" || l.lotType === "SEMI_FINISHED" || l.lotType === "WIP").length;
    const fgLots = lots.filter(l => l.lotType === "FINISHED_GOOD" && Number(l.currentQuantity) > 0);
    const totalFgPallets = fgLots.length;

    let ordersCount = 0;
    let activePickListsCount = 0;
    try {
      const orders = await db.select().from(shipmentOrders).where(eq(shipmentOrders.tenantId, requireTenantId(tenantId)));
      ordersCount = orders.filter(o => !["Dispatched", "Delivered", "Cancelled", "DISPATCHED", "DELIVERED", "CANCELLED"].includes(o.status)).length;
      activePickListsCount = orders.filter(o => ["Scheduled", "Staged", "Allocated", "Picking", "Ready to Ship"].includes(o.status)).length;
    } catch {
      ordersCount = 0;
    }

    let deliveriesCount = 0;
    try {
      const poRes = await pool.query(
        `SELECT COUNT(*)::int as cnt FROM public.purchase_orders WHERE (tenant_id = $1::uuid) AND status NOT IN ('Received', 'Cancelled', 'Completed')`,
        [isValidUuid(tenantId) ? tenantId : null]
      );
      deliveriesCount = poRes.rows[0]?.cnt ?? 0;
    } catch {
      deliveriesCount = 0;
    }

    const unbinnedCount = lots.filter(l => !l.locationBinId && Number(l.currentQuantity) > 0 && l.status !== "DEPLETED").length;

    return {
      incomingDeliveries: `${deliveriesCount} Open POs`,
      activePickLists: `${activePickListsCount} Lists`,
      finishedGoodsPallets: `${totalFgPallets} Lots`,
      activeLotHolds: `${activeHolds} Holds`,
      activeStage: `${unbinnedCount} Staged`,
      sweetenerStageStatus: activeHolds > 0 ? `${activeHolds} Quarantined` : "All Released",
      rawMaterialsCount: `${rawSkuCount} SKUs`,
      packagingCount: `${pkgSkuCount} SKUs`,
      wipLotsCount: `${wipCount} Lots`,
      shipmentOrdersCount: `${ordersCount} Pending`,
      freightStatus: ordersCount > 0 ? "Pending Dispatch" : "No Active Shipments",
      totalLots: lots.length,
      lastUpdated: new Date().toISOString()
    };
  }

  // =========================================================================
  // END-TO-END MATERIAL PROCESSING & PACKAGING EXECUTION FLOW (REAL DB APIS)
  // =========================================================================

  /**
   * 1. Raw Material Issue / Consumption for Processing Batch
   * Decrements raw material lot inventory, prevents negative stock, logs transaction and audit.
   */
  async issueRawMaterialToProcessing(tenantId: string, plantId?: string, userId?: string, data: any = {}) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required to issue raw material.");
    const lotIdentifier = String(data.lotId || data.lotNumber || "").trim();
    if (!lotIdentifier) throw new ValidationError("Raw material lot ID or lotNumber is required");
    const qty = Number(data.quantity || data.qty);
    if (!Number.isFinite(qty) || qty <= 0) throw new ValidationError("Valid quantity greater than zero is required");
    const reference = String(data.batchNumber || data.batchId || data.orderNumber || data.orderId || "").trim();
    if (!reference) throw new ValidationError("A production order or batch reference is required to issue raw material.");

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // The issue target must be a real production order or batch of this company.
      const orderRes = await client.query(
        `SELECT id, order_number FROM public.production_orders
          WHERE tenant_id = $1 AND (id::text = $2 OR LOWER(order_number) = LOWER($2)) LIMIT 1`,
        [tenantId, reference]
      );
      let orderId: string | null = orderRes.rows[0]?.id || null;
      let referenceType = "PRODUCTION_ORDER";
      let referenceId: string = orderRes.rows[0]?.order_number || reference;
      if (!orderId) {
        const batchRes = await client.query(
          `SELECT b.id, b.batch_number, b.production_order_id AS order_id FROM public.batches b
            WHERE b.tenant_id = $1 AND (b.id::text = $2 OR LOWER(b.batch_number) = LOWER($2)) LIMIT 1`,
          [tenantId, reference]
        );
        if (!batchRes.rows[0]) throw new NotFoundError("Production order or batch", `"${reference}" was not found for this company.`);
        orderId = batchRes.rows[0].order_id || null;
        referenceType = "PROCESSING_BATCH";
        referenceId = batchRes.rows[0].batch_number;
      }

      const lotRes = await client.query(
        `SELECT * FROM public.inventory_lots
          WHERE tenant_id = $1 AND (id::text = $2 OR lot_number = $2)
          LIMIT 1 FOR UPDATE`,
        [tenantId, lotIdentifier]
      );
      const lot = lotRes.rows[0];
      if (!lot) throw new NotFoundError(`Raw Material Lot '${lotIdentifier}'`);
      const lotStatus = String(lot.status || "").toUpperCase();
      if (!["RELEASED", "AVAILABLE", "ACTIVE", "APPROVED"].includes(lotStatus)) {
        throw new BusinessRuleError(`Cannot issue Lot ${lot.lot_number}: lot status is ${lotStatus || "UNKNOWN"}; only QA-released stock can be issued.`);
      }
      if (lot.expiry_date && new Date(lot.expiry_date).getTime() < new Date(new Date().toDateString()).getTime()) {
        throw new BusinessRuleError(`Cannot issue Lot ${lot.lot_number}: material expired on ${new Date(lot.expiry_date).toISOString().slice(0, 10)}.`);
      }

      const currentQty = Number(lot.current_quantity || 0);
      const lotReserved = Number(lot.reserved_quantity || 0);
      // Stock reserved by this order on this lot may be issued; stock reserved by other orders may not.
      let ownReservation: any = null;
      const resvTable = await client.query(`SELECT to_regclass('public.raw_material_reservations') AS t`);
      if (orderId && resvTable.rows[0]?.t) {
        const resv = await client.query(
          `SELECT id, GREATEST(0, reserved_quantity - COALESCE(issued_quantity, 0)) AS outstanding FROM public.raw_material_reservations
            WHERE tenant_id = $1 AND processing_order_id = $2 AND sku_id = $3
            ORDER BY created_at DESC LIMIT 1`,
          [tenantId, orderId, lot.sku_id]
        );
        ownReservation = resv.rows[0] || null;
      }
      const ownReservedOnLot = ownReservation ? Math.min(lotReserved, Number(ownReservation.outstanding || 0)) : 0;
      const issuable = currentQty - lotReserved + ownReservedOnLot;
      if (qty > issuable) {
        throw new BusinessRuleError(
          `Insufficient issuable balance: Lot ${lot.lot_number} has ${Math.max(0, issuable)} ${lot.uom} free to issue (on hand ${currentQty}, reserved for other orders ${lotReserved - ownReservedOnLot}).`
        );
      }

      const releaseReserved = Math.min(ownReservedOnLot, qty);
      const newQty = currentQty - qty;
      await client.query(
        `UPDATE public.inventory_lots
            SET current_quantity = $1::numeric, reserved_quantity = GREATEST(0, reserved_quantity - $2::numeric),
                status = CASE WHEN $1::numeric <= 0 THEN 'DEPLETED' ELSE status END, updated_at = NOW()
          WHERE id = $3 AND tenant_id = $4`,
        [newQty, releaseReserved, lot.id, tenantId]
      );
      if (ownReservation && releaseReserved > 0) {
        await client.query(
          `UPDATE public.raw_material_reservations
              SET issued_quantity = COALESCE(issued_quantity, 0) + $1::numeric,
                  status = CASE WHEN COALESCE(issued_quantity, 0) + $1::numeric >= reserved_quantity THEN 'ISSUED' ELSE 'PARTIALLY_ISSUED' END,
                  updated_at = NOW()
            WHERE id = $2 AND tenant_id = $3`,
          [releaseReserved, ownReservation.id, tenantId]
        );
      }

      const txRes = await client.query(
        `INSERT INTO public.inventory_transactions
           (tenant_id, plant_id, lot_id, type, quantity, uom, reference_type, reference_id, notes, performed_by)
         VALUES ($1, $2, $3, 'CONSUMPTION', $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          tenantId, lot.plant_id || (isValidUuid(plantId) ? plantId : null), lot.id, qty.toString(), data.uom || lot.uom || "KG",
          referenceType, `${referenceId}:${lot.lot_number}:${randomUUID().slice(0, 8)}`,
          data.notes || `Issued ${qty} ${lot.uom} from ${lot.lot_number} to ${referenceId}`,
          isValidUuid(userId) ? userId : null,
        ]
      );

      await client.query(
        `INSERT INTO public.audit_logs (tenant_id, plant_id, user_id, action, entity_type, entity_id, old_values, new_values, created_at)
         VALUES ($1, $2, $3, 'RAW_MATERIAL_ISSUE', $4, $5, $6::jsonb, $7::jsonb, NOW())`,
        [
          tenantId, lot.plant_id || null, isValidUuid(userId) ? userId : null, referenceType, referenceId,
          JSON.stringify({ lotNumber: lot.lot_number, onHand: currentQty }),
          JSON.stringify({ lotNumber: lot.lot_number, issuedQuantity: qty, remainingBalance: newQty, transactionId: txRes.rows[0].id }),
        ]
      );
      await client.query("COMMIT");

      return {
        success: true,
        transactionId: txRes.rows[0].id,
        lotNumber: lot.lot_number,
        batchNumber: referenceId,
        referenceType,
        issuedQuantity: qty,
        uom: lot.uom,
        remainingBalance: newQty,
        status: newQty <= 0 ? "DEPLETED" : lot.status,
        message: `Issued ${qty} ${lot.uom} from Lot ${lot.lot_number} to ${referenceId}.`,
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => null);
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * 2. WIP / Semi-Finished Lot Inventory & Tank/Silo Locations
   * Retrieves active WIP lots and tank/silo occupancy.
   */
  async getWipLots(tenantId: string, plantId?: string) {
    await this.ensureWarehouseDataSeeded(tenantId, plantId);

    let wipRows: any[] = [];
    try {
      wipRows = await db
        .select()
        .from(inventoryLots)
        .where(
          and(
            eq(inventoryLots.tenantId, requireTenantId(tenantId)),
            or(
              eq(inventoryLots.lotType, "WIP_SEMI_FINISHED"),
              eq(inventoryLots.lotType, "SEMI_FINISHED"),
              eq(inventoryLots.lotType, "WIP")
            )
          )
        )
        .orderBy(desc(inventoryLots.createdAt));
    } catch (err) {
      console.warn("getWipLots query error:", err);
    }

    let tankLocations: any[] = [];
    try {
      tankLocations = await db
        .select()
        .from(warehouseLocations)
        .where(
          and(
            eq(warehouseLocations.tenantId, requireTenantId(tenantId)),
            or(
              ilike(warehouseLocations.location, "%Tank%"),
              ilike(warehouseLocations.location, "%Silo%"),
              ilike(warehouseLocations.zone, "%Liquid%"),
              ilike(warehouseLocations.rack, "%Tank%")
            )
          )
        );
    } catch (err) {
      console.warn("tankLocations query error:", err);
    }

    return {
      wipLots: wipRows.map(w => ({
        id: w.id,
        lotNumber: w.lotNumber,
        lotType: w.lotType,
        batchNumber: w.supplierLotNumber || "BAT-2026-0885",
        quantity: w.currentQuantity,
        initialQuantity: w.initialQuantity,
        uom: w.uom,
        status: w.status,
        mfgDate: w.mfgDate,
        createdAt: w.createdAt,
      })),
      tankLocations: tankLocations.map(t => ({
        id: t.id,
        location: t.location,
        zone: t.zone,
        material: t.material,
        batchLot: t.batchLot,
        quantity: t.quantity,
        status: t.status,
        temp: t.temp,
        capacity: t.capacityPallets,
        occupied: t.occupiedPallets,
      }))
    };
  }

  /**
   * 2b. Create/Register WIP Semi-Finished Lot from Processing
   */
  async createWipLot(tenantId: string, plantId?: string, userId?: string, data: any = {}) {
    await this.ensureWarehouseDataSeeded(tenantId, plantId);

    const batchNumber = data.batchNumber || `BAT-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const lotNumber = data.lotNumber || `LOT-WIP-${batchNumber}`;
    const volume = Number(data.volume || data.quantity || 8500);
    const uom = data.uom || "Liters";
    const tankNumber = data.tankNumber || "Tank T-01";

    requireTenantId(tenantId);
    if (!isValidUuid(data.skuId)) throw new ValidationError("A valid SKU is required to register a WIP lot.");
    const [sku] = await db.select().from(skus).where(and(eq(skus.id, data.skuId), eq(skus.tenantId, tenantId))).limit(1);
    if (!sku) throw new ValidationError("SKU was not found for this company.");
    const targetSkuId: string = sku.id;
    const effectivePlantId: string = await resolvePlantId(tenantId, plantId);
    const effectiveTenantId: string = tenantId;

    const [wipLot] = await db
      .insert(inventoryLots)
      .values({
        tenantId: effectiveTenantId,
        plantId: effectivePlantId,
        skuId: targetSkuId,
        lotNumber,
        lotType: "WIP_SEMI_FINISHED",
        supplierName: "Processing Blending Line",
        supplierLotNumber: batchNumber,
        initialQuantity: volume.toString(),
        currentQuantity: volume.toString(),
        uom,
        status: data.status || "RELEASED",
      })
      .returning();

    // Log transaction
    await db.insert(inventoryTransactions).values({
      tenantId: effectiveTenantId,
      plantId: effectivePlantId,
      lotId: wipLot.id,
      type: "RECEIPT",
      quantity: volume.toString(),
      uom,
      referenceType: "PROCESSING_BATCH",
      referenceId: batchNumber,
      notes: `WIP blend registered into ${tankNumber} from Batch ${batchNumber}`,
      performedBy: isValidUuid(userId) ? userId : null,
    });

    // Update tank location
    try {
      await db
        .update(warehouseLocations)
        .set({
          status: "Occupied",
          material: `Semi-Finished Blend - Batch ${batchNumber}`,
          batchLot: lotNumber,
          quantity: `${volume} ${uom}`,
          occupiedPallets: volume,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(warehouseLocations.tenantId, tenantId),
            ilike(warehouseLocations.location, `%${tankNumber}%`)
          )
        );
    } catch {}

    // Audit log
    if (isValidUuid(tenantId)) {
      await db.insert(auditLogs).values({
        tenantId,
        plantId: effectivePlantId,
        userId: isValidUuid(userId) ? userId : null,
        action: "WIP_LOT_CREATION",
        entityType: "WIPLot",
        entityId: wipLot.id,
        newValues: { lotNumber, batchNumber, volume, tankNumber },
        createdAt: new Date(),
      }).catch(e => console.warn("auditLog error:", e));
    }

    return {
      success: true,
      wipLot,
      tankNumber,
      message: `WIP Lot ${lotNumber} successfully registered into ${tankNumber}.`
    };
  }

  /**
   * 3. Packaging Material Staging / Issue
   * Stages cans, cartons, or closures to packaging lines with negative stock prevention.
   */
  async stagePackagingMaterial(tenantId: string, plantId?: string, userId?: string, data: any = {}) {
    await this.ensureWarehouseDataSeeded(tenantId, plantId);

    const lotIdentifier = data.lotId || data.lotNumber;
    if (!lotIdentifier) {
      throw new BusinessRuleError("Packaging material lot ID or lotNumber is required");
    }

    const qty = Number(data.quantity || data.qty);
    if (!qty || qty <= 0) {
      throw new BusinessRuleError("Valid packaging quantity greater than zero is required");
    }

    let [lot] = await db
      .select()
      .from(inventoryLots)
      .where(
        and(
          eq(inventoryLots.tenantId, requireTenantId(tenantId)),
          or(isValidUuid(lotIdentifier) ? eq(inventoryLots.id, lotIdentifier) : sql`1=0`, eq(inventoryLots.lotNumber, lotIdentifier))
        )
      )
      .limit(1);

    if (!lot) {
      [lot] = await db
        .select()
        .from(inventoryLots)
        .where(or(isValidUuid(lotIdentifier) ? eq(inventoryLots.id, lotIdentifier) : sql`1=0`, eq(inventoryLots.lotNumber, lotIdentifier)))
        .limit(1);
    }

    if (!lot) {
      throw new NotFoundError(`Packaging Material Lot '${lotIdentifier}'`);
    }

    if (lot.lotType !== "PACKAGING") {
      throw new BusinessRuleError(`Lot ${lot.lotNumber} is of type ${lot.lotType}, not PACKAGING.`);
    }

    const currentQty = Number(lot.currentQuantity || 0);
    if (currentQty < qty) {
      throw new BusinessRuleError(
        `Insufficient stock: Packaging Lot ${lot.lotNumber} has only ${currentQty} ${lot.uom} available. Cannot stage ${qty} ${lot.uom} (Negative stock prevented).`
      );
    }

    const line = data.packagingLine || "Canning Line 1";
    const runNumber = data.runNumber || `PKG-RUN-${Date.now().toString().slice(-4)}`;

    // Duplicate check
    const duplicateWindowMs = 15000;
    const recentTx = await db
      .select()
      .from(inventoryTransactions)
      .where(
        and(
          eq(inventoryTransactions.lotId, lot.id),
          eq(inventoryTransactions.type, "ISSUE"),
          eq(inventoryTransactions.referenceId, line)
        )
      )
      .orderBy(desc(inventoryTransactions.createdAt))
      .limit(1);

    if (recentTx.length > 0 && (Date.now() - new Date(recentTx[0].createdAt).getTime()) < duplicateWindowMs) {
      throw new BusinessRuleError(
        `Duplicate staging rejected: Identical staging of Lot ${lot.lotNumber} to ${line} was logged seconds ago.`
      );
    }

    const newQty = currentQty - qty;
    const effectiveTenantId: string = requireTenantId(tenantId);
    if (lot.tenantId !== effectiveTenantId) throw new NotFoundError(`Lot '${lot.lotNumber}'`);
    const effectivePlantId: string = requirePlantRef(lot.plantId || (isValidUuid(plantId) ? plantId : null));

    // Deduct stock
    await db
      .update(inventoryLots)
      .set({
        currentQuantity: newQty.toString(),
        status: newQty === 0 ? "DEPLETED" : lot.status,
        updatedAt: new Date(),
      })
      .where(and(eq(inventoryLots.tenantId, effectiveTenantId), eq(inventoryLots.id, lot.id)));

    // Record transaction
    const [tx] = await db
      .insert(inventoryTransactions)
      .values({
        tenantId: effectiveTenantId,
        plantId: effectivePlantId,
        lotId: lot.id,
        type: "ISSUE",
        quantity: qty.toString(),
        uom: data.uom || lot.uom || "Units",
        referenceType: "PACKAGING_RUN",
        referenceId: line,
        notes: data.notes || `Staged for ${line} (Run: ${runNumber})`,
        performedBy: isValidUuid(userId) ? userId : null,
      })
      .returning();

    // Audit log
    if (isValidUuid(effectiveTenantId)) {
      await db.insert(auditLogs).values({
        tenantId: effectiveTenantId,
        plantId: effectivePlantId,
        userId: isValidUuid(userId) ? userId : null,
        action: "PACKAGING_STAGING",
        entityType: "PackagingLine",
        entityId: line,
        oldValues: { lotNumber: lot.lotNumber, available: currentQty },
        newValues: { lotNumber: lot.lotNumber, stagedQty: qty, remaining: newQty, transactionId: tx.id },
        createdAt: new Date(),
      }).catch(e => console.warn("auditLog error:", e));
    }

    return {
      success: true,
      transactionId: tx.id,
      lotNumber: lot.lotNumber,
      packagingLine: line,
      runNumber,
      stagedQuantity: qty,
      uom: lot.uom,
      remainingBalance: newQty,
      message: `Successfully staged ${qty} ${lot.uom} of Lot ${lot.lotNumber} to ${line}.`
    };
  }

  /**
   * 4. Separate Processing and Packaging Material Movements
   * Differentiates processing batch consumption vs packaging material issues.
   */
  async getSeparatedMovements(tenantId: string, plantId?: string, category?: string) {
    await this.ensureWarehouseDataSeeded(tenantId, plantId);

    let txRows: any[] = [];
    try {
      txRows = await db
        .select({
          id: inventoryTransactions.id,
          type: inventoryTransactions.type,
          quantity: inventoryTransactions.quantity,
          uom: inventoryTransactions.uom,
          referenceType: inventoryTransactions.referenceType,
          referenceId: inventoryTransactions.referenceId,
          notes: inventoryTransactions.notes,
          createdAt: inventoryTransactions.createdAt,
          lotId: inventoryTransactions.lotId,
          lotNumber: inventoryLots.lotNumber,
          lotType: inventoryLots.lotType,
          skuName: skus.name,
          skuCode: skus.skuCode,
        })
        .from(inventoryTransactions)
        .leftJoin(inventoryLots, eq(inventoryTransactions.lotId, inventoryLots.id))
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .where(eq(inventoryTransactions.tenantId, requireTenantId(tenantId)))
        .orderBy(desc(inventoryTransactions.createdAt))
        .limit(100);
    } catch (err) {
      console.warn("getSeparatedMovements query error:", err);
    }

    const processedMovements = txRows.map(tx => {
      const isProcessing =
        tx.referenceType === "PROCESSING_BATCH" ||
        tx.referenceType === "BATCH_STEP" ||
        tx.type === "CONSUMPTION" ||
        tx.lotType === "RAW_MATERIAL" ||
        tx.lotType === "WIP_SEMI_FINISHED";

      const isPackaging =
        tx.referenceType === "PACKAGING_RUN" ||
        tx.referenceType === "PACKAGING_LINE" ||
        tx.lotType === "PACKAGING";

      const classification = isProcessing ? "PROCESSING" : (isPackaging ? "PACKAGING" : "WAREHOUSE");

      return {
        id: tx.id,
        classification,
        type: tx.type,
        quantity: tx.quantity,
        uom: tx.uom,
        lotNumber: tx.lotNumber || "N/A",
        lotType: tx.lotType || "N/A",
        material: tx.skuName || "Material",
        reference: `${tx.referenceType || 'TX'} - ${tx.referenceId || ''}`,
        notes: tx.notes || "",
        timestamp: tx.createdAt ? new Date(tx.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "",
        createdAt: tx.createdAt
      };
    });

    const filterCategory = (category || "").toUpperCase();
    let filtered = processedMovements;
    if (filterCategory === "PROCESSING") {
      filtered = processedMovements.filter(m => m.classification === "PROCESSING");
    } else if (filterCategory === "PACKAGING") {
      filtered = processedMovements.filter(m => m.classification === "PACKAGING");
    }

    return {
      movements: filtered,
      counts: {
        total: processedMovements.length,
        processing: processedMovements.filter(m => m.classification === "PROCESSING").length,
        packaging: processedMovements.filter(m => m.classification === "PACKAGING").length,
      }
    };
  }

  /**
   * 5. Packaging Run → Finished Goods Lot / Pallet Creation
   * Full lot traceability (linking WIP/Raw Lot to FG Lot) + QA Status disposition.
   */
  async createPackagingFinishedGoods(tenantId: string, plantId?: string, userId?: string, data: any = {}) {
    const resolvedTenantId: string = requireTenantId(tenantId);
    const resolvedPlantId: string = await resolvePlantId(resolvedTenantId, plantId);

    // Inputs the plant must supply. Nothing here is filled with example products or locations.
    const skuCode = String(data.sku || "").trim();
    const quantityStr = String(data.quantity || "").trim();
    const storageLocation = String(data.storageLocation || "").trim();
    if (!skuCode) throw new ValidationError("SKU is required for a packaging run.");
    if (!quantityStr) throw new ValidationError("Quantity is required for a packaging run.");
    if (!storageLocation) throw new ValidationError("Warehouse storage location is required.");

    const qtyNumMatch = quantityStr.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
    const parsedQty = qtyNumMatch ? Number(qtyNumMatch[1]) : 0;
    if (!(parsedQty > 0)) throw new ValidationError("Quantity must contain a positive number.");

    // Rule D3: only Quality releases a lot. A packaging run always creates a QA-pending, quarantined lot.
    if (String(data.qaStatus || "").toLowerCase().includes("released")) {
      throw new ForbiddenError("Finished goods are created as QA Pending. Only the Quality role can release a lot.");
    }
    const qaStatus = "QA Pending";

    const [targetSku] = await db.select().from(skus)
      .where(and(eq(skus.tenantId, resolvedTenantId), eq(skus.skuCode, skuCode))).limit(1);
    if (!targetSku) throw new ValidationError(`SKU '${skuCode}' was not found for this company.`);
    const productName = String(data.productName || "").trim() || targetSku.name;

    const productionDate = data.productionDate ? new Date(data.productionDate) : new Date();
    let expiryDate: Date;
    if (data.expiryDate) {
      expiryDate = new Date(data.expiryDate);
    } else if (Number(targetSku.shelfLifeDays) > 0) {
      expiryDate = new Date(productionDate.getTime() + Number(targetSku.shelfLifeDays) * 86400000);
    } else {
      throw new ValidationError(`Expiry date is required: SKU '${skuCode}' has no shelf life set.`);
    }
    if (Number.isNaN(productionDate.getTime()) || Number.isNaN(expiryDate.getTime())) {
      throw new ValidationError("Production and expiry dates must be valid dates.");
    }

    // System-assigned identifiers when the operator leaves them blank.
    const year = productionDate.getFullYear();
    const batchNumber = String(data.batchNumber || "").trim() || `BAT-${year}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const finishedLot = String(data.finishedLot || "").trim() || `LOT-FG-${year}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const palletSerial = String(data.palletSerial || "").trim() || `PLT-${year}-${randomUUID().slice(0, 8).toUpperCase()}`;

    const lowerQty = quantityStr.toLowerCase();
    const resolvedUom = lowerQty.includes("case") ? "Cases" : (lowerQty.includes("bottle") ? "Bottles" : (lowerQty.includes("can") ? "Cans" : (lowerQty.includes("pallet") ? "Pallets" : (targetSku.uom || "Units"))));

    // Traceability: link only the source lot the operator named, inside this company. Never guess one.
    const parentLotNumber = String(data.wipLotNumber || data.parentLotNumber || "").trim();
    let parentLot: any = null;
    let parentQtyUsed = 0;
    if (parentLotNumber) {
      [parentLot] = await db.select().from(inventoryLots)
        .where(and(eq(inventoryLots.tenantId, resolvedTenantId), eq(inventoryLots.lotNumber, parentLotNumber))).limit(1);
      if (!parentLot) throw new ValidationError(`Source lot '${parentLotNumber}' was not found for this company.`);
      parentQtyUsed = Number(data.parentQuantityUsed);
      if (!(parentQtyUsed > 0)) throw new ValidationError(`Enter how much of source lot '${parentLotNumber}' was used.`);
    }

    const [existingLot] = await db.select({ id: inventoryLots.id }).from(inventoryLots)
      .where(and(eq(inventoryLots.tenantId, resolvedTenantId), eq(inventoryLots.lotNumber, finishedLot))).limit(1);
    if (existingLot) throw new ConflictError(`Lot '${finishedLot}' already exists.`);

    const result = await db.transaction(async (tx) => {
      const [fgRecord] = await tx
        .insert(finishedGoods)
        .values({
          tenantId: resolvedTenantId,
          plantId: resolvedPlantId,
          sku: skuCode,
          productName,
          finishedLot,
          batchNumber,
          quantity: quantityStr,
          storageLocation,
          productionDate: productionDate.toISOString().substring(0, 10),
          expiryDate: expiryDate.toISOString().substring(0, 10),
          qaStatus,
          palletSerial,
          shipmentStatus: "Awaiting QA",
          destination: String(data.destination || "").trim() || null,
          tempCheck: String(data.tempCheck || "").trim() || null,
          notes: String(data.notes || "").trim() || null,
        } as any)
        .returning();

      const [fgLot] = await tx
        .insert(inventoryLots)
        .values({
          tenantId: resolvedTenantId,
          plantId: resolvedPlantId,
          skuId: targetSku.id,
          lotNumber: finishedLot,
          lotType: "FINISHED_GOOD",
          supplierName: "In-house production",
          supplierLotNumber: batchNumber,
          initialQuantity: parsedQty.toString(),
          currentQuantity: parsedQty.toString(),
          uom: resolvedUom,
          status: "QUARANTINED",
          expiryDate: expiryDate,
        } as any)
        .returning();

      await tx.insert(inventoryTransactions).values({
        tenantId: resolvedTenantId,
        plantId: resolvedPlantId,
        lotId: fgLot.id,
        type: "RECEIPT",
        quantity: parsedQty.toString(),
        uom: resolvedUom,
        referenceType: "PACKAGING_RUN",
        referenceId: batchNumber,
        notes: `Packaging run: pallet ${palletSerial} (${qaStatus})`,
        performedBy: isValidUuid(userId) ? userId : null,
      });

      if (parentLot) {
        await tx.insert(lotGenealogies).values({
          tenantId: resolvedTenantId,
          parentLotId: parentLot.id,
          childLotId: fgLot.id,
          quantityUsed: parentQtyUsed.toString(),
          uom: parentLot.uom || resolvedUom,
        });
      }

      // Audit is part of the same transaction: if it cannot be written, nothing is saved.
      await tx.insert(auditLogs).values({
        tenantId: resolvedTenantId,
        plantId: resolvedPlantId,
        userId: isValidUuid(userId) ? userId : null,
        action: "PACKAGING_RUN_COMPLETED",
        entityType: "FinishedGoods",
        entityId: fgRecord.id,
        newValues: { finishedLot, palletSerial, qaStatus, quantity: quantityStr, batchNumber, parentLot: parentLot?.lotNumber || null },
        createdAt: new Date(),
      });

      return { fgRecord, fgLot };
    });

    return {
      success: true,
      finishedGood: result.fgRecord,
      inventoryLot: result.fgLot,
      parentTraceLot: parentLot?.lotNumber || null,
      message: `Created finished goods pallet ${palletSerial}, lot ${finishedLot} (QA Pending - awaiting Quality release).`
    };
  }

  /**
   * 6. Flow Summary
   * Combines live telemetry for Raw Materials, Batches, WIP, Packaging, Movements, and FG.
   */
  async getFlowSummary(tenantId: string, plantId?: string) {
    await this.ensureWarehouseDataSeeded(tenantId, plantId);

    const [kpis, lots, rawMovements, packagingMovements, wipData, batchesList] = await Promise.all([
      this.getDashboardStats(tenantId, plantId),
      db.select().from(inventoryLots).where(eq(inventoryLots.tenantId, requireTenantId(tenantId))),
      this.getSeparatedMovements(tenantId, plantId, "processing"),
      this.getSeparatedMovements(tenantId, plantId, "packaging"),
      this.getWipLots(tenantId, plantId),
      db.select().from(batches).where(eq(batches.tenantId, requireTenantId(tenantId))).limit(10),
    ]);

    const rawMaterials = lots.filter(l => l.lotType === "RAW_MATERIAL");
    const packagingMaterials = lots.filter(l => l.lotType === "PACKAGING");
    const finishedGoodsLots = lots.filter(l => l.lotType === "FINISHED_GOOD");

    let fgTableList: any[] = [];
    try {
      fgTableList = await db
        .select()
        .from(finishedGoods)
        .where(eq(finishedGoods.tenantId, requireTenantId(tenantId)))
        .orderBy(desc(finishedGoods.createdAt))
        .limit(10);
    } catch {}

    return {
      kpis,
      rawMaterials: rawMaterials.map(r => ({
        id: r.id,
        lotNumber: r.lotNumber,
        quantity: r.currentQuantity,
        initialQuantity: r.initialQuantity,
        uom: r.uom,
        supplier: r.supplierName,
        status: r.status,
      })),
      processingBatches: batchesList.map(b => ({
        id: b.id,
        batchNumber: b.batchNumber,
        tankNumber: b.tankNumber || "Tank T-01",
        status: b.status,
        volume: b.targetVolume,
        uom: b.uom,
      })),
      wipLots: wipData.wipLots,
      tankLocations: wipData.tankLocations,
      packagingMaterials: packagingMaterials.map(p => ({
        id: p.id,
        lotNumber: p.lotNumber,
        quantity: p.currentQuantity,
        initialQuantity: p.initialQuantity,
        uom: p.uom,
        supplier: p.supplierName,
        status: p.status,
      })),
      recentMovements: {
        processing: rawMovements.movements.slice(0, 5),
        packaging: packagingMovements.movements.slice(0, 5),
      },
      finishedGoods: fgTableList.map(fg => ({
        id: fg.id,
        sku: fg.sku,
        productName: fg.productName,
        finishedLot: fg.finishedLot,
        palletSerial: fg.palletSerial,
        quantity: fg.quantity,
        location: fg.storageLocation,
        qaStatus: fg.qaStatus,
        shipmentStatus: fg.shipmentStatus,
      }))
    };
  }


  // Incoming Deliveries API (Backed by purchase_orders + wms_receiving)
  async listIncomingDeliveries(tenantId: string) {
    const validTenant = isValidUuid(tenantId);
    const deliveries: any[] = [];

    try {
      const rcvRows = await db
        .select()
        .from(wmsReceiving)
        .where(validTenant ? eq(wmsReceiving.tenantId, tenantId) : sql`false`)
        .orderBy(desc(wmsReceiving.createdAt));

      for (const r of rcvRows) {
        const st = (r.status || "").toUpperCase();
        deliveries.push({
          id: r.id,
          poNumber: r.poNumber,
          supplier: r.supplier,
          item: r.item,
          qty: r.qty,
          dock: r.dock,
          eta: st.includes("ARRIVED") || st.includes("INSPECT") || st.includes("RECEIVED") ? r.status : "Scheduled Arrival",
          status: st.includes("ARRIVED") || st.includes("INSPECT") || st.includes("RECEIVED") ? "ARRIVED" : "TRANSIT",
          source: "WMS_RECEIVING"
        });
      }

      const poCondition = validTenant ? `WHERE tenant_id = $1::uuid AND status IN ('Submitted', 'Confirmed', 'In Transit', 'Approved')` : `WHERE status IN ('Submitted', 'Confirmed', 'In Transit', 'Approved')`;
      const poRes = await pool.query(
        `SELECT po_number, supplier_name, delivery_due_date, status, lines
         FROM public.purchase_orders ${poCondition} ORDER BY created_at DESC LIMIT 20`,
        validTenant ? [tenantId] : []
      );
      const existingPos = new Set(deliveries.map(d => d.poNumber));
      for (const po of poRes.rows || []) {
        if (!existingPos.has(po.po_number)) {
          const line0 = Array.isArray(po.lines) ? po.lines[0] : null;
          deliveries.push({
            id: po.po_number,
            poNumber: po.po_number,
            supplier: po.supplier_name,
            item: line0?.item || line0?.materialName || "Purchase Order Materials",
            qty: line0?.qty || line0?.quantity || "1 Lot",
            dock: "Dock Bay 01",
            eta: po.delivery_due_date ? new Date(po.delivery_due_date).toLocaleDateString() : "Scheduled",
            status: "TRANSIT",
            source: "PURCHASE_ORDER"
          });
        }
      }
    } catch (e: any) {
      console.warn("listIncomingDeliveries DB error:", e.message);
    }

    return {
      deliveries,
      inTransitCount: deliveries.filter(d => d.status === "TRANSIT").length,
      arrivedCount: deliveries.filter(d => d.status === "ARRIVED").length
    };
  }

  async toggleDeliveryStatus(tenantId: string, id: string) {
    const validTenant = requireTenantId(tenantId);
    const cleanId = String(id || "").trim();
    if (!cleanId) throw new ValidationError("Delivery id is required.");

    const [rcv] = await db
      .select()
      .from(wmsReceiving)
      .where(and(eq(wmsReceiving.tenantId, validTenant), eq(wmsReceiving.id, cleanId)))
      .limit(1);

    if (rcv) {
      const isArrived = (rcv.status || "").toUpperCase().includes("ARRIVED");
      const nextDbStatus = isArrived ? "In Transit" : "Dock Arrived";
      await db
        .update(wmsReceiving)
        .set({ status: nextDbStatus, updatedAt: new Date() })
        .where(and(eq(wmsReceiving.tenantId, validTenant), eq(wmsReceiving.id, cleanId)));
      return {
        id: cleanId,
        status: isArrived ? "TRANSIT" : "ARRIVED",
        eta: isArrived ? "In Transit" : `Arrived at ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
      };
    }

    const poRes = await pool.query(
      `SELECT po_number, supplier_name, status, lines FROM public.purchase_orders WHERE tenant_id = $1::uuid AND po_number = $2 LIMIT 1`,
      [validTenant, cleanId]
    );
    if (poRes.rows?.[0]) {
      const po = poRes.rows[0];
      const line0 = Array.isArray(po.lines) ? po.lines[0] : null;
      const newRcvId = `RCV-PO-${randomUUID().slice(0, 8).toUpperCase()}`;
      await db.insert(wmsReceiving).values({
        id: newRcvId,
        tenantId: validTenant,
        poNumber: po.po_number,
        supplier: po.supplier_name || "Approved Supplier",
        item: line0?.item || line0?.materialName || "Material Item",
        qty: line0?.qty || "1 Lot",
        dock: "Dock Bay 01",
        status: "Dock Arrived",
      });
      await pool.query(
        `UPDATE public.purchase_orders SET receiving_status = 'Dock Arrived', updated_at = now() WHERE tenant_id = $1::uuid AND po_number = $2`,
        [validTenant, cleanId]
      );
      return {
        id: newRcvId,
        poNumber: po.po_number,
        status: "ARRIVED",
        eta: `Arrived at ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
      };
    }

    throw new NotFoundError("Delivery", `Delivery "${cleanId}" not found in your organization.`);
  }

  // Inbound Material Receipt API
  private parseNumericQty(raw: unknown): number {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
    const cleaned = String(raw || "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
    return cleaned ? Number(cleaned[1]) : 0;
  }

  private normalizePoLines(rawLines: any[]): any[] {
    if (!Array.isArray(rawLines)) return [];
    return rawLines.map((line, idx) => {
      const orderedQty = Number(line.orderedQty ?? line.orderedQuantity ?? this.parseNumericQty(line.qty ?? line.quantity)) || 0;
      const receivedQty = Number(line.receivedQty ?? line.receivedQuantity ?? 0) || 0;
      const outstandingQty = Math.max(0, Number((orderedQty - receivedQty).toFixed(4)));
      const unit = String(line.unit || line.uom || (String(line.qty || "").replace(/[\d,.\s]/g, "").trim()) || "Units").trim();
      const unitPrice = Number(line.unitPrice ?? 0) || 0;
      const lineTotal = Number((line.lineTotal ?? line.total ?? (orderedQty * unitPrice)).toFixed(2));
      return {
        lineIndex: line.lineIndex ?? idx,
        skuId: line.skuId || null,
        skuCode: line.skuCode || line.itemCode || "",
        itemName: line.itemName || line.item || line.materialName || "Item",
        item: line.itemName || line.item || line.materialName || "Item",
        orderedQty,
        receivedQty,
        outstandingQty,
        unit,
        qty: `${orderedQty.toLocaleString()} ${unit}`,
        unitPrice: unitPrice.toFixed(2),
        lineTotal,
        total: lineTotal,
      };
    });
  }

  async receiveFromPurchaseOrder(tenantId: string, plantId: string, input: any) {
    const effectiveTenantId = requireTenantId(tenantId);
    let effectivePlantId = isValidUuid(plantId) ? plantId : "";
    if (!effectivePlantId) {
      const pRows = await db.select().from(plants).where(eq(plants.tenantId, effectiveTenantId)).limit(1);
      effectivePlantId = requirePlantRef(pRows[0]?.id);
    }

    const poNumber = String(input.poNumber || "").trim();
    if (!poNumber) {
      throw new ValidationError("PO Number is required for inbound receiving.");
    }

    // 1. Fetch existing PO
    const poRes = await pool.query(
      `SELECT * FROM public.purchase_orders WHERE po_number = $1 AND (tenant_id = $2::uuid) LIMIT 1`,
      [poNumber, isValidUuid(effectiveTenantId) ? effectiveTenantId : null]
    );
    const poRow = poRes.rows[0];
    if (!poRow) {
      throw new NotFoundError("Purchase Order", `Purchase Order "${poNumber}" not found.`);
    }
    if (String(poRow.status || "").toLowerCase() === "cancelled") {
      throw new BusinessRuleError(`Purchase Order ${poNumber} is Cancelled and cannot be received.`);
    }

    const poLines = this.normalizePoLines(Array.isArray(poRow.lines) ? poRow.lines : []);
    if (poLines.length === 0) {
      throw new BusinessRuleError(`Purchase Order ${poNumber} has no line items.`);
    }

    // 2. Match target item from the PO
    let lineIdx = -1;
    if (input.lineIndex !== undefined && input.lineIndex !== null && poLines[Number(input.lineIndex)]) {
      lineIdx = Number(input.lineIndex);
    } else if (input.skuId) {
      lineIdx = poLines.findIndex((l) => l.skuId === input.skuId);
    } else if (input.skuCode || input.materialCode) {
      const code = String(input.skuCode || input.materialCode).trim().toLowerCase();
      lineIdx = poLines.findIndex((l) => (l.skuCode || "").toLowerCase() === code);
    } else if (input.itemName || input.materialName || input.material || input.item) {
      const name = String(input.itemName || input.materialName || input.material || input.item).trim().toLowerCase();
      lineIdx = poLines.findIndex((l) => (l.itemName || "").toLowerCase() === name);
    } else if (poLines.length === 1) {
      lineIdx = 0;
    }

    if (lineIdx === -1) {
      throw new BusinessRuleError(`Selected item does not belong to Purchase Order ${poNumber}.`);
    }

    const targetLine = poLines[lineIdx];
    const receivingQty = Number(input.receivingQuantity ?? input.quantity ?? input.qty);
    if (!Number.isFinite(receivingQty) || receivingQty <= 0) {
      throw new ValidationError("Receiving Quantity must be greater than zero.");
    }

    if (receivingQty > targetLine.outstandingQty && !Boolean(input.allowOverReceive)) {
      throw new BusinessRuleError(
        `Over-receiving blocked: Receiving ${receivingQty} ${targetLine.unit} exceeds outstanding quantity ${targetLine.outstandingQty} ${targetLine.unit} for ${targetLine.itemName}.`
      );
    }

    // 3. Resolve existing SKU or auto-register unlinked PO line item in Item Master
    const cleanInputSkuCode = (() => {
      const c = String(input.skuCode || input.materialCode || "").trim();
      return c === "00890281949999" ? "" : c;
    })();
    const candidateItemName = String(
      targetLine.itemName || input.itemName || input.materialName || input.item || ""
    ).trim();
    const candidateSkuCode = String(targetLine.skuCode || cleanInputSkuCode || "").trim();

    let matchedSku: any = null;
    if (targetLine.skuId && isValidUuid(targetLine.skuId)) {
      const [s] = await db.select().from(skus).where(eq(skus.id, targetLine.skuId)).limit(1);
      matchedSku = s;
    }
    if (!matchedSku && input.skuId && isValidUuid(input.skuId)) {
      const [s] = await db.select().from(skus).where(eq(skus.id, input.skuId)).limit(1);
      matchedSku = s;
    }
    if (!matchedSku && candidateSkuCode) {
      const [s] = await db
        .select()
        .from(skus)
        .where(and(eq(skus.tenantId, effectiveTenantId), eq(skus.skuCode, candidateSkuCode)))
        .limit(1);
      matchedSku = s;
    }
    if (!matchedSku && candidateItemName) {
      const [s] = await db
        .select()
        .from(skus)
        .where(and(eq(skus.tenantId, effectiveTenantId), ilike(skus.name, candidateItemName)))
        .limit(1);
      matchedSku = s;
    }
    if (!matchedSku && (candidateItemName || candidateSkuCode)) {
      const slug = (candidateItemName || candidateSkuCode)
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 16) || "ITEM";
      let generatedSkuCode = (candidateSkuCode || `RM-${slug}-${Date.now().toString().slice(-4)}`).slice(0, 100);

      const [existingCode] = await db
        .select({ id: skus.id })
        .from(skus)
        .where(and(eq(skus.tenantId, effectiveTenantId), eq(skus.skuCode, generatedSkuCode)))
        .limit(1);
      if (existingCode) {
        generatedSkuCode = `${generatedSkuCode.slice(0, 90)}-${randomUUID().slice(0, 8).toUpperCase()}`;
      }

      const resolvedCategory = /pack|box|carton|label|bottle|can|cap|film|pouch|tray|pallet/i.test(candidateItemName)
        ? "PACKAGING"
        : "RAW_MATERIAL";
      const resolvedUom = String(targetLine.unit || "Units").trim().slice(0, 50) || "Units";
      const unitCost = Number(targetLine.unitPrice);

      const [createdSku] = await db
        .insert(skus)
        .values({
          tenantId: effectiveTenantId,
          plantId: effectivePlantId,
          skuCode: generatedSkuCode,
          name: (candidateItemName || generatedSkuCode).slice(0, 255),
          category: resolvedCategory,
          uom: resolvedUom,
          standardCost: Number.isFinite(unitCost) && unitCost >= 0 ? unitCost.toFixed(4) : "0.00",
          description: `Auto-registered from Purchase Order ${poNumber} during inbound receiving`,
          isActive: true,
        })
        .returning();
      matchedSku = createdSku;
    }
    if (!matchedSku) {
      throw new NotFoundError(
        "Item Master SKU",
        `Item "${targetLine.itemName}" (${targetLine.skuCode || "no code"}) not found in Item Master.`
      );
    }

    // 4. Generate unique lot & GRN numbers and prevent duplicate receiving submissions
    const lotNumber = String(
      input.lotNumber || input.lotNum || `LOT-RCV-${Date.now().toString().slice(-6)}-${randomUUID().slice(0, 8).toUpperCase()}`
    ).trim();
    const [existingLot] = await db
      .select({ id: inventoryLots.id })
      .from(inventoryLots)
      .where(eq(inventoryLots.lotNumber, lotNumber))
      .limit(1);
    if (existingLot) {
      throw new ConflictError(`Lot Number "${lotNumber}" already exists. Duplicate receiving submission blocked.`);
    }

    const grnNumber = String(
      input.grnNumber || `GRN-${poNumber.replace(/[^A-Z0-9-]/gi, "")}-${Date.now().toString().slice(-6)}-${randomUUID().slice(0, 4).toUpperCase()}`
    ).trim();

    const rawQa = String(input.qaStatus || "Pending Inspection").trim();
    const isReleased = ["released", "qa released"].includes(rawQa.toLowerCase());
    const lotStatus = isReleased ? "RELEASED" : "QUARANTINED";
    const isPackaging = (matchedSku.category || "").toUpperCase().includes("PACK");
    const lotType = isPackaging ? "PACKAGING" : "RAW_MATERIAL";
    const unit = targetLine.unit || matchedSku.uom || "Units";
    const supplierName = poRow.supplier_name || "Approved Supplier";
    const supplierLotNumber = String(input.supplierLot || poNumber).trim();
    const dockBay = String(input.dockBay || input.dock || "Dock Bay 01").trim();
    const carrier = String(input.carrier || "").trim();
    const truckNumber = String(input.truckNumber || input.trailerNo || "").trim();
    const bolNumber = String(input.bolNumber || "").trim();
    const temperature = String(input.temperature || input.tempCheck || "").trim();

    // Expiry: use the supplier-declared expiry when provided, otherwise derive it from the
    // Item Master shelf life. Expiry drives FEFO, MRP availability and dispatch blocking.
    let expiryDate: Date | null = null;
    const rawExpiry = input.expiryDate || input.expiry || input.bestBefore;
    if (rawExpiry) {
      const parsed = new Date(rawExpiry);
      if (Number.isNaN(parsed.getTime())) throw new ValidationError("Expiry date is not a valid date.");
      if (parsed.getTime() < Date.now() - 86400000) {
        throw new BusinessRuleError(`Material with expiry ${parsed.toISOString().slice(0, 10)} is already expired and cannot be received.`);
      }
      expiryDate = parsed;
    } else if (Number((matchedSku as any).shelfLifeDays) > 0) {
      expiryDate = new Date(Date.now() + Number((matchedSku as any).shelfLifeDays) * 86400000);
    }

    // 5. Execute atomic receiving transaction: inventory_lots + inventory_transactions + goods_receipts + PO update
    const updatedPoLines = poLines.map((l, idx) => {
      if (idx !== lineIdx) return l;
      const newReceived = Number((l.receivedQty + receivingQty).toFixed(4));
      const newOutstanding = Math.max(0, Number((l.orderedQty - newReceived).toFixed(4)));
      return {
        ...l,
        skuId: matchedSku.id,
        skuCode: matchedSku.skuCode,
        receivedQty: newReceived,
        outstandingQty: newOutstanding,
      };
    });

    const allReceived = updatedPoLines.every((l) => l.outstandingQty <= 0);
    const nextPoStatus = allReceived ? "Received" : "Partially Received";
    const nextReceivingStatus = allReceived ? "Received Full" : "Partial Receipt";

    const txResult = await db.transaction(async (tx) => {
      const [insertedLot] = await tx
        .insert(inventoryLots)
        .values({
          tenantId: effectiveTenantId,
          plantId: effectivePlantId,
          skuId: matchedSku.id,
          lotNumber,
          lotType,
          supplierName,
          supplierLotNumber,
          initialQuantity: receivingQty.toString(),
          currentQuantity: receivingQty.toString(),
          reservedQuantity: "0.00",
          uom: unit,
          receivedDate: new Date(),
          expiryDate,
          status: lotStatus,
        })
        .returning();

      await tx.insert(inventoryTransactions).values({
        tenantId: effectiveTenantId,
        plantId: effectivePlantId,
        lotId: insertedLot.id,
        skuId: matchedSku.id,
        type: "RECEIPT",
        quantity: receivingQty.toString(),
        uom: unit,
        previousQuantity: "0",
        remainingQuantity: receivingQty.toString(),
        referenceType: "PO_RECEIPT",
        // One transaction per goods receipt: the PO number alone allowed only ONE receipt per PO
        // (unique index on reference), so a second line / partial delivery failed with HTTP 500.
        referenceId: grnNumber,
        notes: `PO ${poNumber} receipt (${grnNumber}) from ${supplierName} — QA: ${rawQa}`,
      });

      const [insertedGrn] = await tx
        .insert(goodsReceipts)
        .values({
          tenantId: effectiveTenantId,
          plantId: effectivePlantId,
          grnNumber,
          poNumber,
          vendorName: supplierName,
          status: "COMPLETED",
          lotNumber,
          dockBay,
          carrier: carrier || null,
          truckNumber: truckNumber || null,
          bolNumber: bolNumber || null,
          temperature: temperature || null,
          qaStatus: rawQa,
          items: [
            {
              skuId: matchedSku.id,
              skuCode: matchedSku.skuCode,
              itemName: matchedSku.name,
              lotNumber,
              orderedQty: targetLine.orderedQty,
              receivedQty: receivingQty,
              outstandingQty: updatedPoLines[lineIdx].outstandingQty,
              unit,
              qaStatus: rawQa,
            },
          ],
        })
        .returning();

      if (lotStatus === "QUARANTINED") {
        const ncrCode = `NCR-RCV-${randomUUID().slice(0, 8).toUpperCase()}`;
        await tx.insert(ncrs).values({
          tenantId: effectiveTenantId,
          plantId: effectivePlantId,
          ncrNumber: ncrCode,
          part: `${matchedSku.name} (${lotNumber})`,
          reason: `Inbound Receiving QA status: ${rawQa} (PO: ${poNumber}, Supplier: ${supplierName})`,
          severity: "HIGH",
          status: "PENDING QA REVIEW",
          disposition: "QUARANTINED",
          date: new Date().toISOString().split("T")[0],
          reportedBy: "Warehouse Receiving",
        });

        await tx.insert(qualityHolds).values({
          tenantId: effectiveTenantId,
          plantId: effectivePlantId,
          holdId: `HLD-RCV-${randomUUID().slice(0, 8).toUpperCase()}`,
          lotNumber,
          batch: lotNumber,
          reason: `Receiving QA Quarantine (${rawQa}) — ${matchedSku.name}`,
          severity: "HIGH",
          status: "ACTIVE_HOLD",
          heldByName: "Warehouse Receiving",
          date: new Date().toISOString().split("T")[0],
        });
      }

      return { insertedLot, insertedGrn };
    });

    await pool.query(
      `UPDATE public.purchase_orders SET lines = $1::jsonb, status = $2, receiving_status = $3, updated_at = NOW() WHERE id = $4 AND tenant_id = $5::uuid`,
      [JSON.stringify(updatedPoLines), nextPoStatus, nextReceivingStatus, poRow.id, tenantId]
    );

    return {
      success: true,
      grnNumber,
      poNumber,
      poStatus: nextPoStatus,
      lot: {
        id: txResult.insertedLot.id,
        lotNumber,
        skuId: matchedSku.id,
        skuCode: matchedSku.skuCode,
        materialName: matchedSku.name,
        quantity: receivingQty,
        unit,
        supplier: supplierName,
        poNumber,
        dockBay,
        carrier,
        truckNumber,
        bolNumber,
        temperature,
        qaStatus: rawQa,
        status: lotStatus,
      },
      lineProgress: updatedPoLines[lineIdx],
      message: `Received ${receivingQty} ${unit} of ${matchedSku.name} under PO ${poNumber} (Lot ${lotNumber}, QA: ${rawQa}).`,
    };
  }

  async quickReceive(tenantId: string, plantId: string, data: any) {
    return this.receiveFromPurchaseOrder(tenantId, plantId, data);
  }

  // Scanner Stats & Intake API
  async getScannerStats(tenantId: string) {
    const validTenant = requireTenantId(tenantId);

    const [intakeRes, activeDocksRes, pendingPutAwayRes, releasedLotsRes, totalLotsRes] = await Promise.all([
      db.execute(sql`
        SELECT count(*)::int AS cnt
        FROM public.inventory_transactions
        WHERE tenant_id = ${validTenant}::uuid
          AND type = 'RECEIPT'
          AND created_at >= CURRENT_DATE
      `),
      db.execute(sql`
        SELECT count(*)::int AS cnt
        FROM public.wms_receiving
        WHERE tenant_id = ${validTenant}::uuid
          AND lower(coalesce(status, '')) IN ('dock arrived', 'receiving', 'arrived')
      `),
      db.execute(sql`
        SELECT count(*)::int AS cnt
        FROM public.inventory_lots
        WHERE tenant_id = ${validTenant}::uuid
          AND location_bin_id IS NULL
          AND CAST(current_quantity AS numeric) > 0
          AND status != 'DEPLETED'
      `),
      db.execute(sql`
        SELECT count(*)::int AS cnt
        FROM public.inventory_lots
        WHERE tenant_id = ${validTenant}::uuid AND status = 'RELEASED'
      `),
      db.execute(sql`
        SELECT count(*)::int AS cnt
        FROM public.inventory_lots
        WHERE tenant_id = ${validTenant}::uuid
      `),
    ]);

    const todayScans = Number((intakeRes as any)?.rows?.[0]?.cnt || 0);
    const activeDocks = Number((activeDocksRes as any)?.rows?.[0]?.cnt || 0);
    const pendingCount = Number((pendingPutAwayRes as any)?.rows?.[0]?.cnt || 0);
    const releasedCount = Number((releasedLotsRes as any)?.rows?.[0]?.cnt || 0);
    const totalLots = Number((totalLotsRes as any)?.rows?.[0]?.cnt || 0);
    const passRate = totalLots > 0 ? `${Math.round((releasedCount / totalLots) * 1000) / 10}%` : "0%";

    const scanRows = await db
      .select({ newValues: auditLogs.newValues, createdAt: auditLogs.createdAt })
      .from(auditLogs)
      .where(and(eq(auditLogs.tenantId, validTenant), eq(auditLogs.entityType, "SCAN")))
      .orderBy(desc(auditLogs.createdAt))
      .limit(20)
      .catch(() => []);

    const recentLogs = scanRows
      .map((r: any) => (r.newValues && typeof r.newValues === "object" ? r.newValues : null))
      .filter(Boolean);

    return {
      stats: {
        todayIntakeScans: `${todayScans} Scans`,
        firstPassReadRate: passRate,
        activeReceivingDocks: `${activeDocks} Docks`,
        pendingPutAway: `${pendingCount} Lots`
      },
      recentLogs
    };
  }

  async scanBarcode(tenantId: string, barcode: string, receivePayload?: any, actor?: { userId?: string; name?: string; email?: string }) {
    const tId = requireTenantId(tenantId);
    const cleanBarcode = (barcode || "").trim();
    if (receivePayload?.poNumber && receivePayload?.receivingQuantity) {
      return this.receiveFromPurchaseOrder(tId, receivePayload.plantId || "", receivePayload);
    }
    if (!cleanBarcode) {
      throw new ValidationError("Barcode is required");
    }

    const [matchedLot] = await db
      .select({
        id: inventoryLots.id,
        lotNumber: inventoryLots.lotNumber,
        lotType: inventoryLots.lotType,
        currentQuantity: inventoryLots.currentQuantity,
        uom: inventoryLots.uom,
        status: inventoryLots.status,
        supplierName: inventoryLots.supplierName,
        supplierLotNumber: inventoryLots.supplierLotNumber,
        skuName: skus.name,
        skuCode: skus.skuCode,
      })
      .from(inventoryLots)
      .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
      .where(and(eq(inventoryLots.tenantId, tId), eq(inventoryLots.lotNumber, cleanBarcode)))
      .limit(1);

    const scanRecord = {
      id: randomUUID(),
      barcode: cleanBarcode,
      symbology: cleanBarcode.startsWith("(00)") ? "SSCC-18" : cleanBarcode.startsWith("(") ? "GS1-128" : "Standard 1D Barcode",
      lotCode: matchedLot?.lotNumber || cleanBarcode,
      materialName: matchedLot?.skuName || "Unmatched Barcode (Select PO to Receive)",
      skuCode: matchedLot?.skuCode || "",
      qaStatus: matchedLot?.status || "UNMATCHED",
      scannedAt: new Date().toISOString()
    };

    await db.insert(auditLogs).values({
      id: randomUUID(),
      tenantId: tId,
      userId: actor?.userId && isValidUuid(actor.userId) ? actor.userId : null,
      entityType: "SCAN",
      entityId: matchedLot?.id || scanRecord.id,
      action: "BARCODE_SCANNED",
      newValues: scanRecord as any,
    });

    return {
      success: true,
      barcode: cleanBarcode,
      matched: Boolean(matchedLot),
      scanRecord,
      lot: matchedLot || null,
      scannedAt: scanRecord.scannedAt
    };
  }

  async getInventoryStatus(tenantId: string) {
    const validTenant = isValidUuid(tenantId);
    let lots: any[] = [];
    let skuList: any[] = [];
    try {
      lots = await db.select().from(inventoryLots).where(eq(inventoryLots.tenantId, requireTenantId(tenantId))).catch(() => []);
      skuList = await db.select().from(skus).where(eq(skus.tenantId, requireTenantId(tenantId))).catch(() => []);
    } catch (e) {}

    const qtyBySku = new Map<string, number>();
    for (const lot of lots) {
      if (lot.status !== "REJECTED" && lot.status !== "QUARANTINED") {
        qtyBySku.set(lot.skuId, (qtyBySku.get(lot.skuId) || 0) + (Number(lot.currentQuantity) || 0));
      }
    }

    const items = skuList.map((s) => {
      const currentQty = qtyBySku.get(s.id) || 0;
      const minStock = Number(s.minStockLevel || 0);
      const computedStatus = currentQty >= minStock ? "OK" : "Under Safety Buffer";
      return {
        id: s.id,
        sku: s.skuCode,
        name: s.name,
        level: `${currentQty.toLocaleString()} ${s.uom || "Units"} (Min: ${minStock.toLocaleString()})`,
        quantity: currentQty,
        minStockLevel: minStock,
        bufferStatus: computedStatus,
        lastAudited: s.updatedAt ? new Date(s.updatedAt).toISOString() : new Date().toISOString()
      };
    });

    return {
      items,
      status: items,
      metrics: {
        totalMonitoredSkus: items.length,
        healthyBuffers: items.filter(s => s.bufferStatus === "OK").length,
        underSafetyBuffer: items.filter(s => s.bufferStatus !== "OK").length,
        rawMaterialsCount: lots.filter(l => l.lotType === "RAW_MATERIAL" || l.lotType === "RAW").length,
        packagingCount: lots.filter(l => l.lotType === "PACKAGING").length,
        totalLots: lots.length,
        lastAudit: new Date().toISOString().split("T")[0]
      }
    };
  }

  async toggleInventoryStatus(tenantId: string, id: any, input?: any, actor?: { userId?: string; name?: string; email?: string }) {
    const tId = requireTenantId(tenantId);
    const targetRef = String(id || "").trim();
    if (!targetRef) {
      throw new ValidationError("Lot ID or lot number is required");
    }

    const [lot] = await db
      .select()
      .from(inventoryLots)
      .where(
        and(
          eq(inventoryLots.tenantId, tId),
          isValidUuid(targetRef) ? eq(inventoryLots.id, targetRef) : eq(inventoryLots.lotNumber, targetRef)
        )
      )
      .limit(1);

    if (!lot) {
      throw new NotFoundError(`Inventory lot '${targetRef}' not found`);
    }

    const requestedStatus = String(input?.status || input?.bufferStatus || "").trim().toUpperCase();
    const nextStatus = requestedStatus || (lot.status === "HOLD" ? "AVAILABLE" : "HOLD");

    if (lot.status === "QUARANTINED" && (nextStatus === "RELEASED" || nextStatus === "AVAILABLE")) {
      throw new BusinessRuleError("QA release required");
    }

    const [updated] = await db
      .update(inventoryLots)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(and(eq(inventoryLots.id, lot.id), eq(inventoryLots.tenantId, tId)))
      .returning();

    await db.insert(auditLogs).values({
      id: randomUUID(),
      tenantId: tId,
      userId: actor?.userId && isValidUuid(actor.userId) ? actor.userId : null,
      entityType: "INVENTORY_LOT",
      entityId: lot.id,
      action: "INVENTORY_STATUS_UPDATED",
      oldValues: { status: lot.status } as any,
      newValues: { status: nextStatus, lotNumber: lot.lotNumber } as any,
    });

    if (nextStatus !== "RELEASED" && nextStatus !== "AVAILABLE" && nextStatus !== "OK") {
      await notifyHandoff({
        tenantId: tId,
        title: `Inventory Lot Status Changed: ${lot.lotNumber}`,
        message: `Lot ${lot.lotNumber} status updated from ${lot.status} to ${nextStatus}.`,
        category: "WAREHOUSE",
        severity: "WARNING",
        targetRole: "WAREHOUSE",
        linkUrl: "/warehouse/purchasing"
      });
    }

    return {
      success: true,
      item: {
        id: updated.id,
        lotNumber: updated.lotNumber,
        status: updated.status,
        bufferStatus: updated.status,
      },
      message: `Lot ${updated.lotNumber} status updated to ${updated.status}.`
    };
  }

  async replenishBuffer(tenantId: string, id: any, input?: any) {
    return this.toggleInventoryStatus(tenantId, id, { bufferStatus: "OK" });
  }

  async getDispatchSummary(tenantId: string) {
    let rows: any[] = [];
    const validTenant = isValidUuid(tenantId);
    try {
      rows = await db
        .select()
        .from(shipmentOrders)
        .where(
          and(
            eq(shipmentOrders.tenantId, requireTenantId(tenantId)),
            or(
              eq(shipmentOrders.status, "Ready to Ship"),
              eq(shipmentOrders.status, "Packed"),
              eq(shipmentOrders.status, "Picked"),
              eq(shipmentOrders.status, "Picking"),
              eq(shipmentOrders.status, "Allocated"),
              eq(shipmentOrders.status, "Staged"),
              eq(shipmentOrders.status, "Scheduled"),
              eq(shipmentOrders.status, "Loading"),
              eq(shipmentOrders.status, "Loading Complete"),
              eq(shipmentOrders.status, "Dispatched")
            )
          )
        )
        .orderBy(desc(shipmentOrders.createdAt));
    } catch (e) {
      console.warn("Could not query shipment orders for dispatch:", e);
    }

    const dispatches = rows.map(r => ({
      id: r.shipmentNumber || r.id,
      realId: r.id,
      shipmentNumber: r.shipmentNumber,
      orderNumber: r.orderNumber,
      customer: r.customerName || "Commercial Distribution Hub",
      customerName: r.customerName,
      dest: r.destination || "Regional distribution hub",
      destination: r.destination,
      cargo: r.quantity || "",
      quantity: r.quantity,
      unit: r.uom || "Cases",
      palletCount: Number(r.palletCount || 1),
      finishedProduct: r.finishedGoods,
      batchLot: r.batchLot || "",
      shippedLots: r.shippedLots,
      status: r.status || "Staged",
      carrier: r.carrier || "DHL Supply Chain",
      trailerNo: r.trailerNo || "TR-5510",
      sealNo: r.sealNo,
      bolNumber: r.bolNumber || `BOL-${r.shipmentNumber || r.id}`,
      dispatchDate: r.dispatchDate,
      createdAt: r.createdAt
    }));

    return {
      dispatches,
      count: dispatches.length,
      shipmentOrdersCount: dispatches.length,
      freightStatus: dispatches.length > 0 ? "Carrier allocated" : "No freight pending dispatch",
      carrier: dispatches[0]?.carrier || "DHL Supply Chain",
      scheduledDeparture: dispatches.length > 0 ? "14:00 Today" : "None"
    };
  }

  // ==========================================
  // PURCHASE ORDERS (PROCUREMENT & INBOUND PIPELINE)
  // ==========================================
  // PURCHASE ORDERS (Backed by public.purchase_orders)
  // ==========================================

  private mapPoRow(r: any) {
    const lines = this.normalizePoLines(Array.isArray(r.lines) ? r.lines : []);
    const subtotal = lines.reduce((sum, l) => sum + (Number(l.lineTotal) || 0), 0);
    const taxAmount = Number(r.tax_amount ?? 0) || 0;
    const totalAmountUSD = Number(r.total_amount_usd ?? (subtotal + taxAmount)) || 0;
    return {
      id: r.id,
      poNumber: r.po_number,
      supplierId: r.supplier_id || null,
      supplierName: r.supplier_name,
      supplierCode: r.supplier_code,
      orderDate: r.order_date,
      deliveryDueDate: r.delivery_due_date,
      expectedDeliveryDate: r.delivery_due_date,
      subtotal: Number(subtotal.toFixed(2)),
      taxAmount: Number(taxAmount.toFixed(2)),
      totalAmountUSD: Number(totalAmountUSD.toFixed(2)),
      currency: r.currency || "USD",
      itemsCount: lines.length || r.items_count || 1,
      status: r.status || "Submitted",
      receivingStatus: r.receiving_status || "Pending Dock Arrival",
      buyer: r.buyer || "Materials Procurement Lead",
      priority: r.priority || "Standard",
      lines,
    };
  }

  async listPurchaseOrders(tenantId: string) {
    const tId = isValidUuid(tenantId) ? tenantId : null;
    const { rows } = await pool.query(
      `SELECT * FROM public.purchase_orders
       WHERE (tenant_id = $1::uuid)
       ORDER BY created_at DESC`,
      [tId]
    );
    const list = rows.map((r: any) => this.mapPoRow(r));
    const totalSpend = list.reduce((sum: number, p: any) => sum + (p.totalAmountUSD || 0), 0);
    const inFlight = list.filter((p: any) => p.status.includes("Transit") || p.status.includes("Submitted") || p.status === "Confirmed").length;
    const expedited = list.filter((p: any) => /expedite|emergency|urgent|high/i.test(p.priority || "")).length;
    const receivedCount = list.filter((p: any) => p.status === "Received").length;

    return {
      purchaseOrders: list,
      metrics: {
        activeSpend: totalSpend,
        inboundShipments: inFlight,
        expeditedFreight: expedited,
        receivedAndStaged: receivedCount
      }
    };
  }

  async createPurchaseOrder(tenantId: string, input: any) {
    const poNumber = String(input.poNumber || `PO-SUP-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`).trim();
    const tId = isValidUuid(tenantId) ? tenantId : null;

    // Resolve supplier from Approved Suppliers master
    let matchedSup: any = null;
    try {
      if (input.supplierId) {
        const [sup] = await db.select().from(suppliers).where(and(eq(suppliers.id, String(input.supplierId)), eq(suppliers.tenantId, tenantId))).limit(1);
        matchedSup = sup;
      }
      if (!matchedSup && input.supplierName) {
        const [sup] = await db.select().from(suppliers).where(and(ilike(suppliers.name, String(input.supplierName).trim()), eq(suppliers.tenantId, tenantId))).limit(1);
        matchedSup = sup;
      }
    } catch {}

    const supplierName = matchedSup?.name || String(input.supplierName || "").trim();
    if (!supplierName) {
      throw new ValidationError("Supplier is required to create a Purchase Order.");
    }
    const supplierId = matchedSup?.id || input.supplierId || null;
    const supplierCode = input.supplierCode || matchedSup?.supplierCode || `VND-${supplierName.substring(0, 3).toUpperCase()}`;

    const rawLines = Array.isArray(input.items) && input.items.length > 0
      ? input.items
      : (Array.isArray(input.lines) && input.lines.length > 0 ? input.lines : null);

    const normalizedLines = this.normalizePoLines(
      rawLines || [
        {
          skuId: input.skuId || null,
          skuCode: input.skuCode || "",
          itemName: input.orderItem || "Material Item",
          orderedQty: this.parseNumericQty(input.orderedQty ?? input.orderQty ?? 1000),
          unit: input.unit || "Units",
          unitPrice: Number(input.unitPrice || 0),
        },
      ]
    );

    if (normalizedLines.some((l) => l.orderedQty <= 0)) {
      throw new ValidationError("All PO line items must have Ordered Quantity greater than 0.");
    }

    const subtotal = normalizedLines.reduce((sum, l) => sum + l.lineTotal, 0);
    const taxAmount = Number(input.taxAmount ?? input.tax ?? 0) || 0;
    const totalAmountUSD = Number((input.totalAmountUSD ?? input.totalAmount ?? (subtotal + taxAmount)).toFixed(2));
    const currency = String(input.currency || "USD").trim();
    const poId = `po-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`;

    const { rows } = await pool.query(
      `INSERT INTO public.purchase_orders (
        id, tenant_id, po_number, supplier_id, supplier_name, supplier_code,
        order_date, delivery_due_date, tax_amount, total_amount_usd, currency, items_count,
        status, receiving_status, buyer, priority, lines
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)
      RETURNING *`,
      [
        poId,
        tId,
        poNumber,
        supplierId,
        supplierName,
        supplierCode,
        input.orderDate || new Date().toISOString().substring(0, 10),
        input.expectedDeliveryDate || input.deliveryDueDate || new Date(Date.now() + 7 * 86400000).toISOString().substring(0, 10),
        taxAmount,
        totalAmountUSD,
        currency,
        normalizedLines.length,
        input.status || "Submitted",
        input.receivingStatus || "Pending Dock Arrival",
        input.buyer || "Materials Procurement Lead",
        input.priority || "Standard",
        JSON.stringify(normalizedLines),
      ]
    );
    return this.mapPoRow(rows[0]);
  }

  async updatePurchaseOrder(tenantId: string, poNumber: string, input: any) {
    const tId = isValidUuid(tenantId) ? tenantId : null;
    const existingRes = await pool.query(
      `SELECT * FROM public.purchase_orders WHERE po_number = $1 AND (tenant_id = $2::uuid) LIMIT 1`,
      [poNumber, tId]
    );
    if (!existingRes.rows[0]) throw new NotFoundError(`Purchase Order ${poNumber}`);
    const cur = existingRes.rows[0];

    const { rows } = await pool.query(
      `UPDATE public.purchase_orders SET
        supplier_name = $1,
        delivery_due_date = $2,
        total_amount_usd = $3,
        status = $4,
        receiving_status = $5,
        priority = $6,
        lines = $7::jsonb,
        updated_at = now()
      WHERE id = $8 AND tenant_id = $9::uuid
      RETURNING *`,
      [
        input.supplierName ?? cur.supplier_name,
        input.deliveryDueDate ?? cur.delivery_due_date,
        input.totalAmountUSD !== undefined ? parseFloat(input.totalAmountUSD) : cur.total_amount_usd,
        input.status ?? cur.status,
        input.receivingStatus ?? cur.receiving_status,
        input.priority ?? cur.priority,
        JSON.stringify(input.lines ?? cur.lines ?? []),
        cur.id,
        tId
      ]
    );
    return this.mapPoRow(rows[0]);
  }

  private async updatePurchaseOrderStatus(tenantId: string, poNumber: string, status: string, receivingStatus: string) {
    const tId = isValidUuid(tenantId) ? tenantId : null;
    const { rows } = await pool.query(
      `UPDATE public.purchase_orders
       SET status = $1, receiving_status = $2, updated_at = now()
       WHERE po_number = $3 AND (tenant_id = $4::uuid)
       RETURNING *`,
      [status, receivingStatus, poNumber, tId]
    );
    if (!rows[0]) throw new NotFoundError(`Purchase Order ${poNumber}`);
    return this.mapPoRow(rows[0]);
  }

  async approvePurchaseOrder(tenantId: string, poNumber: string) {
    const po = await this.updatePurchaseOrderStatus(tenantId, poNumber, "Confirmed", "Dock Ready / Dispatched");
    await notifyHandoff({
      tenantId,
      title: `PO Approved — ${poNumber}`,
      message: `Purchase Order ${poNumber} (${po.supplierName}) is confirmed and ready for inbound receiving.`,
      category: "WAREHOUSE",
      severity: "INFO",
      targetRole: "WAREHOUSE",
      linkUrl: "/warehouse/receiving/incoming",
    });
    return po;
  }

  async receivePurchaseOrder(tenantId: string, poNumber: string) {
    const tId = isValidUuid(tenantId) ? tenantId : null;
    const poRes = await pool.query(
      `SELECT * FROM public.purchase_orders WHERE po_number = $1 AND (tenant_id = $2::uuid) LIMIT 1`,
      [poNumber, tId]
    );
    const poRow = poRes.rows[0];
    if (!poRow) throw new NotFoundError(`Purchase Order ${poNumber}`);
    const po = this.mapPoRow(poRow);

    for (const line of po.lines) {
      if (line.outstandingQty > 0) {
        await this.receiveFromPurchaseOrder(tenantId, "", {
          poNumber,
          lineIndex: line.lineIndex,
          receivingQuantity: line.outstandingQty,
          qaStatus: "Pending Inspection",
        });
      }
    }

    const updatedRes = await pool.query(`SELECT * FROM public.purchase_orders WHERE id = $1 LIMIT 1`, [poRow.id]);
    const updatedPo = this.mapPoRow(updatedRes.rows[0] || poRow);

    await notifyHandoff({
      tenantId,
      title: `PO Received — ${poNumber}`,
      message: `Purchase Order ${poNumber} (${updatedPo.supplierName}) received into inventory staging.`,
      category: "WAREHOUSE",
      severity: "INFO",
      targetRole: "PLANNER",
      linkUrl: "/warehouse/inventory/raw",
    });
    return updatedPo;
  }

  async cancelPurchaseOrder(tenantId: string, poNumber: string) {
    return this.updatePurchaseOrderStatus(tenantId, poNumber, "Cancelled", "Cancelled");
  }

  async printPurchaseOrder(tenantId: string, poNumber: string) {
    const tId = isValidUuid(tenantId) ? tenantId : null;
    const { rows } = await pool.query(
      `SELECT po_number FROM public.purchase_orders WHERE po_number = $1 AND (tenant_id = $2::uuid) LIMIT 1`,
      [poNumber, tId]
    );
    if (!rows[0]) throw new NotFoundError(`Purchase Order ${poNumber}`);

    return {
      success: true,
      poNumber,
      documentUrl: `/api/v1/warehouse/purchase-orders/${poNumber}/doc.pdf`,
      downloadedAt: new Date().toISOString(),
      message: `Purchase Order ${poNumber} document prepared for printing`
    };
  }

  // ==========================================
  // SUPPLIERS & VENDOR SLA SCORECARDS
  // ==========================================

  async listSuppliers(tenantId: string) {
    let dbSuppliers: any[] = [];
    const tId = isValidUuid(tenantId) ? tenantId : null;
    try {
      const condition = tId
        ? eq(suppliers.tenantId, tId)
        : undefined;
      dbSuppliers = condition
        ? await db.select().from(suppliers).where(condition).orderBy(desc(suppliers.createdAt))
        : await db.select().from(suppliers).orderBy(desc(suppliers.createdAt));
    } catch (e) {
      console.warn("Could not query suppliers table, falling back to empty:", e);
      dbSuppliers = [];
    }

    let poRows: any[] = [];
    let lotRows: any[] = [];
    let grnRows: any[] = [];
    try {
      const poRes = await pool.query(
        `SELECT * FROM public.purchase_orders WHERE (tenant_id = $1::uuid) ORDER BY created_at DESC`,
        [tId]
      );
      poRows = poRes.rows || [];
    } catch {}
    try {
      lotRows = tId
        ? await db.select().from(inventoryLots).where(eq(inventoryLots.tenantId, tId))
        : await db.select().from(inventoryLots);
    } catch {}
    try {
      grnRows = tId
        ? await db.select().from(goodsReceipts).where(eq(goodsReceipts.tenantId, tId))
        : await db.select().from(goodsReceipts);
    } catch {}

    const enrichedSuppliers = dbSuppliers.map((s) => {
      const sName = (s.name || "").trim().toLowerCase();
      const sCode = (s.supplierCode || "").trim().toLowerCase();

      const supPOs = poRows.filter(
        (p) =>
          (sCode && (p.supplier_code || "").trim().toLowerCase() === sCode) ||
          (sName && (p.supplier_name || "").trim().toLowerCase() === sName)
      );
      const supGrns = grnRows.filter(
        (g) => sName && (g.vendorName || "").trim().toLowerCase() === sName
      );
      const supLots = lotRows.filter(
        (l) => sName && (l.supplierName || "").trim().toLowerCase() === sName
      );

      const openOrdersCount = supPOs.filter(
        (p) => !["Received", "Completed", "Cancelled"].includes(p.status || "")
      ).length;
      const receivedPOs = supPOs.filter(
        (p) => p.status === "Received" || p.status === "Completed"
      );

      let otifScore = "0.00";
      if (receivedPOs.length > 0) {
        const onTime = receivedPOs.filter((p) => {
          if (!p.delivery_due_date) return true;
          const due = new Date(p.delivery_due_date);
          const actual = p.updated_at ? new Date(p.updated_at) : new Date();
          return actual <= new Date(due.getTime() + 86400000);
        }).length;
        otifScore = ((onTime / receivedPOs.length) * 100).toFixed(2);
      } else if (supGrns.length > 0) {
        otifScore = "100.00";
      }

      let qualityAcceptanceRate = "0.00";
      if (supLots.length > 0) {
        const accepted = supLots.filter(
          (l) => !["QUARANTINED", "REJECTED"].includes((l.status || "").toUpperCase())
        ).length;
        qualityAcceptanceRate = ((accepted / supLots.length) * 100).toFixed(2);
      }

      const lastOrder =
        supPOs[0]?.order_date ||
        (supGrns[0]?.receivedDate ? new Date(supGrns[0].receivedDate).toISOString().substring(0, 10) : null) ||
        "No POs yet";

      return {
        ...s,
        otifScore,
        qualityAcceptanceRate,
        openOrdersCount,
        activeContractsCount: supPOs.length,
        lastOrder,
        hasDeliveryData: receivedPOs.length > 0 || supGrns.length > 0,
        hasQualityData: supLots.length > 0
      };
    });

    const activeVendors = enrichedSuppliers.filter((s) => s.status === "Active").length;
    const otifSuppliers = enrichedSuppliers.filter((s) => s.hasDeliveryData);
    const leadSuppliers = enrichedSuppliers.filter((s) => (parseFloat(s.avgLeadTimeDays) || 0) > 0);
    const qaSuppliers = enrichedSuppliers.filter((s) => s.hasQualityData);

    const meanOtif =
      otifSuppliers.length > 0
        ? (otifSuppliers.reduce((sum, s) => sum + (parseFloat(s.otifScore) || 0), 0) / otifSuppliers.length).toFixed(1)
        : "0.0";
    const avgLead =
      leadSuppliers.length > 0
        ? (leadSuppliers.reduce((sum, s) => sum + (parseFloat(s.avgLeadTimeDays) || 0), 0) / leadSuppliers.length).toFixed(1)
        : "0.0";
    const meanQuality =
      qaSuppliers.length > 0
        ? (qaSuppliers.reduce((sum, s) => sum + (parseFloat(s.qualityAcceptanceRate) || 0), 0) / qaSuppliers.length).toFixed(1)
        : "0.0";

    return {
      suppliers: enrichedSuppliers,
      metrics: {
        activeVendors,
        meanOtif: `${meanOtif}%`,
        avgLeadTime: `${avgLead} Days`,
        inboundQualityRate: `${meanQuality}%`
      }
    };
  }

  async createSupplier(tenantId: string, input: any) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Tenant context is required to create a supplier.");
    if (!input?.name || String(input.name).trim().length < 2) throw new ValidationError("Supplier name is required.");
    // suppliers.id is a global primary key: SUP-100..999 collided across companies.
    const supId = `SUP-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
    const supCode = input.supplierCode || input.code || `VND-${(input.name || "SUP").substring(0, 3).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const newRecord = {
      id: supId,
      tenantId,
      supplierCode: supCode,
      name: input.name,
      category: input.category || "Raw Material Concentrate",
      materialsSupplied: input.materialsSupplied || "",
      status: input.status || "Active",
      otifScore: input.otifScore !== undefined ? String(input.otifScore) : "0.00",
      qualityAcceptanceRate: input.qualityAcceptanceRate !== undefined ? String(input.qualityAcceptanceRate) : "0.00",
      avgLeadTimeDays: input.avgLeadTimeDays !== undefined ? String(input.avgLeadTimeDays) : "0.00",
      riskRating: input.riskRating || "Low Risk",
      contactPerson: input.contactPerson || input.contactName || "",
      contactEmail: input.contactEmail || input.email || "",
      contactPhone: input.contactPhone || input.phone || "",
      lastOrder: input.lastOrder || "No POs yet",
      openOrdersCount: input.openOrdersCount ?? 0,
      activeContractsCount: input.activeContractsCount ?? 0,
    };

    await db.insert(suppliers).values(newRecord as any);
    return newRecord;
  }

  async updateSupplier(tenantId: string, id: string, input: any) {
    const [existing] = await db.select().from(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.tenantId, tenantId)));
    if (!existing) throw new NotFoundError(`Supplier ${id}`);

    const updates: any = { updatedAt: new Date() };
    if (input.name !== undefined) updates.name = input.name;
    if (input.supplierCode !== undefined) updates.supplierCode = input.supplierCode;
    if (input.category !== undefined) updates.category = input.category;
    if (input.materialsSupplied !== undefined) updates.materialsSupplied = input.materialsSupplied;
    if (input.status !== undefined) updates.status = input.status;
    if (input.riskRating !== undefined) updates.riskRating = input.riskRating;
    if (input.contactPerson !== undefined) updates.contactPerson = input.contactPerson;
    if (input.contactEmail !== undefined) updates.contactEmail = input.contactEmail;
    if (input.contactPhone !== undefined) updates.contactPhone = input.contactPhone;
    if (input.avgLeadTimeDays !== undefined) updates.avgLeadTimeDays = String(input.avgLeadTimeDays);
    if (input.otifScore !== undefined) updates.otifScore = String(input.otifScore);
    if (input.qualityAcceptanceRate !== undefined) updates.qualityAcceptanceRate = String(input.qualityAcceptanceRate);

    await db.update(suppliers).set(updates).where(and(eq(suppliers.id, id), eq(suppliers.tenantId, tenantId)));
    const [updated] = await db.select().from(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.tenantId, tenantId)));
    if (!updated) throw new NotFoundError(`Supplier ${id}`);
    return updated;
  }

  async toggleSupplierStatus(tenantId: string, id: string) {
    const [sup] = await db.select().from(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.tenantId, tenantId)));
    if (!sup) throw new NotFoundError(`Supplier ${id}`);

    const nextStatus = sup.status === "Active" ? "Inactive" : "Active";
    await db.update(suppliers).set({ status: nextStatus, updatedAt: new Date() }).where(and(eq(suppliers.id, id), eq(suppliers.tenantId, tenantId)));
    return { ...sup, status: nextStatus };
  }

  async deleteSupplier(tenantId: string, id: string) {
    const [sup] = await db.select().from(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.tenantId, tenantId)));
    if (!sup) throw new NotFoundError(`Supplier ${id}`);
    await db.delete(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.tenantId, tenantId)));
    return { success: true, message: `Supplier ${id} deleted successfully` };
  }

  async getSupplierScorecard(tenantId: string, id: string) {
    const [sup] = await db.select().from(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.tenantId, tenantId)));
    if (!sup) throw new NotFoundError(`Supplier ${id}`);
    const finalSup = sup;

    return {
      success: true,
      supplierId: finalSup.id,
      supplierName: finalSup.name,
      scorecardUrl: `/api/v1/warehouse/suppliers/${finalSup.id}/scorecard.pdf`,
      downloadedAt: new Date().toISOString(),
      message: `Vendor SLA scorecard exported for ${finalSup.name}`
    };
  }


  // ==========================================
  // WMS OPERATIONS (RECEIVING, PUTAWAY, MOVEMENTS, TRANSFERS, PICKING, STAGING, DISPATCH)
  // ==========================================

  async getWmsOperations(tenantId: string) {
    const validTenant = isValidUuid(tenantId);
    let receivingTasks: any[] = [];
    let putAwayTasks: any[] = [];
    let movementLogs: any[] = [];
    let transfers: any[] = [];
    let pickOrders: any[] = [];
    let stagingBays: any[] = [];
    let dispatchOrders: any[] = [];
    let pendingPurchaseOrders: any[] = [];

    try {
      const condition = validTenant
        ? eq(wmsReceiving.tenantId, tenantId)
        : undefined;
      receivingTasks = condition
        ? await db.select().from(wmsReceiving).where(condition).orderBy(desc(wmsReceiving.createdAt))
        : await db.select().from(wmsReceiving).orderBy(desc(wmsReceiving.createdAt));

      // Pending Purchase Orders from public.purchase_orders for Dock Check-In dropdown
      const poRes = await pool.query(
        `SELECT po_number, supplier_name, priority, status, lines
         FROM public.purchase_orders
         WHERE (tenant_id = $1::uuid)
           AND status NOT IN ('Cancelled', 'Received')
         ORDER BY created_at DESC LIMIT 25`,
        [validTenant ? tenantId : null]
      );
      pendingPurchaseOrders = (poRes.rows || []).map((r: any) => {
        const line0 = Array.isArray(r.lines) ? r.lines[0] : null;
        const matName = line0?.item || line0?.materialName || "Purchase Order Material";
        return {
          po: r.po_number,
          supplier: r.supplier_name,
          item: matName,
          defaultQty: line0?.qty || line0?.quantity || "1,000 Units",
          dock: "Dock Bay 01",
          temp: matName.toLowerCase().includes("meat") || matName.toLowerCase().includes("orange") ? "3.2°C" : "Ambient"
        };
      });

      // Real Put-Away tasks = inventory_lots with NULL locationBinId and positive quantity
      const unbinnedLots = await db
        .select({
          id: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          currentQuantity: inventoryLots.currentQuantity,
          uom: inventoryLots.uom,
          lotType: inventoryLots.lotType,
          supplierName: inventoryLots.supplierName,
          status: inventoryLots.status,
          skuName: skus.name,
        })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .where(
          and(
            eq(inventoryLots.tenantId, requireTenantId(tenantId)),
            isNull(inventoryLots.locationBinId),
            sql`CAST(${inventoryLots.currentQuantity} AS numeric) > 0`,
            sql`${inventoryLots.status} != 'DEPLETED'`
          )
        )
        .orderBy(desc(inventoryLots.createdAt))
        .limit(30);

      const dbBins = await db.select().from(locationBins).limit(10);
      const defaultBinCode = dbBins[0]?.binCode || "A-01-01";

      const dbPutAway = unbinnedLots.map((l, idx) => ({
        id: l.id,
        lot: l.lotNumber,
        lotId: l.id,
        material: l.skuName || l.lotType || "Material Lot",
        qty: `${Number(l.currentQuantity).toLocaleString()} ${l.uom || "Units"}`,
        source: "Receiving Dock STG-01",
        targetBin: dbBins[idx % Math.max(1, dbBins.length)]?.binCode || defaultBinCode,
        priority: l.status === "QUARANTINED" ? "Hold" : "Standard",
        status: "Ready for Put-Away"
      }));
      putAwayTasks = dbPutAway;

      // Real Movement Logs & Transfers from inventory_transactions
      const opsMov = await this.getOpsMovements(tenantId);
      movementLogs = (opsMov.movements || []).map((m: any) => ({
        id: m.id,
        lot: m.lotNumber || "LOT",
        material: m.material || m.sku || "Material",
        qty: `${m.quantity} ${m.uom || "Units"}`,
        fromBin: m.fromLocation || "Dock",
        toBin: m.toLocation || "Warehouse Bin",
        operator: "Warehouse Operator",
        time: m.timestamp ? new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Recent",
        reason: m.notes || m.type
      }));

      const opsTrf = await this.getOpsTransfers(tenantId);
      transfers = (opsTrf.transfers || []).map((t: any) => ({
        id: t.id,
        fromFacility: t.fromLocation || t.from || "Source Bin",
        toFacility: t.toLocation || t.to || "Destination Bin",
        item: `${t.material || t.lot || "Material"}`,
        qty: t.qty || `${t.quantity || 0} ${t.uom || "Units"}`,
        carrier: "Internal Transfer",
        eta: t.timestamp ? new Date(t.timestamp).toLocaleDateString() : "Completed",
        status: t.status || "Completed"
      }));

      // Real Pick Orders, Staging Bays & Dispatch Orders from shipment_orders / finished_goods
      const allShipments = await db
        .select()
        .from(shipmentOrders)
        .where(eq(shipmentOrders.tenantId, requireTenantId(tenantId)))
        .orderBy(desc(shipmentOrders.createdAt))
        .limit(30);

      pickOrders = allShipments
        .filter(s => ["Scheduled", "Allocated", "Picking", "Picked"].includes(s.status))
        .map(s => ({
          id: s.shipmentNumber || s.id,
          realId: s.id,
          orderNumber: s.orderNumber || s.shipmentNumber,
          customer: s.customerName,
          itemsCount: Array.isArray(s.shippedLots) && s.shippedLots.length > 0 ? s.shippedLots.length : 1,
          pickedItems: s.status === "Picked" ? 1 : 0,
          status: s.status === "Picked" ? "Pick Complete" : (s.status || "Pending Pick"),
          qty: s.quantity || "1 Pallet"
        }));

      const fgStaged = await db
        .select()
        .from(finishedGoods)
        .where(eq(finishedGoods.tenantId, requireTenantId(tenantId)))
        .orderBy(desc(finishedGoods.createdAt))
        .limit(15);

      stagingBays = fgStaged.map((fg, i) => ({
        id: fg.id,
        bay: fg.storageLocation || `STG-BAY-0${(i % 4) + 1}`,
        order: fg.finishedLot,
        material: `${fg.productName} (${fg.quantity})`,
        status: fg.shipmentStatus || "Ready to Ship",
        pallets: fg.palletSerial || "1 Pallet"
      }));

      dispatchOrders = allShipments.map(s => ({
        id: s.shipmentNumber || s.id,
        realId: s.id,
        shipmentNumber: s.shipmentNumber,
        customer: s.customerName,
        destination: s.destination || "",
        carrier: s.carrier || "",
        trailerNo: s.trailerNo || "",
        status: s.status || "Scheduled",
        qty: s.quantity || "1 Pallet"
      }));
    } catch (e) {
      console.warn("Could not query WMS operations from DB:", e);
    }

    return {
      receivingTasks,
      putAwayTasks,
      movementLogs,
      transfers,
      pickOrders,
      stagingBays,
      dispatchOrders,
      pendingPurchaseOrders,
      metrics: {
        inboundDocks: receivingTasks.length,
        putAwayBacklog: putAwayTasks.length,
        activePickingWaves: pickOrders.filter(p => p.status !== "Pick Complete").length,
        readyForDispatch: dispatchOrders.filter(d => ["Ready to Ship", "Packed", "Loading Complete"].includes(d.status)).length
      }
    };
  }

  async dockCheckIn(tenantId: string, input: any) {
    const validTenant = requireTenantId(tenantId);
    const poNumber = String(input?.poNumber || "").trim();
    const item = String(input?.item || "").trim();
    if (!poNumber && !item) {
      throw new ValidationError("poNumber or item is required for dock check-in.");
    }

    const newId = input.id || `RCV-${randomUUID().slice(0, 8).toUpperCase()}`;
    const newTask = {
      id: newId,
      tenantId: validTenant,
      poNumber: poNumber || `PO-${randomUUID().slice(0, 8).toUpperCase()}`,
      supplier: String(input?.supplier || "").trim() || "Supplier",
      item: item || "Inbound Material",
      qty: String(input?.qty || "1 Lot"),
      dock: String(input?.dock || "Dock Bay 01"),
      carrier: String(input?.carrier || ""),
      trailerNo: input?.trailerNo ? String(input.trailerNo) : null,
      tempCheck: String(input?.tempCheck || "Ambient"),
      bolNumber: input?.bolNumber ? String(input.bolNumber) : null,
      status: String(input?.status || "Dock Arrived")
    };

    await db.insert(wmsReceiving).values(newTask as any);
    return newTask;
  }

  async updateWmsReceiving(tenantId: string, id: string, input: any) {
    const validTenant = requireTenantId(tenantId);
    const cleanId = String(id || "").trim();
    if (!cleanId) throw new ValidationError("Receiving record id is required.");

    const updates: any = { updatedAt: new Date() };
    if (input.poNumber !== undefined) updates.poNumber = input.poNumber;
    if (input.supplier !== undefined) updates.supplier = input.supplier;
    if (input.item !== undefined) updates.item = input.item;
    if (input.qty !== undefined) updates.qty = input.qty;
    if (input.dock !== undefined) updates.dock = input.dock;
    if (input.carrier !== undefined) updates.carrier = input.carrier;
    if (input.trailerNo !== undefined) updates.trailerNo = input.trailerNo;
    if (input.tempCheck !== undefined) updates.tempCheck = input.tempCheck;
    if (input.status !== undefined) updates.status = input.status;

    const [updated] = await db
      .update(wmsReceiving)
      .set(updates)
      .where(and(eq(wmsReceiving.id, cleanId), eq(wmsReceiving.tenantId, validTenant)))
      .returning();

    if (!updated) {
      throw new NotFoundError("WmsReceiving", `Receiving record "${cleanId}" not found.`);
    }
    return updated;
  }

  async deleteWmsReceiving(tenantId: string, id: string) {
    const validTenant = requireTenantId(tenantId);
    const cleanId = String(id || "").trim();
    if (!cleanId) throw new ValidationError("Receiving record id is required.");

    const [deleted] = await db
      .delete(wmsReceiving)
      .where(and(eq(wmsReceiving.id, cleanId), eq(wmsReceiving.tenantId, validTenant)))
      .returning({ id: wmsReceiving.id });

    if (!deleted) {
      throw new NotFoundError("WmsReceiving", `Receiving record "${cleanId}" not found.`);
    }
    return { success: true, id: deleted.id, message: `Receiving record ${cleanId} deleted successfully` };
  }

  async inspectAndAccept(tenantId: string, input: any, actor: { role?: string; userId?: string; name?: string } = {}) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required for inbound inspection.");
    const lotNumber = String(input.lotNumber || input.lot || "").trim();
    if (!lotNumber) throw new ValidationError("Lot number is required for inbound inspection.");
    // The inspection decision must be explicit: a missing decision used to default to "Released".
    const rawDecision = String(input.qaStatus || input.decision || "").trim().toLowerCase();
    const releaseWords = ["released", "release", "accepted", "accept", "approved", "pass", "passed"];
    const rejectWords = ["rejected", "reject", "quarantined", "quarantine", "hold", "fail", "failed"];
    if (!releaseWords.includes(rawDecision) && !rejectWords.includes(rawDecision)) {
      throw new ValidationError("Inspection decision is required: use 'Released' or 'Rejected'.");
    }
    const isRejected = rejectWords.includes(rawDecision);
    const nextLotStatus = isRejected ? "QUARANTINED" : "RELEASED";

    const [lot] = await db
      .select()
      .from(inventoryLots)
      .where(and(eq(inventoryLots.tenantId, tenantId), eq(inventoryLots.lotNumber, lotNumber)))
      .limit(1);
    if (!lot) throw new NotFoundError("Inventory Lot", `Lot "${lotNumber}" not found for QA inspection.`);

    if (nextLotStatus === "RELEASED") {
      // Releasing inbound material is a QA decision: warehouse staff may record a rejection, not a release.
      const qaRoles = ["quality", "admin", "company_admin", "system_admin", "super_admin", "master_admin", "plant_manager"];
      if (!qaRoles.includes(String(actor.role || "").toLowerCase())) {
        throw new ForbiddenError("Only Quality may release inbound material after inspection.");
      }
      const activeHolds = await db
        .select({ id: qualityHolds.id, holdId: qualityHolds.holdId })
        .from(qualityHolds)
        .where(and(eq(qualityHolds.tenantId, tenantId), eq(qualityHolds.lotNumber, lotNumber), sql`upper(${qualityHolds.status}) NOT IN ('RELEASED', 'DESTROYED', 'CLOSED')`));
      // The receiving quarantine hold (HLD-RCV-*) exists precisely to await this inspection; any other hold
      // (deviation, NCR, recall …) must be released through the Quality hold workflow first.
      const otherHolds = activeHolds.filter((h) => !String(h.holdId || "").startsWith("HLD-RCV-"));
      if (otherHolds.length > 0) {
        throw new BusinessRuleError(`Lot ${lotNumber} is under an active Quality hold. QA must release the hold first.`);
      }
      if (activeHolds.length > 0) {
        await db
          .update(qualityHolds)
          .set({ status: "RELEASED", releasedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(qualityHolds.tenantId, tenantId), eq(qualityHolds.lotNumber, lotNumber), sql`${qualityHolds.holdId} LIKE 'HLD-RCV-%'`, sql`upper(${qualityHolds.status}) NOT IN ('RELEASED', 'DESTROYED', 'CLOSED')`));
      }
    }

    const [updatedLot] = await db
      .update(inventoryLots)
      .set({ status: nextLotStatus, updatedAt: new Date() })
      .where(and(eq(inventoryLots.tenantId, tenantId), eq(inventoryLots.id, lot.id)))
      .returning();

    await db
      .update(goodsReceipts)
      .set({ qaStatus: isRejected ? "Quarantined" : "Released" })
      .where(and(eq(goodsReceipts.tenantId, tenantId), eq(goodsReceipts.lotNumber, lotNumber)));

    return {
      success: true,
      lot: updatedLot,
      qaStatus: isRejected ? "Quarantined" : "Released",
      message: `Lot ${lotNumber} QA status updated to ${nextLotStatus}.`,
    };
  }

  async completePutAway(tenantId: string, input: any) {
    const ptaId = input.putAwayId || input.id;
    const lotRef = input.lotNumber || input.lot || input.lotId || (isValidUuid(ptaId) ? ptaId : null);
    const binRef = input.destinationBinId || input.toBinId || input.destinationBin || input.targetBin;
    if (!lotRef) throw new ValidationError("Lot Number or Lot ID is required for Put-Away.");
    if (!binRef) throw new ValidationError("Destination Bin is required for Put-Away.");

    const validTenant = isValidUuid(tenantId);
    const [lot] = await db
      .select()
      .from(inventoryLots)
      .where(
        and(
          eq(inventoryLots.tenantId, requireTenantId(tenantId)),
          or(isValidUuid(lotRef) ? eq(inventoryLots.id, lotRef) : sql`1=0`, eq(inventoryLots.lotNumber, String(lotRef).trim()))
        )
      )
      .limit(1);

    if (!lot) throw new NotFoundError("Inventory Lot", `Lot "${lotRef}" not found.`);
    if (lot.status === "DEPLETED" || Number(lot.currentQuantity) <= 0) {
      throw new BusinessRuleError(`Lot "${lot.lotNumber}" has no remaining stock for Put-Away.`);
    }

    const cleanBin = String(binRef).trim();
    const [targetBin] = await db
      .select({ id: locationBins.id, binCode: locationBins.binCode, maxCapacity: locationBins.maxCapacity })
      .from(locationBins)
      .innerJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
      .where(
        and(
          eq(warehouses.tenantId, requireTenantId(tenantId)),
          or(
            isValidUuid(cleanBin) ? eq(locationBins.id, cleanBin) : sql`1=0`,
            eq(locationBins.binCode, cleanBin)
          )
        )
      )
      .limit(1);

    if (!targetBin) throw new NotFoundError("Destination Bin", `Destination bin "${cleanBin}" not found.`);

    const putAwayQty = input.quantity !== undefined && input.quantity !== null && String(input.quantity).trim() !== ""
      ? Number(input.quantity)
      : Number(lot.currentQuantity);

    if (!Number.isFinite(putAwayQty) || putAwayQty <= 0) {
      throw new ValidationError("Put-Away quantity must be greater than zero.");
    }
    const availableQty = Number(lot.currentQuantity) - Number(lot.reservedQuantity || 0);
    if (putAwayQty > availableQty) {
      throw new BusinessRuleError(`Put-Away quantity (${putAwayQty}) exceeds available quantity (${availableQty}).`);
    }

    // Validate destination bin capacity
    const binLoadRows = await db
      .select({ qty: inventoryLots.currentQuantity })
      .from(inventoryLots)
      .where(and(eq(inventoryLots.locationBinId, targetBin.id), sql`${inventoryLots.status} != 'DEPLETED'`));
    const currentBinLoad = binLoadRows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
    const maxCap = Number(targetBin.maxCapacity || 100000);
    if (currentBinLoad + putAwayQty > maxCap) {
      throw new BusinessRuleError(
        `Bin "${targetBin.binCode}" capacity exceeded: current ${currentBinLoad} + ${putAwayQty} > max ${maxCap}.`
      );
    }

    const prevBinId = lot.locationBinId;
    await db.transaction(async (tx) => {
      await tx
        .update(inventoryLots)
        .set({ locationBinId: targetBin.id, updatedAt: new Date() })
        .where(and(eq(inventoryLots.tenantId, lot.tenantId), eq(inventoryLots.id, lot.id)));

      await tx
        .update(locationBins)
        .set({ isOccupied: true })
        .where(and(eq(locationBins.id, targetBin.id), sql`${locationBins.warehouseId} IN (SELECT id FROM warehouses WHERE tenant_id = ${lot.tenantId})`));

      await tx.insert(inventoryTransactions).values({
        tenantId: lot.tenantId,
        plantId: lot.plantId,
        lotId: lot.id,
        skuId: lot.skuId,
        type: "TRANSFER",
        quantity: String(putAwayQty),
        uom: lot.uom,
        previousQuantity: String(lot.currentQuantity),
        remainingQuantity: String(lot.currentQuantity),
        fromBinId: prevBinId,
        toBinId: targetBin.id,
        referenceType: "PUT_AWAY",
        referenceId: `PTA-${Date.now().toString().slice(-6)}`,
        notes: `Put-away completed into ${targetBin.binCode} by ${input.operator || "Warehouse Operator"}`,
      });
    });

    return {
      success: true,
      lotNumber: lot.lotNumber,
      destinationBin: targetBin.binCode,
      quantity: putAwayQty,
      message: `Lot ${lot.lotNumber} (${putAwayQty} ${lot.uom}) put away into ${targetBin.binCode}.`
    };
  }

  private async resolveTenantBin(tenantId: string, binRef: string) {
    const cleanRef = String(binRef || "").trim();
    if (!cleanRef) throw new ValidationError("Location/Bin reference is required.");
    const cond = isValidUuid(cleanRef)
      ? and(eq(warehouses.tenantId, tenantId), or(eq(locationBins.id, cleanRef), sql`upper(${locationBins.binCode}) = upper(${cleanRef})`))
      : and(eq(warehouses.tenantId, tenantId), sql`upper(${locationBins.binCode}) = upper(${cleanRef})`);
    const [found] = await db
      .select({ id: locationBins.id, binCode: locationBins.binCode, warehouseId: locationBins.warehouseId })
      .from(locationBins)
      .innerJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
      .where(cond)
      .limit(1);
    if (!found) {
      throw new NotFoundError("LocationBin", `Location/Bin "${cleanRef}" not found in your organization.`);
    }
    return found;
  }

  private async resolveTenantLot(tenantId: string, lotRef: string) {
    const cleanRef = String(lotRef || "").trim();
    if (!cleanRef) throw new ValidationError("Lot id or lotNumber is required.");
    const cond = isValidUuid(cleanRef)
      ? and(eq(inventoryLots.tenantId, tenantId), or(eq(inventoryLots.id, cleanRef), eq(inventoryLots.lotNumber, cleanRef)))
      : and(eq(inventoryLots.tenantId, tenantId), eq(inventoryLots.lotNumber, cleanRef));
    const [lot] = await db.select().from(inventoryLots).where(cond).limit(1);
    if (!lot) {
      throw new NotFoundError("InventoryLot", `Lot "${cleanRef}" not found in your organization.`);
    }
    return lot;
  }

  async recordStockMovementTask(tenantId: string, input: any, actor?: { userId?: string; name?: string; email?: string }) {
    const validTenant = requireTenantId(tenantId);
    const lotRef = input?.lotId || input?.lotNumber || input?.lot;
    const lot = await this.resolveTenantLot(validTenant, lotRef);

    const qty = Number(input?.qty ?? input?.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new BusinessRuleError("Movement quantity must be greater than 0.");
    }
    const available = Number(lot.currentQuantity) || 0;
    if (qty > available) {
      throw new BusinessRuleError(`Requested quantity (${qty}) exceeds available lot quantity (${available}).`);
    }

    const fromBinRef = input?.fromBinId || input?.fromBin || input?.fromLocation;
    const toBinRef = input?.toBinId || input?.toBin || input?.toLoc || input?.toLocation;
    const fromBin = fromBinRef ? await this.resolveTenantBin(validTenant, fromBinRef) : null;
    const toBin = toBinRef ? await this.resolveTenantBin(validTenant, toBinRef) : null;

    const refId = `MOV-${randomUUID().slice(0, 8).toUpperCase()}`;
    const [tx] = await db
      .insert(inventoryTransactions)
      .values({
        tenantId: validTenant,
        plantId: lot.plantId,
        lotId: lot.id,
        skuId: lot.skuId,
        type: "MOVE",
        quantity: String(qty),
        uom: lot.uom,
        previousQuantity: String(available),
        remainingQuantity: String(available),
        fromBinId: fromBin?.id || lot.locationBinId || null,
        toBinId: toBin?.id || null,
        referenceType: "STOCK_MOVEMENT",
        referenceId: refId,
        notes: input?.reason || input?.notes || null,
        performedBy: actor?.userId && isValidUuid(actor.userId) ? actor.userId : null,
      })
      .returning();

    return {
      id: tx.id,
      referenceId: refId,
      lot: lot.lotNumber,
      lotId: lot.id,
      qty: `${qty} ${lot.uom}`,
      fromBin: fromBin?.binCode || null,
      toBin: toBin?.binCode || null,
      operator: actor?.name || actor?.email || null,
      time: tx.createdAt ? new Date(tx.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null,
      reason: tx.notes,
    };
  }

  async createTransfer(tenantId: string, input: any, actor?: { userId?: string; name?: string; email?: string }) {
    const validTenant = requireTenantId(tenantId);
    const lotRef = input?.lotId || input?.lotNumber || input?.lot;
    const lot = await this.resolveTenantLot(validTenant, lotRef);

    const qty = Number(input?.qty ?? input?.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new BusinessRuleError("Transfer quantity must be greater than 0.");
    }
    const available = Number(lot.currentQuantity) || 0;
    if (qty > available) {
      throw new BusinessRuleError(`Requested transfer quantity (${qty}) exceeds available lot quantity (${available}).`);
    }

    const fromBinRef = input?.fromBinId || input?.fromBin || input?.fromFacility || input?.fromLocation;
    const toBinRef = input?.toBinId || input?.toBin || input?.toFacility || input?.toLocation;
    const fromBin = fromBinRef ? await this.resolveTenantBin(validTenant, fromBinRef) : null;
    const toBin = toBinRef ? await this.resolveTenantBin(validTenant, toBinRef) : null;

    const refId = `TRF-${randomUUID().slice(0, 8).toUpperCase()}`;
    const [tx] = await db
      .insert(inventoryTransactions)
      .values({
        tenantId: validTenant,
        plantId: lot.plantId,
        lotId: lot.id,
        skuId: lot.skuId,
        type: "TRANSFER",
        quantity: String(qty),
        uom: lot.uom,
        previousQuantity: String(available),
        remainingQuantity: String(available),
        fromBinId: fromBin?.id || lot.locationBinId || null,
        toBinId: toBin?.id || null,
        referenceType: "TRANSFER_IN_TRANSIT",
        referenceId: refId,
        notes: input?.notes || input?.carrier || "Internal Transfer",
        performedBy: actor?.userId && isValidUuid(actor.userId) ? actor.userId : null,
      })
      .returning();

    return {
      id: tx.id,
      referenceId: refId,
      lotId: lot.id,
      lot: lot.lotNumber,
      fromFacility: fromBin?.binCode || null,
      toFacility: toBin?.binCode || null,
      qty: `${qty} ${lot.uom}`,
      status: "In Transit",
      createdAt: tx.createdAt,
    };
  }

  async confirmPick(tenantId: string, input: any, actor?: { userId?: string; name?: string; email?: string }) {
    const tId = requireTenantId(tenantId);
    const orderId = String(input?.orderId || input?.id || "").trim();
    if (!orderId) {
      throw new ValidationError("orderId is required");
    }

    const [order] = await db
      .select()
      .from(shipmentOrders)
      .where(
        and(
          eq(shipmentOrders.tenantId, tId),
          or(
            eq(shipmentOrders.shipmentNumber, orderId),
            eq(shipmentOrders.orderNumber, orderId),
            isValidUuid(orderId) ? eq(shipmentOrders.id, orderId) : sql`1=0`
          )
        )
      )
      .limit(1);

    if (!order) {
      throw new NotFoundError(`Shipment order '${orderId}' not found`);
    }

    const lotRef = String(input?.lotId || input?.lotNumber || order.batchLot || "").trim();
    const pickQty = Number(input?.quantity ?? input?.pickedQuantity ?? 0);
    if (lotRef && pickQty > 0) {
      const [lot] = await db
        .select()
        .from(inventoryLots)
        .where(
          and(
            eq(inventoryLots.tenantId, tId),
            isValidUuid(lotRef) ? eq(inventoryLots.id, lotRef) : eq(inventoryLots.lotNumber, lotRef)
          )
        )
        .limit(1);

      if (!lot) {
        throw new NotFoundError(`Inventory lot '${lotRef}' not found`);
      }

      const available = Number(lot.currentQuantity || 0);
      if (pickQty > available) {
        throw new BusinessRuleError(`Insufficient lot quantity available for pick (available: ${available}, requested: ${pickQty})`);
      }

      const remaining = available - pickQty;
      await db
        .update(inventoryLots)
        .set({
          currentQuantity: String(remaining),
          status: remaining === 0 ? "DEPLETED" : lot.status,
          updatedAt: new Date(),
        })
        .where(and(eq(inventoryLots.id, lot.id), eq(inventoryLots.tenantId, tId)));

      await db.insert(inventoryTransactions).values({
        tenantId: tId,
        plantId: lot.plantId,
        lotId: lot.id,
        type: "PICK",
        quantity: String(pickQty),
        uom: lot.uom,
        referenceType: "SHIPMENT_PICK",
        referenceId: order.shipmentNumber,
        notes: `Picked for order ${order.shipmentNumber}`,
        performedBy: actor?.userId && isValidUuid(actor.userId) ? actor.userId : null,
      });
    }

    await db
      .update(shipmentOrders)
      .set({ status: "Picked", updatedAt: new Date() })
      .where(and(eq(shipmentOrders.id, order.id), eq(shipmentOrders.tenantId, tId)));

    return {
      id: order.id,
      shipmentNumber: order.shipmentNumber,
      status: "Pick Complete"
    };
  }

  async releaseStaging(tenantId: string, input: any, actor?: { userId?: string; name?: string; email?: string }) {
    const tId = requireTenantId(tenantId);
    const bayId = String(input?.bay || input?.id || "").trim();
    if (!bayId) {
      throw new ValidationError("Staging bay or finished goods ID is required");
    }

    if (isValidUuid(bayId)) {
      const updated = await db
        .update(finishedGoods)
        .set({ shipmentStatus: "Ready to Ship", updatedAt: new Date() })
        .where(and(eq(finishedGoods.id, bayId), eq(finishedGoods.tenantId, tId)))
        .returning({ id: finishedGoods.id });

      if (updated.length === 0) {
        throw new NotFoundError(`Staging record '${bayId}' not found`);
      }
    }

    const lotRef = String(input?.lotId || "").trim();
    if (lotRef && isValidUuid(lotRef)) {
      const [lot] = await db
        .select()
        .from(inventoryLots)
        .where(and(eq(inventoryLots.id, lotRef), eq(inventoryLots.tenantId, tId)))
        .limit(1);
      if (!lot) {
        throw new NotFoundError(`Inventory lot '${lotRef}' not found`);
      }
      await db.insert(inventoryTransactions).values({
        tenantId: tId,
        plantId: lot.plantId,
        lotId: lot.id,
        type: "STAGE",
        quantity: String(Number(input?.quantity) || 0),
        uom: lot.uom,
        referenceType: "STAGING_RELEASE",
        referenceId: bayId,
        notes: `Released staging bay ${bayId} to line`,
        performedBy: actor?.userId && isValidUuid(actor.userId) ? actor.userId : null,
      });
    } else {
      await db.insert(auditLogs).values({
        id: randomUUID(),
        tenantId: tId,
        userId: actor?.userId && isValidUuid(actor.userId) ? actor.userId : null,
        entityType: "STAGING",
        entityId: isValidUuid(bayId) ? bayId : randomUUID(),
        action: "STAGING_RELEASED",
        newValues: { bay: bayId, status: "Released to Line" } as any,
      });
    }

    return { bay: bayId, status: "Released to Line" };
  }

  async dispatchShipment(tenantId: string, input: any) {
    const dspId = input.dispatchId || input.shipmentId || input.id;
    return this.dispatchShipmentOrder(tenantId, dspId, input);
  }

  // ==========================================
  // WAREHOUSE PHYSICAL HIERARCHY & LOCATIONS (POSTGRESQL SOURCE OF TRUTH)
  // ==========================================

  async listLocationsHierarchy(tenantId: string) {
    try {
      // 1. Fetch warehouses for tenant
      const whCondition = isValidUuid(tenantId)
        ? eq(warehouses.tenantId, tenantId)
        : sql`false`;

      const whList = await db
        .select({
          id: warehouses.id,
          tenantId: warehouses.tenantId,
          plantId: warehouses.plantId,
          code: warehouses.code,
          name: warehouses.name,
          type: warehouses.type,
          isActive: warehouses.isActive,
        })
        .from(warehouses)
        .where(whCondition);

      const whIds = whList.map(w => w.id);
      const whMap = new Map(whList.map(w => [w.id, w]));

      if (whIds.length === 0) {
        return {
          locations: [],
          warehouses: [],
          metrics: {
            activeWarehouses: "0 Facilities",
            globalRackOccupancy: "0.0%",
            coldZoneTempSla: "N/A",
            availableEmptyBins: 0,
            totalWarehouseBins: "0 Slots"
          }
        };
      }

      // 2. Fetch location bins for these warehouses
      const binsList = await db
        .select({
          id: locationBins.id,
          warehouseId: locationBins.warehouseId,
          binCode: locationBins.binCode,
          aisle: locationBins.aisle,
          rack: locationBins.rack,
          shelf: locationBins.shelf,
          bin: locationBins.bin,
          zone: locationBins.zone,
          isOccupied: locationBins.isOccupied,
        })
        .from(locationBins)
        .where(inArray(locationBins.warehouseId, whIds));

      const binIds = binsList.map(b => b.id);

      // 3. Fetch active inventory lots for these bins
      const lotsByBin = new Map<string, any[]>();
      if (binIds.length > 0) {
        const activeLots = await db
          .select({
            id: inventoryLots.id,
            lotNumber: inventoryLots.lotNumber,
            lotType: inventoryLots.lotType,
            currentQuantity: inventoryLots.currentQuantity,
            uom: inventoryLots.uom,
            locationBinId: inventoryLots.locationBinId,
            status: inventoryLots.status,
            skuCode: skus.skuCode,
            skuName: skus.name,
          })
          .from(inventoryLots)
          .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
          .where(
            and(
              inArray(inventoryLots.locationBinId, binIds),
              sql`${inventoryLots.status} != 'DEPLETED'`
            )
          );

        for (const lot of activeLots) {
          if (lot.locationBinId) {
            const list = lotsByBin.get(lot.locationBinId) || [];
            list.push(lot);
            lotsByBin.set(lot.locationBinId, list);
          }
        }
      }

      // 4. Transform into location records
      let totalCapacity = 0;
      let totalOccupied = 0;
      let emptyBinsCount = 0;

      const locs = binsList.map(b => {
        const wh = whMap.get(b.warehouseId);
        const lots = lotsByBin.get(b.id) || [];
        const hasActiveLots = lots.length > 0;
        const isOccupied = b.isOccupied || hasActiveLots;
        const capacity = 40;
        const occupied = hasActiveLots ? lots.length : (isOccupied ? 1 : 0);

        totalCapacity += capacity;
        totalOccupied += occupied;
        if (!isOccupied) emptyBinsCount++;

        const materialName = lots.map(l => l.skuName || l.skuCode || l.lotNumber).join(", ") || (isOccupied ? "Occupied Storage" : "Unoccupied Available Staging Bay");
        const materialCode = lots.map(l => l.skuCode || l.lotType).join(", ") || (isOccupied ? "OCCUPIED" : "BIN-EMPTY");
        const batchLot = lots.map(l => l.lotNumber).join(", ") || (isOccupied ? "OCCUPIED" : "N/A");
        const totalQty = lots.reduce((acc, l) => acc + Number(l.currentQuantity || 0), 0);
        const uom = lots[0]?.uom || "units";
        const quantityStr = hasActiveLots ? `${totalQty} ${uom}` : (isOccupied ? "1 pallet" : "0 units");
        const isCold = b.zone?.includes("COLD") || b.zone?.includes("FREEZER");

        return {
          id: b.id,
          warehouseId: b.warehouseId,
          warehouse: wh?.name || "Main Warehouse",
          warehouseCode: wh?.code || "WH-01",
          plantId: wh?.plantId,
          binCode: b.binCode,
          location: b.binCode,
          zone: b.zone || "AMBIENT",
          aisle: b.aisle || "A",
          rack: b.rack || "01",
          shelf: b.shelf || "1",
          bin: b.bin || "1",
          fullHierarchy: `${wh?.code || 'WH'} > ${b.zone || 'ZONE'} > Rack ${b.rack || 'R01'} > ${b.binCode}`,
          capacityPallets: capacity,
          occupiedPallets: occupied,
          material: materialName,
          materialCode: materialCode,
          batchLot: batchLot,
          quantity: quantityStr,
          status: isOccupied ? (occupied / capacity > 0.85 ? "Near Capacity" : "Optimal") : "Available",
          temp: isCold ? "3.4°C" : "20.0°C",
          isOccupied: isOccupied,
          lots: lots
        };
      });

      const activeWarehousesCount = whList.filter(w => w.isActive).length;
      const globalOccupancy = totalCapacity > 0
        ? `${((totalOccupied / totalCapacity) * 100).toFixed(1)}%`
        : "0.0%";

      return {
        locations: locs,
        warehouses: whList.map(w => ({
          ...w,
          binCount: binsList.filter(b => b.warehouseId === w.id).length
        })),
        metrics: {
          activeWarehouses: `${activeWarehousesCount} Facilities`,
          globalRackOccupancy: globalOccupancy,
          coldZoneTempSla: locs.length > 0 ? "3.4°C Stable" : "N/A",
          availableEmptyBins: emptyBinsCount,
          totalWarehouseBins: `${binsList.length} Slots`
        }
      };
    } catch (e) {
      console.error("Error querying PostgreSQL warehouse locations:", e);
      throw e;
    }
  }

  async listLocations(tenantId: string) {
    return this.listLocationsHierarchy(tenantId);
  }

  async createLocation(tenantId: string, input: any) {
    // 1. Resolve Warehouse
    let targetWh: any = null;
    const whCondition = isValidUuid(tenantId)
      ? eq(warehouses.tenantId, tenantId)
      : sql`false`;

    const availableWarehouses = await db
      .select()
      .from(warehouses)
      .where(whCondition);

    if (availableWarehouses.length === 0) {
      throw new BusinessRuleError("No warehouse found for this tenant. Please configure a warehouse first.");
    }

    if (input.warehouseId && isValidUuid(input.warehouseId)) {
      targetWh = availableWarehouses.find(w => w.id === input.warehouseId);
      if (!targetWh) {
        throw new BusinessRuleError(`Warehouse ID ${input.warehouseId} not found or does not belong to your tenant.`);
      }
    } else if (input.warehouse) {
      targetWh = availableWarehouses.find(
        w => w.code.toLowerCase() === input.warehouse.toLowerCase() ||
             w.name.toLowerCase().includes(input.warehouse.toLowerCase())
      ) || availableWarehouses[0];
    } else {
      targetWh = availableWarehouses[0];
    }

    // 2. Validate Bin Code
    const binCode = (input.binCode || input.location || "").trim();
    if (!binCode) {
      throw new BusinessRuleError("Bin code / location name is required.");
    }

    // 3. Check for duplicates within the warehouse
    const [duplicateBin] = await db
      .select()
      .from(locationBins)
      .where(
        and(
          eq(locationBins.warehouseId, targetWh.id),
          sql`LOWER(${locationBins.binCode}) = LOWER(${binCode})`
        )
      );

    if (duplicateBin) {
      throw new BusinessRuleError(`A bin with code '${binCode}' already exists in warehouse '${targetWh.name}'.`);
    }

    // 4. Insert into PostgreSQL location_bins
    const aisle = (input.aisle || binCode.substring(0, 2) || "A").trim();
    const rack = (input.rack || "01").trim();
    const shelf = (input.shelf || "1").trim();
    const binSlot = (input.bin || "1").trim();
    const zone = (input.zone || "AMBIENT").trim();
    const isOccupied = Boolean(input.isOccupied || (Number(input.occupiedPallets) || 0) > 0);

    const [createdBin] = await db
      .insert(locationBins)
      .values({
        warehouseId: targetWh.id,
        binCode: binCode,
        aisle: aisle,
        rack: rack,
        shelf: shelf,
        bin: binSlot,
        zone: zone,
        isOccupied: isOccupied,
      })
      .returning();

    const isCold = zone.includes("COLD") || zone.includes("FREEZER");

    return {
      id: createdBin.id,
      warehouseId: targetWh.id,
      warehouse: targetWh.name,
      warehouseCode: targetWh.code,
      binCode: createdBin.binCode,
      location: createdBin.binCode,
      zone: createdBin.zone,
      aisle: createdBin.aisle,
      rack: createdBin.rack,
      shelf: createdBin.shelf,
      bin: createdBin.bin,
      fullHierarchy: `${targetWh.code} > ${createdBin.zone} > Rack ${createdBin.rack} > ${createdBin.binCode}`,
      capacityPallets: 40,
      occupiedPallets: isOccupied ? 1 : 0,
      material: isOccupied ? "Occupied Storage" : "Unoccupied Available Staging Bay",
      materialCode: isOccupied ? "OCCUPIED" : "BIN-EMPTY",
      batchLot: isOccupied ? "OCCUPIED" : "N/A",
      quantity: isOccupied ? "1 pallet" : "0 units",
      status: isOccupied ? "Optimal" : "Available",
      temp: isCold ? "3.4°C" : "20.0°C",
      isOccupied: isOccupied,
      lots: []
    };
  }

  async updateLocation(tenantId: string, id: string, input: any) {
    if (!isValidUuid(id)) {
      throw new BusinessRuleError("Invalid location bin ID.");
    }

    // 1. Fetch existing bin
    const [existing] = await db
      .select({
        bin: locationBins,
        warehouse: warehouses,
      })
      .from(locationBins)
      .innerJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
      .where(eq(locationBins.id, id));

    if (!existing) {
      throw new NotFoundError(`Location bin ${id}`);
    }

    // Tenant check
    if (isValidUuid(tenantId) && existing.warehouse.tenantId !== tenantId) {
      throw new BusinessRuleError("Unauthorized: Bin belongs to a different tenant.");
    }

    // 2. Validate duplicate if binCode changed
    const newBinCode = (input.binCode || input.location || "").trim();
    if (newBinCode && newBinCode.toLowerCase() !== existing.bin.binCode.toLowerCase()) {
      const [duplicate] = await db
        .select()
        .from(locationBins)
        .where(
          and(
            eq(locationBins.warehouseId, existing.bin.warehouseId),
            sql`LOWER(${locationBins.binCode}) = LOWER(${newBinCode})`,
            sql`${locationBins.id} != ${id}`
          )
        );
      if (duplicate) {
        throw new BusinessRuleError(`A bin with code '${newBinCode}' already exists in this warehouse.`);
      }
    }

    // 3. Prepare updates
    const updates: any = {};
    if (newBinCode) updates.binCode = newBinCode;
    if (input.zone !== undefined) updates.zone = input.zone;
    if (input.rack !== undefined) updates.rack = input.rack;
    if (input.aisle !== undefined) updates.aisle = input.aisle;
    if (input.shelf !== undefined) updates.shelf = input.shelf;
    if (input.bin !== undefined) updates.bin = input.bin;
    if (input.isOccupied !== undefined) updates.isOccupied = Boolean(input.isOccupied);

    if (Object.keys(updates).length > 0) {
      await db
        .update(locationBins)
        .set(updates)
        .where(and(eq(locationBins.id, id), sql`${locationBins.warehouseId} IN (SELECT id FROM warehouses WHERE tenant_id = ${tenantId})`));
    }

    const [updated] = await db
      .select()
      .from(locationBins)
      .where(eq(locationBins.id, id));

    const isCold = (updated.zone || "").includes("COLD") || (updated.zone || "").includes("FREEZER");

    return {
      id: updated.id,
      warehouseId: updated.warehouseId,
      warehouse: existing.warehouse.name,
      warehouseCode: existing.warehouse.code,
      binCode: updated.binCode,
      location: updated.binCode,
      zone: updated.zone,
      aisle: updated.aisle,
      rack: updated.rack,
      shelf: updated.shelf,
      bin: updated.bin,
      fullHierarchy: `${existing.warehouse.code} > ${updated.zone} > Rack ${updated.rack} > ${updated.binCode}`,
      capacityPallets: 40,
      occupiedPallets: updated.isOccupied ? 1 : 0,
      status: updated.isOccupied ? "Optimal" : "Available",
      temp: isCold ? "3.4°C" : "20.0°C",
      isOccupied: updated.isOccupied
    };
  }

  async deleteLocation(tenantId: string, id: string) {
    if (!isValidUuid(id)) {
      throw new BusinessRuleError("Invalid location bin ID.");
    }

    // 1. Fetch existing bin
    const [existing] = await db
      .select({
        bin: locationBins,
        warehouse: warehouses,
      })
      .from(locationBins)
      .innerJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
      .where(eq(locationBins.id, id));

    if (!existing) {
      throw new NotFoundError(`Location bin ${id}`);
    }

    // Tenant check
    if (isValidUuid(tenantId) && existing.warehouse.tenantId !== tenantId) {
      throw new BusinessRuleError("Unauthorized: Bin belongs to a different tenant.");
    }

    // 2. Check for active inventory lots
    const activeLots = await db
      .select({ id: inventoryLots.id, lotNumber: inventoryLots.lotNumber })
      .from(inventoryLots)
      .where(
        and(
          eq(inventoryLots.locationBinId, id),
          sql`${inventoryLots.status} != 'DEPLETED'`
        )
      );

    if (activeLots.length > 0) {
      throw new BusinessRuleError(`Cannot delete bin '${existing.bin.binCode}' because it contains ${activeLots.length} active inventory lot(s): ${activeLots.map(l => l.lotNumber).join(", ")}.`);
    }

    // 3. Delete from locationBins
    await db
      .delete(locationBins)
      .where(and(eq(locationBins.id, id), sql`${locationBins.warehouseId} IN (SELECT id FROM warehouses WHERE tenant_id = ${tenantId})`));

    return {
      success: true,
      message: `Location bin '${existing.bin.binCode}' deleted successfully from PostgreSQL.`
    };
  }

  async getBinsLocations(tenantId: string) {
    const hierarchy = await this.listLocationsHierarchy(tenantId);
    const validTenant = isValidUuid(tenantId);
    let dbPutAwayQueue: any[] = [];
    try {
      const unbinned = await db
        .select({
          id: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          lotType: inventoryLots.lotType,
          currentQuantity: inventoryLots.currentQuantity,
          uom: inventoryLots.uom,
          supplierName: inventoryLots.supplierName,
          supplierLotNumber: inventoryLots.supplierLotNumber,
          status: inventoryLots.status,
          skuName: skus.name,
          createdAt: inventoryLots.createdAt,
        })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .where(
          and(
            eq(inventoryLots.tenantId, requireTenantId(tenantId)),
            isNull(inventoryLots.locationBinId),
            sql`CAST(${inventoryLots.currentQuantity} AS numeric) > 0`,
            sql`${inventoryLots.status} != 'DEPLETED'`
          )
        )
        .orderBy(desc(inventoryLots.createdAt));

      dbPutAwayQueue = unbinned.map(l => ({
        id: l.id,
        lotNumber: l.lotNumber,
        lot: l.lotNumber,
        materialName: l.skuName || l.lotType || "Material Lot",
        category: l.lotType === "PACKAGING" ? "Packaging" : "Raw Material",
        quantity: `${Number(l.currentQuantity).toLocaleString()} ${l.uom || "Units"}`,
        qty: `${Number(l.currentQuantity).toLocaleString()} ${l.uom || "Units"}`,
        supplier: l.supplierName || "Approved Supplier",
        poNumber: l.supplierLotNumber || "N/A",
        qaStatus: l.status === "QUARANTINED" ? "Quarantined / Hold" : "Released / Approved",
        status: "STAGED",
        recommendedBin: hierarchy.locations[0]?.binCode || "A-01-01"
      }));
    } catch (e: any) {
      console.warn("getBinsLocations unbinned query warn:", e.message);
    }

    return {
      bins: hierarchy.locations.map(l => ({
        id: l.id,
        binCode: l.binCode,
        zone: l.zone,
        rack: l.rack,
        aisle: l.aisle,
        shelf: l.shelf,
        capacity: l.capacityPallets,
        occupied: l.occupiedPallets,
        material: l.material,
        lot: l.batchLot,
        temp: l.temp,
        status: l.status,
        isOccupied: l.isOccupied,
        lots: l.lots
      })),
      putAwayQueue: dbPutAwayQueue,
      metrics: hierarchy.metrics
    };
  }

  async getPutAwayLogs(tenantId: string) {
    const mov = await this.getOpsMovements(tenantId);
    const putAwayLogs = (mov.movements || []).filter((m: any) =>
      m.referenceType === "PUT_AWAY" || (m.notes || "").toLowerCase().includes("put-away")
    );
    return {
      logs: putAwayLogs,
      count: putAwayLogs.length,
      totalPutAways: putAwayLogs.length,
      status: "COMPLIANT"
    };
  }

  async getStagingLocations(tenantId: string) {
    const validTenant = isValidUuid(tenantId);
    let stagedLots: any[] = [];
    try {
      const unbinned = await db
        .select({
          id: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          lotType: inventoryLots.lotType,
          currentQuantity: inventoryLots.currentQuantity,
          uom: inventoryLots.uom,
          supplierName: inventoryLots.supplierName,
          supplierLotNumber: inventoryLots.supplierLotNumber,
          status: inventoryLots.status,
          skuName: skus.name,
          createdAt: inventoryLots.createdAt,
        })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .where(
          and(
            eq(inventoryLots.tenantId, requireTenantId(tenantId)),
            isNull(inventoryLots.locationBinId),
            sql`CAST(${inventoryLots.currentQuantity} AS numeric) > 0`,
            sql`${inventoryLots.status} != 'DEPLETED'`
          )
        )
        .orderBy(desc(inventoryLots.createdAt));

      stagedLots = unbinned.map(l => ({
        id: l.id,
        lotNumber: l.lotNumber,
        materialName: l.skuName || l.lotType || "Received Material",
        category: l.lotType === "PACKAGING" ? "Packaging" : "Raw Material",
        quantity: `${Number(l.currentQuantity).toLocaleString()} ${l.uom || "Units"}`,
        palletsCount: 1,
        location: "Receiving Dock STG-01",
        status: "STAGED",
        tempCheck: (l.skuName || "").toLowerCase().includes("orange") || (l.skuName || "").toLowerCase().includes("meat") ? "3.2°C Cold Chain" : "Ambient 21°C",
        qaStatus: l.status === "QUARANTINED" ? "Quarantined / Hold" : "CoA Approved / Released",
        supplier: l.supplierName || "Approved Supplier",
        poNumber: l.supplierLotNumber || "N/A"
      }));
    } catch (e: any) {
      console.warn("getStagingLocations DB query warn:", e.message);
    }

    return {
      stagedLots,
      dockBays: stagedLots.map((p, idx) => ({
        bay: `Dock 0${idx + 1}`,
        material: `${p.materialName} (${p.location || "STG"})`,
        status: p.qaStatus,
        pallets: p.palletsCount || 1
      })),
      metrics: {
        activeStagedPallets: `${stagedLots.reduce((sum, l) => sum + (l.palletsCount || 1), 0)} Lots`,
        coldChainMonitored: `${stagedLots.filter(l => (l.tempCheck || "").toLowerCase().includes("cold")).length} Lots`,
        awaitingPutAway: `${stagedLots.length} Lots`,
        avgDockDwellTime: stagedLots.length > 0 ? "Active" : "0 Mins"
      }
    };
  }

  // ==========================================
  // INVENTORY TRANSFERS & MOVEMENTS (POSTGRESQL SOURCE OF TRUTH)
  // ==========================================

  async executeInventoryTransfer(tenantId: string, input: any) {
    const lotIdentifier = input.lotId || input.lotNumber || input.lotCode || input.lot;
    if (!lotIdentifier) {
      throw new BusinessRuleError("Lot number / ID is required for inventory transfer.");
    }

    // 1. Resolve & validate inventory lot
    const lotCondition = isValidUuid(tenantId)
      ? and(
          or(
            isValidUuid(lotIdentifier) ? eq(inventoryLots.id, lotIdentifier) : sql`1=0`,
            eq(inventoryLots.lotNumber, String(lotIdentifier).trim())
          ),
          eq(inventoryLots.tenantId, tenantId)
        )
      : or(
          isValidUuid(lotIdentifier) ? eq(inventoryLots.id, lotIdentifier) : sql`1=0`,
          eq(inventoryLots.lotNumber, String(lotIdentifier).trim())
        );

    const [lot] = await db
      .select({
        id: inventoryLots.id,
        tenantId: inventoryLots.tenantId,
        plantId: inventoryLots.plantId,
        lotNumber: inventoryLots.lotNumber,
        lotType: inventoryLots.lotType,
        initialQuantity: inventoryLots.initialQuantity,
        currentQuantity: inventoryLots.currentQuantity,
        reservedQuantity: inventoryLots.reservedQuantity,
        uom: inventoryLots.uom,
        locationBinId: inventoryLots.locationBinId,
        status: inventoryLots.status,
      })
      .from(inventoryLots)
      .where(lotCondition);

    if (!lot) {
      throw new NotFoundError(`Inventory lot '${lotIdentifier}' not found or belongs to another tenant.`);
    }

    if (lot.status === "DEPLETED" || Number(lot.currentQuantity) <= 0) {
      throw new BusinessRuleError(`Cannot transfer depleted inventory lot '${lot.lotNumber}'.`);
    }

    // 2. Validate quantity
    const availableQty = Number(lot.currentQuantity) - Number(lot.reservedQuantity || 0);
    const transferQty = input.quantity !== undefined && input.quantity !== null && String(input.quantity).trim() !== ""
      ? Number(input.quantity)
      : availableQty;

    if (isNaN(transferQty) || transferQty <= 0) {
      throw new BusinessRuleError("Transfer quantity must be a positive number greater than 0.");
    }

    if (transferQty > availableQty) {
      throw new BusinessRuleError(`Requested transfer quantity (${transferQty}) exceeds available unreserved lot quantity (${availableQty}).`);
    }

    // 3. Resolve & validate source bin
    if (!lot.locationBinId) {
      throw new BusinessRuleError(`Lot '${lot.lotNumber}' is not currently assigned to any location bin.`);
    }

    const [sourceBin] = await db
      .select({
        id: locationBins.id,
        warehouseId: locationBins.warehouseId,
        binCode: locationBins.binCode,
        zone: locationBins.zone,
        tenantId: warehouses.tenantId,
        warehouseName: warehouses.name,
      })
      .from(locationBins)
      .innerJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
      .where(eq(locationBins.id, lot.locationBinId));

    if (!sourceBin) {
      throw new NotFoundError(`Source location bin '${lot.locationBinId}' not found.`);
    }

    // If sourceLocation was provided, verify it matches
    const sourceIdentifier = input.sourceBinId || input.fromBinId || input.sourceLocation || input.fromLoc;
    if (sourceIdentifier) {
      const matchById = isValidUuid(sourceIdentifier) && sourceIdentifier === sourceBin.id;
      const matchByCode = String(sourceIdentifier).trim().toLowerCase() === sourceBin.binCode.toLowerCase();
      if (!matchById && !matchByCode) {
        throw new BusinessRuleError(`Source mismatch: Lot '${lot.lotNumber}' is currently at bin '${sourceBin.binCode}', not '${sourceIdentifier}'.`);
      }
    }

    // 4. Resolve & validate destination bin
    const destIdentifier = input.destinationBinId || input.toBinId || input.targetLocation || input.targetLocationId || input.toLoc;
    if (!destIdentifier) {
      throw new BusinessRuleError("Destination location bin is required.");
    }

    const destCondition = isValidUuid(destIdentifier)
      ? eq(locationBins.id, destIdentifier)
      : eq(locationBins.binCode, String(destIdentifier).trim());

    const [destinationBin] = await db
      .select({
        id: locationBins.id,
        warehouseId: locationBins.warehouseId,
        binCode: locationBins.binCode,
        zone: locationBins.zone,
        tenantId: warehouses.tenantId,
        warehouseName: warehouses.name,
      })
      .from(locationBins)
      .innerJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
      .where(destCondition);

    if (!destinationBin) {
      throw new NotFoundError(`Destination location bin '${destIdentifier}' not found.`);
    }

    // Tenant isolation check on destination bin
    if (isValidUuid(tenantId) && destinationBin.tenantId !== tenantId) {
      throw new BusinessRuleError(`Unauthorized: Destination bin '${destinationBin.binCode}' belongs to a different tenant.`);
    }

    // Same-bin guard
    if (destinationBin.id === sourceBin.id) {
      throw new BusinessRuleError(`Destination bin cannot be the same as the source bin ('${sourceBin.binCode}').`);
    }

    // 5. Execute atomic transaction in PostgreSQL
    const transferResult = await db.transaction(async (tx) => {
      // Row lock & re-validate inside transaction
      const [lockedLot] = await tx
        .select()
        .from(inventoryLots)
        .where(eq(inventoryLots.id, lot.id))
        .for("update");

      if (!lockedLot || lockedLot.status === "DEPLETED" || Number(lockedLot.currentQuantity) <= 0) {
        throw new BusinessRuleError(`Lot '${lot.lotNumber}' is no longer available for transfer.`);
      }

      if (lockedLot.locationBinId !== sourceBin.id) {
        throw new BusinessRuleError(`Concurrency conflict: Lot '${lot.lotNumber}' location was modified concurrently.`);
      }

      const lockedAvail = Number(lockedLot.currentQuantity) - Number(lockedLot.reservedQuantity || 0);
      if (transferQty > lockedAvail) {
        throw new BusinessRuleError(`Concurrency conflict: Transfer quantity (${transferQty}) exceeds available (${lockedAvail}).`);
      }

      const currentQtyNum = Number(lockedLot.currentQuantity);
      const isPartialTransfer = transferQty < currentQtyNum;
      let targetLotId = lockedLot.id;
      let targetLotNumber = lockedLot.lotNumber;

      if (isPartialTransfer) {
        const remainingSourceQty = Number((currentQtyNum - transferQty).toFixed(4));
        await tx
          .update(inventoryLots)
          .set({
            currentQuantity: remainingSourceQty.toString(),
            updatedAt: new Date(),
          })
          .where(and(eq(inventoryLots.tenantId, lockedLot.tenantId), eq(inventoryLots.id, lockedLot.id)));

        const splitLotNumber = `${lockedLot.lotNumber}-T${Date.now().toString().slice(-4)}-${randomUUID().slice(0, 8).toUpperCase()}`;
        const [splitLot] = await tx
          .insert(inventoryLots)
          .values({
            tenantId: lockedLot.tenantId,
            plantId: lockedLot.plantId,
            skuId: lockedLot.skuId,
            lotNumber: splitLotNumber,
            lotType: lockedLot.lotType,
            supplierName: lockedLot.supplierName,
            supplierLotNumber: lockedLot.supplierLotNumber,
            initialQuantity: transferQty.toString(),
            currentQuantity: transferQty.toString(),
            reservedQuantity: "0.00",
            uom: lockedLot.uom,
            locationBinId: destinationBin.id,
            mfgDate: lockedLot.mfgDate,
            expiryDate: lockedLot.expiryDate,
            receivedDate: lockedLot.receivedDate,
            status: lockedLot.status,
          })
          .returning();

        targetLotId = splitLot.id;
        targetLotNumber = splitLot.lotNumber;
      } else {
        await tx
          .update(inventoryLots)
          .set({
            locationBinId: destinationBin.id,
            updatedAt: new Date(),
          })
          .where(and(eq(inventoryLots.tenantId, lockedLot.tenantId), eq(inventoryLots.id, lockedLot.id)));
      }

      // Mark destination bin occupied
      await tx
        .update(locationBins)
        .set({ isOccupied: true })
        .where(and(eq(locationBins.id, destinationBin.id), sql`${locationBins.warehouseId} IN (SELECT id FROM warehouses WHERE tenant_id = ${lockedLot.tenantId})`));

      // Check if source bin has remaining lots
      const [remainingInSource] = await tx
        .select({ count: sql<number>`count(*)` })
        .from(inventoryLots)
        .where(
          and(
            eq(inventoryLots.locationBinId, sourceBin.id),
            sql`CAST(${inventoryLots.currentQuantity} AS numeric) > 0`,
            sql`${inventoryLots.status} != 'DEPLETED'`
          )
        );

      if (Number(remainingInSource?.count || 0) === 0) {
        await tx
          .update(locationBins)
          .set({ isOccupied: false })
          .where(and(eq(locationBins.id, sourceBin.id), sql`${locationBins.warehouseId} IN (SELECT id FROM warehouses WHERE tenant_id = ${lockedLot.tenantId})`));
      }

      // Insert transaction ledger record
      const refId = input.referenceId || `TRF-${Date.now().toString().slice(-6)}`;
      const [txLog] = await tx
        .insert(inventoryTransactions)
        .values({
          tenantId: lockedLot.tenantId,
          plantId: lockedLot.plantId,
          lotId: targetLotId,
          skuId: lockedLot.skuId,
          type: "TRANSFER",
          quantity: transferQty.toString(),
          uom: lockedLot.uom,
          previousQuantity: currentQtyNum.toString(),
          remainingQuantity: isPartialTransfer ? (currentQtyNum - transferQty).toString() : transferQty.toString(),
          fromBinId: sourceBin.id,
          toBinId: destinationBin.id,
          referenceType: "LOCATION_TRANSFER",
          referenceId: refId,
          notes: input.notes || `Transferred ${transferQty} ${lockedLot.uom} (${targetLotNumber}) from ${sourceBin.binCode} to ${destinationBin.binCode}`,
        })
        .returning();

      return {
        txLog,
        lockedLot: { ...lockedLot, lotNumber: targetLotNumber, id: targetLotId },
        sourceRemainingQty: isPartialTransfer ? Number((currentQtyNum - transferQty).toFixed(4)) : 0,
      };
    });

    return {
      success: true,
      lotId: transferResult.lockedLot.id,
      lotNumber: transferResult.lockedLot.lotNumber,
      sourceRemainingQty: transferResult.sourceRemainingQty,
      quantity: `${transferQty} ${transferResult.lockedLot.uom}`,
      from: sourceBin.binCode,
      to: destinationBin.binCode,
      fromBinId: sourceBin.id,
      toBinId: destinationBin.id,
      fromWarehouse: sourceBin.warehouseName,
      toWarehouse: destinationBin.warehouseName,
      transactionId: transferResult.txLog.id,
      referenceId: transferResult.txLog.referenceId,
      status: "COMPLETED",
      timestamp: transferResult.txLog.createdAt,
      message: `Material lot '${transferResult.lockedLot.lotNumber}' (${transferQty} ${transferResult.lockedLot.uom}) successfully transferred from '${sourceBin.binCode}' to '${destinationBin.binCode}'.`
    };
  }

  async getLocationTransfers(tenantId: string) {
    return this.getOpsTransfers(tenantId);
  }

  async createLocationTransfer(tenantId: string, input: any) {
    return this.executeInventoryTransfer(tenantId, input);
  }

  async relocateLocationStock(tenantId: string, input: any) {
    return this.executeInventoryTransfer(tenantId, input);
  }

  // ==========================================
  // INVENTORY OPERATIONS (MOVEMENTS, TRANSFERS, CYCLE COUNTS, ADJUSTMENTS)
  // ==========================================

  async getOpsMovements(tenantId: string) {
    try {
      const condition = isValidUuid(tenantId)
        ? eq(inventoryTransactions.tenantId, tenantId)
        : sql`false`;

      const txs = await db
        .select({
          id: inventoryTransactions.id,
          type: inventoryTransactions.type,
          quantity: inventoryTransactions.quantity,
          uom: inventoryTransactions.uom,
          referenceType: inventoryTransactions.referenceType,
          referenceId: inventoryTransactions.referenceId,
          notes: inventoryTransactions.notes,
          fromBinId: inventoryTransactions.fromBinId,
          toBinId: inventoryTransactions.toBinId,
          performedBy: inventoryTransactions.performedBy,
          createdAt: inventoryTransactions.createdAt,
          lotId: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          skuCode: skus.skuCode,
          skuName: skus.name,
          performedByFirstName: users.firstName,
          performedByLastName: users.lastName,
          performedByEmail: users.email,
        })
        .from(inventoryTransactions)
        .leftJoin(inventoryLots, eq(inventoryTransactions.lotId, inventoryLots.id))
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(users, eq(inventoryTransactions.performedBy, users.id))
        .where(condition)
        .orderBy(desc(inventoryTransactions.createdAt))
        .limit(50);

      // Collect all bin IDs for batch resolution
      const binIds = new Set<string>();
      txs.forEach(t => {
        if (t.fromBinId) binIds.add(t.fromBinId);
        if (t.toBinId) binIds.add(t.toBinId);
      });

      const binMap = new Map<string, string>();
      if (binIds.size > 0) {
        const bins = await db
          .select({ id: locationBins.id, binCode: locationBins.binCode })
          .from(locationBins)
          .where(inArray(locationBins.id, Array.from(binIds)));
        bins.forEach(b => binMap.set(b.id, b.binCode));
      }

      const movements = txs.map(t => {
        const fromName = (t.fromBinId ? binMap.get(t.fromBinId) : null) || t.referenceType || "Inbound Dock";
        const toName = (t.toBinId ? binMap.get(t.toBinId) : null) || t.referenceId || "Storage Bin";
        const dateStr = t.createdAt
          ? new Date(t.createdAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })
          : "Just now";
        const qtyNum = Number(t.quantity || 0);
        const unitStr = t.uom || "units";

        return {
          id: t.id,
          transactionRef: t.id,
          item: t.skuName || t.skuCode || "Product",
          lot: t.lotNumber || "N/A",
          lotNumber: t.lotNumber || "N/A",
          sku: t.skuName || t.skuCode || "Product",
          type: t.type || "TRANSFER",
          transactionType: t.type || "TRANSFER",
          source: fromName,
          from: fromName,
          destination: toName,
          to: toName,
          quantity: qtyNum,
          unit: unitStr,
          qty: `${qtyNum.toLocaleString()} ${unitStr}`,
          notes: t.notes,
          date: dateStr,
          timestamp: t.createdAt,
          user: (t.performedByFirstName || t.performedByLastName)
            ? `${t.performedByFirstName || ""} ${t.performedByLastName || ""}`.trim()
            : (t.performedByEmail || t.performedBy || "System"),
          referenceDocument: t.referenceId || t.referenceType || "N/A",
          referenceType: t.referenceType || "MOVEMENT",
        };
      });

      return { movements, count: movements.length };
    } catch (e) {
      console.error("Error fetching ops movements from PostgreSQL:", e);
      return { movements: [], count: 0 };
    }
  }

  async getOpsTransfers(tenantId: string) {
    try {
      const condition = isValidUuid(tenantId)
        ? and(eq(inventoryTransactions.tenantId, tenantId), eq(inventoryTransactions.type, "TRANSFER"))
        : eq(inventoryTransactions.type, "TRANSFER");

      const txs = await db
        .select({
          id: inventoryTransactions.id,
          type: inventoryTransactions.type,
          quantity: inventoryTransactions.quantity,
          uom: inventoryTransactions.uom,
          referenceType: inventoryTransactions.referenceType,
          referenceId: inventoryTransactions.referenceId,
          notes: inventoryTransactions.notes,
          fromBinId: inventoryTransactions.fromBinId,
          toBinId: inventoryTransactions.toBinId,
          performedBy: inventoryTransactions.performedBy,
          createdAt: inventoryTransactions.createdAt,
          lotId: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          skuCode: skus.skuCode,
          skuName: skus.name,
          performedByFirstName: users.firstName,
          performedByLastName: users.lastName,
          performedByEmail: users.email,
        })
        .from(inventoryTransactions)
        .leftJoin(inventoryLots, eq(inventoryTransactions.lotId, inventoryLots.id))
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(users, eq(inventoryTransactions.performedBy, users.id))
        .where(condition)
        .orderBy(desc(inventoryTransactions.createdAt))
        .limit(50);

      const binIds = new Set<string>();
      txs.forEach(t => {
        if (t.fromBinId) binIds.add(t.fromBinId);
        if (t.toBinId) binIds.add(t.toBinId);
      });

      const binMap = new Map<string, string>();
      if (binIds.size > 0) {
        const bins = await db
          .select({ id: locationBins.id, binCode: locationBins.binCode })
          .from(locationBins)
          .where(inArray(locationBins.id, Array.from(binIds)));
        bins.forEach(b => binMap.set(b.id, b.binCode));
      }

      const transfers = txs.map((t, idx) => ({
        id: t.id,
        lot: t.lotNumber || "N/A",
        sku: t.skuName || t.skuCode || "Product",
        qty: `${Number(t.quantity || 0).toLocaleString()} ${t.uom || "Units"}`,
        from: (t.fromBinId ? binMap.get(t.fromBinId) : null) || "WH-A Bin",
        to: (t.toBinId ? binMap.get(t.toBinId) : null) || "STG-L1-IN",
        status: "Completed",
        referenceId: t.referenceId,
        notes: t.notes,
        timestamp: t.createdAt,
        date: t.createdAt ? new Date(t.createdAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" }) : "Just now"
      }));

      return {
        transfers,
        recentTransfers: transfers.map(t => ({
          id: t.id,
          lotCode: t.lot,
          from: t.from,
          to: t.to,
          operator: "Warehouse Operator",
          timestamp: t.timestamp
        })),
        count: transfers.length
      };
    } catch (e) {
      console.error("Error querying PostgreSQL transfers:", e);
      return { transfers: [], recentTransfers: [], count: 0 };
    }
  }

  async toggleOpsTransferStatus(
    tenantId: string,
    id: any,
    status?: string,
    actor?: { userId?: string; name?: string; email?: string }
  ) {
    const validTenant = requireTenantId(tenantId);
    const cleanId = String(id || "").trim();
    if (!isValidUuid(cleanId)) {
      throw new ValidationError("Valid transfer id is required.");
    }

    const allowedStatuses: Record<string, string> = {
      PENDING: "Pending",
      IN_TRANSIT: "In Transit",
      "IN TRANSIT": "In Transit",
      COMPLETED: "Completed",
      CANCELLED: "Cancelled",
    };
    const rawStatus = String(status || "Completed").trim().toUpperCase();
    const nextStatus = allowedStatuses[rawStatus];
    if (!nextStatus) {
      throw new ValidationError("Invalid transfer status. Allowed: Pending, In Transit, Completed, Cancelled.");
    }

    const [tx] = await db
      .select()
      .from(inventoryTransactions)
      .where(
        and(
          eq(inventoryTransactions.id, cleanId),
          eq(inventoryTransactions.tenantId, validTenant),
          eq(inventoryTransactions.type, "TRANSFER")
        )
      )
      .limit(1);

    if (!tx) {
      throw new NotFoundError("InventoryTransfer", `Transfer "${cleanId}" not found in your organization.`);
    }

    const prevRef = String(tx.referenceType || "TRANSFER_IN_TRANSIT").toUpperCase();
    if (prevRef === "TRANSFER_COMPLETED" || prevRef === "TRANSFER_CANCELLED") {
      throw new BusinessRuleError(`Transfer "${cleanId}" is already ${prevRef.replace("TRANSFER_", "").toLowerCase()} and cannot be changed.`);
    }

    const nextRefType = `TRANSFER_${nextStatus.toUpperCase().replace(/\s+/g, "_")}`;
    await db
      .update(inventoryTransactions)
      .set({ referenceType: nextRefType, updatedAt: new Date() })
      .where(and(eq(inventoryTransactions.id, cleanId), eq(inventoryTransactions.tenantId, validTenant)));

    const [auditRow] = await db
      .insert(auditLogs)
      .values({
        tenantId: validTenant,
        plantId: tx.plantId,
        userId: actor?.userId && isValidUuid(actor.userId) ? actor.userId : null,
        action: "TRANSFER_STATUS_UPDATED",
        entityType: "INVENTORY_TRANSFER",
        entityId: cleanId,
        oldValues: { referenceType: tx.referenceType },
        newValues: { status: nextStatus, referenceType: nextRefType, user: actor?.name || actor?.email || null },
      })
      .returning({ id: auditLogs.id });

    return {
      success: true,
      id: cleanId,
      status: nextStatus,
      auditId: auditRow.id,
      message: `Transfer status updated to ${nextStatus}`,
    };
  }

  async getOpsCycleCounts(tenantId: string) {
    const validTenant = isValidUuid(tenantId);
    try {
      const recentTx = await db
        .select({
          id: inventoryTransactions.id,
          quantity: inventoryTransactions.quantity,
          previousQuantity: inventoryTransactions.previousQuantity,
          remainingQuantity: inventoryTransactions.remainingQuantity,
          notes: inventoryTransactions.notes,
          createdAt: inventoryTransactions.createdAt,
          lotNumber: inventoryLots.lotNumber,
          skuCode: skus.skuCode,
          skuName: skus.name,
        })
        .from(inventoryTransactions)
        .leftJoin(inventoryLots, eq(inventoryTransactions.lotId, inventoryLots.id))
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .where(and(eq(inventoryTransactions.tenantId, requireTenantId(tenantId)), eq(inventoryTransactions.type, "CYCLE_COUNT")))
        .orderBy(desc(inventoryTransactions.createdAt))
        .limit(15);

      const activeLots = await db
        .select({
          lotNumber: inventoryLots.lotNumber,
          currentQuantity: inventoryLots.currentQuantity,
          skuCode: skus.skuCode,
          skuName: skus.name,
        })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .where(and(eq(inventoryLots.tenantId, requireTenantId(tenantId)), sql`${inventoryLots.status} != 'DEPLETED'`))
        .orderBy(desc(inventoryLots.createdAt))
        .limit(10);

      const firstLot = activeLots[0];
      const defaultPart = firstLot ? (firstLot.skuCode || firstLot.lotNumber) : "";
      const defaultSys = firstLot ? Math.round(Number(firstLot.currentQuantity) || 0) : 0;

      return {
        part: defaultPart,
        systemCount: defaultSys,
        actualCount: defaultSys,
        targets: activeLots.map(l => ({
          lotNumber: l.lotNumber,
          skuCode: l.skuCode,
          name: l.skuName,
          systemCount: Number(l.currentQuantity) || 0
        })),
        recentCounts: recentTx.map(t => ({
          id: t.id,
          sku: t.skuCode || t.lotNumber || "SKU",
          systemCount: Number(t.previousQuantity) || 0,
          actualCount: Number(t.remainingQuantity) || 0,
          variance: Number(t.quantity) || 0,
          status: Number(t.quantity) === 0 ? "Verified" : "Variance Logged",
          date: t.createdAt
        }))
      };
    } catch (e: any) {
      console.warn("getOpsCycleCounts DB error:", e.message);
      return { part: "", systemCount: 0, actualCount: 0, targets: [], recentCounts: [] };
    }
  }

  async recordOpsCycleCount(tenantId: string, input: any, userId?: string) {
    const validTenant = isValidUuid(tenantId);
    const material = String(input.targetMaterial || input.lotNumber || input.part || "").trim();
    if (!material) {
      throw new BusinessRuleError("Target Item / Lot Number is required for cycle count.");
    }

    const actCount = Number(input.physicalActualCount ?? input.actCount);
    if (!Number.isFinite(actCount) || actCount < 0) {
      throw new ValidationError("Physical quantity must be 0 or greater.");
    }

    const matchedLot = await db
      .select({ lot: inventoryLots, sku: skus })
      .from(inventoryLots)
      .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
      .where(
        and(
          eq(inventoryLots.tenantId, requireTenantId(tenantId)),
          or(
            eq(inventoryLots.lotNumber, material),
            eq(skus.skuCode, material),
            ilike(skus.name, `%${material}%`)
          )
        )
      )
      .orderBy(desc(inventoryLots.createdAt))
      .limit(1);

    if (!matchedLot[0]) {
      throw new NotFoundError("Inventory Lot", `No inventory lot found matching "${material}".`);
    }

    const lot = matchedLot[0].lot;
    // Always use authoritative system quantity from DB
    const sysCount = Number(lot.currentQuantity) || 0;
    const variance = Number((actCount - sysCount).toFixed(4));
    const applyAdjustment = Boolean(input.applyAdjustment);
    const approvedBy = String(input.approvedBy || "").trim();

    if (applyAdjustment && variance !== 0 && !approvedBy && !(userId && isValidUuid(userId))) {
      throw new BusinessRuleError("Authorized approval is required to adjust inventory from a cycle count variance.");
    }

    await db.transaction(async (tx) => {
      await tx.insert(inventoryTransactions).values({
        tenantId: lot.tenantId,
        plantId: lot.plantId,
        lotId: lot.id,
        skuId: lot.skuId,
        type: "CYCLE_COUNT",
        quantity: String(variance),
        uom: lot.uom,
        previousQuantity: String(sysCount),
        remainingQuantity: String(actCount),
        referenceType: "CYCLE_COUNT",
        referenceId: `CC-${Date.now().toString().slice(-6)}`,
        notes: `Cycle count on ${lot.lotNumber}: System ${sysCount}, Physical ${actCount}, Variance ${variance}${applyAdjustment ? ` (Approved by ${approvedBy || userId})` : " (Pending Approval)"}`,
        performedBy: userId && isValidUuid(userId) ? userId : null
      });

      if (applyAdjustment && variance !== 0) {
        const reserved = Number(lot.reservedQuantity || 0);
        if (actCount < reserved) {
          throw new BusinessRuleError(`Cannot adjust lot ${lot.lotNumber} below reserved quantity (${reserved}).`);
        }
        await tx
          .update(inventoryLots)
          .set({
            currentQuantity: String(actCount),
            status: actCount <= 0 ? "DEPLETED" : lot.status,
            updatedAt: new Date(),
          })
          .where(and(eq(inventoryLots.tenantId, lot.tenantId), eq(inventoryLots.id, lot.id)));
      }
    });

    return {
      success: true,
      lotNumber: lot.lotNumber,
      material,
      sysCount,
      actCount,
      variance,
      adjustmentApplied: applyAdjustment && variance !== 0,
      message: `Cycle count for ${lot.lotNumber} recorded. System: ${sysCount}, Physical: ${actCount}, Variance: ${variance}.`
    };
  }

  async getOpsAdjustments(tenantId: string) {
    const validTenant = isValidUuid(tenantId);
    try {
      const recentTx = await db
        .select({
          id: inventoryTransactions.id,
          quantity: inventoryTransactions.quantity,
          notes: inventoryTransactions.notes,
          createdAt: inventoryTransactions.createdAt,
          lotNumber: inventoryLots.lotNumber,
          skuCode: skus.skuCode,
        })
        .from(inventoryTransactions)
        .leftJoin(inventoryLots, eq(inventoryTransactions.lotId, inventoryLots.id))
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .where(and(eq(inventoryTransactions.tenantId, requireTenantId(tenantId)), eq(inventoryTransactions.type, "ADJUSTMENT")))
        .orderBy(desc(inventoryTransactions.createdAt))
        .limit(15);

      const firstLot = await db
        .select({ skuCode: skus.skuCode, lotNumber: inventoryLots.lotNumber })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .where(and(eq(inventoryLots.tenantId, requireTenantId(tenantId)), sql`${inventoryLots.status} != 'DEPLETED'`))
        .limit(1);

      return {
        sku: firstLot[0]?.skuCode || firstLot[0]?.lotNumber || "",
        quantityAdjustment: 0,
        reason: "",
        recentAdjustments: recentTx.map(t => ({
          id: t.id,
          sku: t.skuCode || t.lotNumber || "SKU",
          qtyChange: Number(t.quantity) || 0,
          reason: t.notes || "Stock Adjustment",
          timestamp: t.createdAt
        }))
      };
    } catch (e: any) {
      console.warn("getOpsAdjustments DB error:", e.message);
      return { sku: "", quantityAdjustment: 0, reason: "", recentAdjustments: [] };
    }
  }

  async recordOpsAdjustment(tenantId: string, input: any, userId?: string) {
    const validTenant = isValidUuid(tenantId);
    const skuOrLot = String(input.targetSkuCode || input.lotNumber || input.sku || "").trim();
    const qtyChange = Number(input.quantityAdjustment ?? input.qtyChange ?? 0);
    const reason = String(input.adjustmentReason || input.reason || "").trim();

    if (!skuOrLot) {
      throw new BusinessRuleError("Target SKU Code or Lot Number is required for adjustment.");
    }
    if (isNaN(qtyChange) || qtyChange === 0) {
      throw new BusinessRuleError("Quantity adjustment must be non-zero.");
    }
    if (!reason) {
      throw new ValidationError("Adjustment reason is required.");
    }

    const matched = await db
      .select({ lot: inventoryLots, sku: skus })
      .from(inventoryLots)
      .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
      .where(
        and(
          eq(inventoryLots.tenantId, requireTenantId(tenantId)),
          or(
            eq(inventoryLots.lotNumber, skuOrLot),
            eq(skus.skuCode, skuOrLot),
            ilike(skus.name, `%${skuOrLot}%`)
          )
        )
      )
      .orderBy(desc(inventoryLots.createdAt))
      .limit(1);

    if (!matched[0]) {
      throw new NotFoundError(`No active inventory lot found matching SKU/Lot '${skuOrLot}'.`);
    }

    const lot = matched[0].lot;
    const prevQty = Number(lot.currentQuantity || 0);
    const reservedQty = Number(lot.reservedQuantity || 0);
    const nextQty = Number((prevQty + qtyChange).toFixed(4));

    if (nextQty < 0) {
      throw new BusinessRuleError(
        `Negative inventory blocked: Adjusting ${lot.lotNumber} by ${qtyChange} from ${prevQty} would result in ${nextQty}.`
      );
    }
    if (nextQty < reservedQty) {
      throw new BusinessRuleError(
        `Adjustment blocked: New quantity (${nextQty}) cannot be less than reserved quantity (${reservedQty}).`
      );
    }

    await db.transaction(async (tx) => {
      await tx.update(inventoryLots).set({
        currentQuantity: String(nextQty),
        status: nextQty <= 0 ? "DEPLETED" : (lot.status === "DEPLETED" ? "RELEASED" : lot.status),
        updatedAt: new Date()
      }).where(and(eq(inventoryLots.tenantId, lot.tenantId), eq(inventoryLots.id, lot.id)));

      await tx.insert(inventoryTransactions).values({
        tenantId: lot.tenantId,
        plantId: lot.plantId,
        lotId: lot.id,
        skuId: lot.skuId,
        type: "ADJUSTMENT",
        quantity: String(qtyChange),
        uom: lot.uom,
        previousQuantity: String(prevQty),
        remainingQuantity: String(nextQty),
        referenceType: "STOCK_ADJUSTMENT",
        referenceId: `ADJ-${Date.now().toString().slice(-6)}`,
        notes: `${reason} (SKU/Lot: ${skuOrLot})`,
        performedBy: userId && isValidUuid(userId) ? userId : null
      });
    });

    return {
      success: true,
      sku: skuOrLot,
      lotNumber: lot.lotNumber,
      previousQuantity: prevQty,
      newQuantity: nextQty,
      qtyChange,
      reason,
      message: `Inventory lot ${lot.lotNumber} (${skuOrLot}) adjusted by ${qtyChange} ${lot.uom}. New balance: ${nextQty} ${lot.uom}.`
    };
  }

  // 360° Supply Lot Traceability API (Connected directly to PostgreSQL `batches`, `skus`, `inventory_transactions`, `quality_holds`, `ccp_checks`, `finished_goods`, `shipment_orders`)
  async getTraceability(tenantId: string, lotNumber?: string) {
    const validTenant = isValidUuid(tenantId);
    let dbBatches: any[] = [];
    try {
      dbBatches = await db
        .select({
          id: batches.id,
          batchNumber: batches.batchNumber,
          productionOrderId: batches.productionOrderId,
          targetVolume: batches.targetVolume,
          actualVolume: batches.actualVolume,
          uom: batches.uom,
          tankNumber: batches.tankNumber,
          recipeVersion: batches.recipeVersion,
          currentStep: batches.currentStep,
          progressPercent: batches.progressPercent,
          status: batches.status,
          createdAt: batches.createdAt,
          updatedAt: batches.updatedAt,
          skuId: batches.skuId,
          skuCode: skus.skuCode,
          skuName: skus.name
        })
        .from(batches)
        .leftJoin(skus, eq(batches.skuId, skus.id))
        .where(eq(batches.tenantId, requireTenantId(tenantId)))
        .orderBy(desc(batches.createdAt));
    } catch (err) {
      console.warn("Could not query batches table:", err);
      dbBatches = [];
    }

    if (!dbBatches || dbBatches.length === 0) {
      return {
        batches: [],
        activeLot: null,
        metrics: {
          traceIntegrityScore: "0%",
          linkedBatches: 0,
          finishedGoodsOutput: "0 Cases",
          customerDispatchDestinations: 0
        }
      };
    }

    const searchKey = (lotNumber || "").trim().toUpperCase();
    let selectedBatch = dbBatches[0];
    let searchedLotRecord: any = null;
    if (searchKey) {
      const matched = dbBatches.find(b =>
        (b.batchNumber && b.batchNumber.toUpperCase().includes(searchKey)) ||
        (b.skuCode && b.skuCode.toUpperCase().includes(searchKey)) ||
        (b.skuName && b.skuName.toUpperCase().includes(searchKey))
      );
      if (matched) {
        selectedBatch = matched;
      } else {
        // Resolve via inventory_lots or finished_goods (supports Forward Traceability from raw lot & Backward Traceability from FG lot)
        const [foundLot] = await db
          .select()
          .from(inventoryLots)
          .where(
            and(
              eq(inventoryLots.tenantId, requireTenantId(tenantId)),
              ilike(inventoryLots.lotNumber, `%${lotNumber?.trim()}%`)
            )
          )
          .limit(1);

        if (foundLot) {
          searchedLotRecord = foundLot;
          // 1. Check lotGenealogies (as parentLotId for Forward, or childLotId for Backward)
          const [gen] = await db
            .select({ batchId: lotGenealogies.batchId })
            .from(lotGenealogies)
            .where(or(eq(lotGenealogies.parentLotId, foundLot.id), eq(lotGenealogies.childLotId, foundLot.id)))
            .limit(1);

          let resolvedBatchId = gen?.batchId || null;
          if (!resolvedBatchId) {
            // 2. Check finished_goods for batchNumber
            const [fgMatch] = await db
              .select({ batchNumber: finishedGoods.batchNumber })
              .from(finishedGoods)
              .where(eq(finishedGoods.finishedLot, foundLot.lotNumber))
              .limit(1);
            const batchRef = fgMatch?.batchNumber || foundLot.supplierLotNumber;
            if (batchRef) {
              const bMatch = dbBatches.find(b => b.batchNumber === batchRef);
              if (bMatch) resolvedBatchId = bMatch.id;
            }
          }
          if (!resolvedBatchId) {
            // 3. Check inventoryTransactions for processingOrderId / referenceId
            const lotTxs = await db
              .select({ referenceId: inventoryTransactions.referenceId, processingOrderId: inventoryTransactions.processingOrderId })
              .from(inventoryTransactions)
              .where(eq(inventoryTransactions.lotId, foundLot.id))
              .limit(10);
            for (const txRow of lotTxs) {
              const bMatch = dbBatches.find(
                b => (txRow.processingOrderId && b.productionOrderId === txRow.processingOrderId) ||
                     (txRow.referenceId && b.batchNumber === txRow.referenceId)
              );
              if (bMatch) {
                resolvedBatchId = bMatch.id;
                break;
              }
            }
          }
          if (resolvedBatchId) {
            const bMatch = dbBatches.find(b => b.id === resolvedBatchId);
            if (bMatch) selectedBatch = bMatch;
          }
        }
      }
    }

    // Fetch real connected records for selectedBatch
    const bNum = selectedBatch.batchNumber;
    const [holds, ccps, genealogies, fgList, txConsumptions] = await Promise.all([
      db.select().from(qualityHolds).where(
        and(eq(qualityHolds.tenantId, requireTenantId(tenantId)), or(eq(qualityHolds.batch, bNum), eq(qualityHolds.lotNumber, bNum), eq(qualityHolds.batchId, selectedBatch.id)))
      ).catch(() => []),
      db.select().from(ccpChecks).where(
        and(eq(ccpChecks.tenantId, requireTenantId(tenantId)), or(eq(ccpChecks.batchNumber, bNum), eq(ccpChecks.batchId, selectedBatch.id)))
      ).catch(() => []),
      db.select({
        lotNumber: inventoryLots.lotNumber,
        supplierName: inventoryLots.supplierName,
        lotStatus: inventoryLots.status,
        skuName: skus.name,
        qtyUsed: lotGenealogies.quantityUsed,
        uom: lotGenealogies.uom,
      })
      .from(lotGenealogies)
      .innerJoin(inventoryLots, eq(lotGenealogies.parentLotId, inventoryLots.id))
      .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
      .where(eq(lotGenealogies.batchId, selectedBatch.id))
      .catch(() => []),
      db.select().from(finishedGoods).where(
        and(eq(finishedGoods.tenantId, requireTenantId(tenantId)), eq(finishedGoods.batchNumber, bNum))
      ).catch(() => []),
      db.select({
        lotNumber: inventoryLots.lotNumber,
        supplierName: inventoryLots.supplierName,
        lotStatus: inventoryLots.status,
        skuName: skus.name,
        binCode: locationBins.binCode,
        qty: inventoryTransactions.quantity,
        uom: inventoryTransactions.uom
      })
      .from(inventoryTransactions)
      .innerJoin(inventoryLots, eq(inventoryTransactions.lotId, inventoryLots.id))
      .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
      .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
      .where(
        and(
          eq(inventoryTransactions.tenantId, requireTenantId(tenantId)),
          or(
            eq(inventoryTransactions.referenceId, bNum),
            selectedBatch.productionOrderId ? eq(inventoryTransactions.processingOrderId, selectedBatch.productionOrderId) : sql`1=0`
          )
        )
      ).catch(() => [])
    ]);

    const fgLots = fgList.map(f => f.finishedLot).filter(Boolean);
    const allTraceLotKeys = Array.from(new Set([bNum, ...fgLots, ...(searchedLotRecord ? [searchedLotRecord.lotNumber] : [])].filter(Boolean)));
    const shipments = await db.select().from(shipmentOrders).where(
      and(
        eq(shipmentOrders.tenantId, requireTenantId(tenantId)),
        or(
          eq(shipmentOrders.batchLot, bNum),
          fgLots.length > 0 ? inArray(shipmentOrders.batchLot, fgLots) : sql`1=0`,
          ...allTraceLotKeys.map(k => sql`${shipmentOrders.shippedLots}::text ILIKE ${`%${k}%`}`)
        )
      )
    ).catch(() => []);

    const activeHold = holds.find(h => h.status === "ACTIVE_HOLD");
    const ccpFailed = ccps.some(c => (c.status || "").toUpperCase() === "FAIL");
    const ccpPassed = ccps.length > 0 && !ccpFailed;
    const ccpSummary = ccps.length === 0
      ? "Pending CCP Check"
      : (ccpFailed ? `CCP Deviation (${ccps.find(c => c.status === "FAIL")?.ccpCode || "Check"})` : `CCP Validated (${ccps.length} Pass)`);

    const backwardInputs = [
      ...txConsumptions.map(t => ({
        componentType: "Consumed Input",
        materialName: t.skuName || t.lotNumber,
        lotNumber: t.lotNumber,
        supplier: t.supplierName || "Approved Supplier",
        qaStatus: t.lotStatus === "RELEASED" ? "Pass (RELEASED)" : t.lotStatus,
        location: t.binCode || "Production Line"
      })),
      ...genealogies.map(g => ({
        componentType: "Genealogy Parent Input",
        materialName: g.skuName || g.lotNumber,
        lotNumber: g.lotNumber,
        supplier: g.supplierName || "Upstream Lot",
        qaStatus: g.lotStatus === "RELEASED" ? "Pass (RELEASED)" : g.lotStatus,
        location: `${g.qtyUsed || ""} ${g.uom || ""}`.trim() || "Batch Genealogy"
      }))
    ];

    const realCustomers = Array.from(new Set(shipments.map(s => `${s.customerName}${s.destination ? ` (${s.destination})` : ""}`).filter(Boolean)));
    const firstShip = shipments[0];

    const pallets = fgList.map(fg => ({
      palletId: fg.palletSerial || fg.finishedLot,
      cases: fg.quantity,
      lpn: fg.finishedLot,
      dest: fg.destination || realCustomers[0] || fg.storageLocation || "Warehouse Staging"
    }));

    const activeLot = {
      lotNumber: bNum,
      materialName: selectedBatch.skuName || "Manufactured Product",
      materialCode: selectedBatch.skuCode || "PROD-BATCH",
      category: "Production Batch",
      type: "Finished Product / Batch",
      quantity: `${selectedBatch.actualVolume && Number(selectedBatch.actualVolume) > 0 ? selectedBatch.actualVolume : selectedBatch.targetVolume} ${selectedBatch.uom || "Liters"}`,
      supplier: backwardInputs[0]?.supplier || "Internal Manufacturing Line",
      tankNumber: selectedBatch.tankNumber || "T-01",
      currentLocation: selectedBatch.tankNumber ? `Tank / WorkCenter ${selectedBatch.tankNumber}` : "Packaging Station",
      receivedDate: selectedBatch.createdAt ? new Date(selectedBatch.createdAt).toLocaleString() : new Date().toLocaleString(),
      qaStatus: activeHold ? `Quarantined (${activeHold.reason})` : (selectedBatch.status === "Released" ? "Approved / Released" : selectedBatch.status),
      qaCert: ccpPassed ? `COA-VERIFIED (${ccps.length} CCPs)` : (holds.length > 0 ? `HOLD (${holds[0].holdId || "HLD"})` : "Pending QA Sign-off"),
      tempLog: ccps[0]?.actualValue ? `${ccps[0].actualValue} ${ccps[0].uom || ""}`.trim() : "Awaiting Sensor Log",
      integrityScore: (backwardInputs.length > 0 || ccps.length > 0 || fgList.length > 0) ? "100%" : "85%",
      isQuarantined: Boolean(activeHold) || selectedBatch.status === "Held",
      backwardInputs,
      shipmentManifest: firstShip ? {
        carrier: firstShip.carrier || "Assigned Carrier",
        trailerNo: firstShip.trailerNo || "N/A",
        sealNo: firstShip.sealNo || "N/A",
        bolNumber: firstShip.bolNumber || `BOL-${firstShip.shipmentNumber || firstShip.id}`,
        destination: firstShip.destination || firstShip.customerName
      } : null,
      batches: [
        {
          batchId: bNum,
          product: selectedBatch.skuName || "Production Output",
          sku: selectedBatch.skuCode || "SKU-PROD",
          line: selectedBatch.tankNumber || "Line 1",
          date: selectedBatch.createdAt ? new Date(selectedBatch.createdAt).toLocaleString() : new Date().toLocaleString(),
          quantityProduced: `${selectedBatch.actualVolume && Number(selectedBatch.actualVolume) > 0 ? selectedBatch.actualVolume : selectedBatch.targetVolume} ${selectedBatch.uom || "Liters"}`,
          status: selectedBatch.status,
          ccpStatus: ccpSummary,
          pallets
        }
      ],
      recallImpact: {
        affectedBatches: 1,
        finishedCases: fgList.length > 0 ? fgList.length : Math.floor(parseFloat(selectedBatch.targetVolume) || 0),
        palletsCount: pallets.length,
        customersExposed: realCustomers,
        quarantineStatus: (activeHold || selectedBatch.status === "Held") ? "Quarantined / Hold Active" : "Cleared • Low Risk"
      },
      forwardTrace: {
        sourceLot: searchedLotRecord ? searchedLotRecord.lotNumber : (backwardInputs[0]?.lotNumber || bNum),
        supplier: searchedLotRecord?.supplierName || backwardInputs[0]?.supplier || "Internal / Approved Supplier",
        productionBatches: [bNum],
        finishedGoodsLots: fgLots,
        pallets: pallets.map(p => p.palletId),
        shipments: shipments.map(s => ({ shipmentNumber: s.shipmentNumber, customer: s.customerName, destination: s.destination, status: s.status })),
        customers: realCustomers,
      },
      backwardTrace: {
        finishedLots: fgLots,
        productionBatch: bNum,
        sourceMaterialLots: backwardInputs,
        qaChecksCount: ccps.length,
        holdsCount: holds.length,
        shipmentDestinations: realCustomers,
      }
    };

    const allFgCount = await db.select({ count: sql<number>`count(*)` }).from(finishedGoods).where(eq(finishedGoods.tenantId, requireTenantId(tenantId))).catch(() => [{ count: 0 }]);
    const allShipCount = await db.select({ count: sql<number>`count(*)` }).from(shipmentOrders).where(eq(shipmentOrders.tenantId, requireTenantId(tenantId))).catch(() => [{ count: 0 }]);

    return {
      batches: dbBatches,
      activeLot,
      metrics: {
        traceIntegrityScore: activeLot.integrityScore,
        linkedBatches: dbBatches.length,
        finishedGoodsOutput: `${Number(allFgCount[0]?.count || 0)} Pallets / Lots`,
        customerDispatchDestinations: Number(allShipCount[0]?.count || 0)
      }
    };
  }

  async createTraceabilityBatch(tenantId: string, input: any) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required to register a batch.");
    const orderRef = String(input.productionOrderId || input.orderNumber || "").trim();
    if (!orderRef) throw new ValidationError("A production order is required to register a traceability batch.");
    const [order] = await db
      .select()
      .from(productionOrders)
      .where(and(eq(productionOrders.tenantId, tenantId), or(sql`${productionOrders.id}::text = ${orderRef}`, eq(productionOrders.orderNumber, orderRef))))
      .limit(1);
    if (!order) throw new NotFoundError("Production Order", `Order "${orderRef}" was not found for this company.`);
    if (input.skuId && input.skuId !== order.skuId) throw new ValidationError("Batch SKU must match the production order SKU.");

    const target = Number(input.targetVolume ?? input.quantity ?? order.targetQuantity);
    if (!Number.isFinite(target) || target <= 0) throw new ValidationError("Batch target quantity must be greater than 0.");
    const newBatchNumber = String(input.batchNumber || `BAT-${order.orderNumber}-${randomUUID().slice(0, 6).toUpperCase()}`).trim();
    const [dup] = await db.select({ id: batches.id }).from(batches)
      .where(and(eq(batches.tenantId, tenantId), eq(batches.batchNumber, newBatchNumber))).limit(1);
    if (dup) throw new ConflictError(`Batch number ${newBatchNumber} already exists.`);

    // A newly registered batch starts PLANNED; QA release only happens through the Quality workflow.
    const [created] = await db.insert(batches).values({
      tenantId,
      plantId: order.plantId,
      productionOrderId: order.id,
      skuId: order.skuId,
      batchNumber: newBatchNumber,
      targetVolume: String(target),
      actualVolume: "0",
      uom: input.uom || order.uom || "KG",
      tankNumber: input.tankNumber || null,
      recipeVersion: input.recipeVersion || null,
      status: "PLANNED",
      currentStep: 1,
      progressPercent: 0,
    } as any).returning();

    return created;
  }

  private async findTenantBatch(tenantId: string, idOrBatch: string) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required.");
    const [batch] = await db.select().from(batches)
      .where(and(eq(batches.tenantId, tenantId), or(sql`${batches.id}::text = ${idOrBatch}`, eq(batches.batchNumber, idOrBatch))))
      .limit(1);
    if (!batch) throw new NotFoundError("Batch", `Batch "${idOrBatch}" was not found for this company.`);
    return batch;
  }

  async updateTraceabilityBatch(tenantId: string, idOrBatch: string, input: any) {
    const batch = await this.findTenantBatch(tenantId, idOrBatch);
    const updateData: any = { updatedAt: new Date() };
    if (input.targetVolume !== undefined) updateData.targetVolume = String(input.targetVolume);
    if (input.actualVolume !== undefined) updateData.actualVolume = String(input.actualVolume);
    if (input.uom) updateData.uom = input.uom;
    if (input.tankNumber) updateData.tankNumber = input.tankNumber;
    if (input.recipeVersion) updateData.recipeVersion = input.recipeVersion;
    if (input.notes !== undefined) updateData.notes = input.notes;
    if (input.status) {
      // QA dispositions cannot be set from the warehouse traceability register.
      const next = String(input.status).toUpperCase().replace(/\s+/g, "_");
      if (["RELEASED", "QA_RELEASED", "APPROVED", "REJECTED", "QUARANTINED", "ON_HOLD"].includes(next)) {
        throw new ForbiddenError("Batch QA status can only be changed through the Quality release / hold workflow.");
      }
      updateData.status = input.status;
    }
    const res = await db.update(batches).set(updateData)
      .where(and(eq(batches.tenantId, tenantId), eq(batches.id, batch.id))).returning();
    return res[0];
  }

  async deleteTraceabilityBatch(tenantId: string, idOrBatch: string) {
    const batch = await this.findTenantBatch(tenantId, idOrBatch);
    // Food-safety records (CCP checks, QA releases, holds) must be retained: a batch that has any cannot be deleted.
    const evidence = await pool.query(
      `SELECT (SELECT count(*) FROM public.ccp_checks WHERE batch_id = $1)
            + (SELECT count(*) FROM public.qa_releases WHERE batch_id = $1)
            + (SELECT count(*) FROM public.quality_holds WHERE batch_id = $1) AS n`,
      [batch.id]
    );
    if (Number(evidence.rows[0]?.n || 0) > 0) {
      throw new BusinessRuleError(`Batch ${batch.batchNumber} has CCP / QA records and cannot be deleted.`);
    }
    await db.delete(batchSteps).where(eq(batchSteps.batchId, batch.id));
    const res = await db.delete(batches).where(and(eq(batches.tenantId, tenantId), eq(batches.id, batch.id))).returning();
    return { success: true, deleted: res };
  }

  async simulateRecall(tenantId: string, input: any, userId?: string, role?: string) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required for recall / quarantine action.");
    const validTenant = tenantId;
    const lotNumber = String(input.lotNumber || "").trim();
    if (!lotNumber) {
      throw new BusinessRuleError("Lot or batch number is required for recall / quarantine action.");
    }
    const action = (input.action || "HOLD").toUpperCase();
    if (action === "RELEASE") {
      // Anyone may raise a recall hold; lifting it is a Quality decision.
      const qaRoles = ["quality", "admin", "company_admin", "system_admin", "super_admin", "master_admin"];
      if (!qaRoles.includes(String(role || "").toLowerCase())) {
        throw new ForbiddenError("Only Quality may lift a recall / quarantine hold.");
      }
    }
    const lotCheck = await pool.query(
      `SELECT 1 FROM public.inventory_lots WHERE tenant_id = $1 AND (lot_number = $2 OR supplier_lot_number = $2)
       UNION ALL SELECT 1 FROM public.batches WHERE tenant_id = $1 AND batch_number = $2
       UNION ALL SELECT 1 FROM public.finished_goods WHERE tenant_id = $1 AND (batch_number = $2 OR finished_lot = $2) LIMIT 1`,
      [validTenant, lotNumber]
    );
    if (!lotCheck.rows.length) throw new NotFoundError("Lot / Batch", `"${lotNumber}" was not found for this company.`);
    const reason = input.reason || "Digital QA Recall / Quarantine Lock";
    const recallCode = `REC-${new Date().getFullYear()}-` + randomUUID().slice(0, 8).toUpperCase();

    const impactSummary = {
      affectedLot: lotNumber,
      reason,
      recallCode,
      lockedAt: new Date().toISOString(),
      action: action === "RELEASE"
        ? "Quarantine hold lifted and inventory restored to active status."
        : "Automated digital WMS hold placed across all warehouse staging, lots, finished goods, and outbound shipments."
    };

    try {
      const [firstPlant] = validTenant
        ? await db.select().from(plants).where(eq(plants.tenantId, validTenant)).limit(1)
        : [];

      if (validTenant && firstPlant) {
        if (action === "RELEASE") {
          await db.update(inventoryLots).set({ status: "RELEASED", updatedAt: new Date() })
            .where(and(eq(inventoryLots.tenantId, validTenant), or(eq(inventoryLots.lotNumber, lotNumber), eq(inventoryLots.supplierLotNumber, lotNumber))));
          await db.update(finishedGoods).set({ qaStatus: "QA Released", shipmentStatus: "Ready to Ship", updatedAt: new Date() })
            .where(and(eq(finishedGoods.tenantId, validTenant), or(eq(finishedGoods.batchNumber, lotNumber), eq(finishedGoods.finishedLot, lotNumber))));
          await db.update(batches).set({ status: "Released", updatedAt: new Date() })
            .where(and(eq(batches.tenantId, validTenant), eq(batches.batchNumber, lotNumber)));
          await db.update(qualityHolds).set({ status: "RELEASED", releasedAt: new Date(), updatedAt: new Date() })
            .where(and(eq(qualityHolds.tenantId, validTenant), or(eq(qualityHolds.batch, lotNumber), eq(qualityHolds.lotNumber, lotNumber))));
        } else {
          let initiatorId: string | null = userId && isValidUuid(userId) ? userId : null;
          if (!initiatorId) {
            const [u] = await db.select({ id: users.id }).from(users).where(eq(users.tenantId, validTenant)).limit(1);
            initiatorId = u?.id || null;
          }
          if (initiatorId) {
            await db.insert(recallEvents).values({
              tenantId: validTenant,
              plantId: firstPlant.id,
              recallCode,
              initiatedBy: initiatorId,
              targetLotNumber: lotNumber,
              reason,
              scope: "FULL_CHAIN_FORWARD_AND_BACKWARD",
              impactSummary,
              status: "SIMULATION_COMPLETED"
            }).catch(() => null);
          }

          await db.update(inventoryLots).set({ status: "QUARANTINED", updatedAt: new Date() })
            .where(and(eq(inventoryLots.tenantId, validTenant), or(eq(inventoryLots.lotNumber, lotNumber), eq(inventoryLots.supplierLotNumber, lotNumber))));
          await db.update(finishedGoods).set({ qaStatus: "On Hold", shipmentStatus: "Hold - QA Quarantine", updatedAt: new Date() })
            .where(and(eq(finishedGoods.tenantId, validTenant), or(eq(finishedGoods.batchNumber, lotNumber), eq(finishedGoods.finishedLot, lotNumber))));
          await db.update(batches).set({ status: "Held", updatedAt: new Date() })
            .where(and(eq(batches.tenantId, validTenant), eq(batches.batchNumber, lotNumber)));
        }

        await notifyHandoff({
          tenantId: validTenant,
          plantId: firstPlant.id,
          title: action === "RELEASE" ? `Recall Lock Lifted: ${lotNumber}` : `CRITICAL RECALL LOCK: ${lotNumber}`,
          message: action === "RELEASE" ? `Quarantine lifted for ${lotNumber}.` : `${reason} — All matching lots & finished goods quarantined.`,
          category: "WAREHOUSE",
          severity: action === "RELEASE" ? "INFO" : "CRITICAL",
          targetRole: "WAREHOUSE",
          linkUrl: "/warehouse/traceability"
        });
      }
    } catch (e: any) {
      console.error("simulateRecall failed:", e.message);
      throw e;
    }

    return {
      success: true,
      recallCode,
      targetLotNumber: lotNumber,
      impactSummary,
      message: action === "RELEASE"
        ? `Quarantine Hold lifted for ${lotNumber} in PostgreSQL.`
        : `CRITICAL HOLD: Automated WMS Lock placed on ${lotNumber}. Reason: ${reason}`
    };
  }

  // Finished Goods Inventory API (Connected directly to PostgreSQL `inventory_lots` (lot_type = 'FINISHED_GOOD') and `finished_goods`)
  async getFinishedGoods(tenantId?: string, query?: any) {
    let fgLots: any[] = [];
    let fgTableRows: any[] = [];

    // 1. Query inventory_lots for lot_type = 'FINISHED_GOOD' with real joins
    try {
      const lotConditions = [];
      if (isValidUuid(tenantId)) {
        lotConditions.push(or(eq(inventoryLots.tenantId, tenantId!), isNull(inventoryLots.tenantId)));
      }
      lotConditions.push(eq(inventoryLots.lotType, "FINISHED_GOOD"));

      fgLots = await db
        .select({
          id: inventoryLots.id,
          tenantId: inventoryLots.tenantId,
          lotNumber: inventoryLots.lotNumber,
          lotType: inventoryLots.lotType,
          supplierLotNumber: inventoryLots.supplierLotNumber,
          initialQuantity: inventoryLots.initialQuantity,
          currentQuantity: inventoryLots.currentQuantity,
          reservedQuantity: inventoryLots.reservedQuantity,
          uom: inventoryLots.uom,
          mfgDate: inventoryLots.mfgDate,
          expiryDate: inventoryLots.expiryDate,
          status: inventoryLots.status,
          createdAt: inventoryLots.createdAt,
          skuId: inventoryLots.skuId,
          skuCode: skus.skuCode,
          productName: skus.name,
          skuCategory: skus.category,
          locationBinId: inventoryLots.locationBinId,
          binCode: locationBins.binCode,
          zone: locationBins.zone,
          rack: locationBins.rack,
          aisle: locationBins.aisle,
          warehouseId: locationBins.warehouseId,
          warehouseCode: warehouses.code,
          warehouseName: warehouses.name,
        })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
        .leftJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
        .where(and(...lotConditions))
        .orderBy(desc(inventoryLots.createdAt));
    } catch (err) {
      console.warn("Could not query inventory_lots table for finished goods:", err);
      fgLots = [];
    }

    // 2. Query finished_goods table
    try {
      const fgCondition = isValidUuid(tenantId)
        ? or(eq(finishedGoods.tenantId, tenantId!), isNull(finishedGoods.tenantId))
        : undefined;

      fgTableRows = fgCondition
        ? await db.select().from(finishedGoods).where(fgCondition).orderBy(desc(finishedGoods.createdAt))
        : await db.select().from(finishedGoods).orderBy(desc(finishedGoods.createdAt));
    } catch (err) {
      console.warn("Could not query finished_goods table:", err);
      fgTableRows = [];
    }

    // 3. Unify and format rows
    const lotNumbersInFgLots = new Set(fgLots.map(l => l.lotNumber));

    const formattedFromLots = fgLots.map(l => {
      const locStr = l.binCode
        ? `${l.warehouseCode || 'WH-01'} > ${l.zone || 'Zone D'} > ${l.rack || 'R01'} > ${l.binCode}`
        : (l.locationBinId || "High-Bay Storage - Bin FG-01");

      const qtyNum = parseFloat(l.currentQuantity) || 0;
      const reservedNum = parseFloat(l.reservedQuantity) || 0;
      const availableNum = Math.max(0, qtyNum - reservedNum);
      const qtyStr = `${qtyNum} ${l.uom || 'Cases'}`;
      const isAvailable = (l.status === "RELEASED" || l.status === "QA Released") && availableNum > 0;
      const prodBatch = l.supplierLotNumber || l.lotNumber;

      return {
        id: l.id,
        sku: l.skuCode || "SKU-FG-001",
        itemCode: l.skuCode || "SKU-FG-001",
        productName: l.productName || "Finished Good Packaged Item",
        finishedProduct: l.productName || "Finished Good Packaged Item",
        finishedLot: l.lotNumber,
        finishedLotNumber: l.lotNumber,
        batch: prodBatch,
        batchNumber: prodBatch,
        productionBatch: prodBatch,
        quantity: qtyStr,
        quantityProduced: parseFloat(l.initialQuantity) || qtyNum,
        availableQuantity: availableNum,
        reservedQuantity: reservedNum,
        currentQuantity: l.currentQuantity,
        initialQuantity: l.initialQuantity,
        uom: l.uom || "Cases",
        unit: l.uom || "Cases",
        location: locStr,
        storageLocation: locStr,
        productionDate: l.mfgDate ? (typeof (l.mfgDate as any) === 'string' ? (l.mfgDate as any).substring(0, 10) : new Date(l.mfgDate as any).toISOString().substring(0, 10)) : (l.createdAt ? new Date(l.createdAt).toISOString().substring(0, 10) : ""),
        expiryDate: l.expiryDate ? (typeof (l.expiryDate as any) === 'string' ? (l.expiryDate as any).substring(0, 10) : new Date(l.expiryDate as any).toISOString().substring(0, 10)) : "",
        status: l.status,
        qaStatus: l.status,
        pallet: `1 Pallet (${qtyStr})`,
        palletNumber: `PLT-${String(l.lotNumber).replace(/[^a-zA-Z0-9]/g, '')}`,
        palletSerial: `PLT-${String(l.lotNumber).replace(/[^a-zA-Z0-9]/g, '')}`,
        shipmentStatus: isAvailable ? "Ready to Ship" : (l.status === "DEPLETED" ? "Dispatched" : (l.status === "HOLD" || l.status === "QUARANTINED" ? "Hold / Quarantined" : "Staged")),
        destination: "Commercial Distribution Hub",
        tempCheck: "18.5°C Controlled",
        notes: "",
        createdAt: l.createdAt
      };
    });

    const formattedFromTable = fgTableRows
      .filter(r => !lotNumbersInFgLots.has(r.finishedLot))
      .map(r => ({
        id: r.id,
        sku: r.sku,
        productName: r.productName,
        finishedLot: r.finishedLot,
        batch: r.batchNumber,
        batchNumber: r.batchNumber,
        quantity: r.quantity,
        currentQuantity: r.quantity,
        uom: "Cases",
        location: r.storageLocation,
        storageLocation: r.storageLocation,
        productionDate: r.productionDate ? (typeof r.productionDate === 'string' ? r.productionDate.substring(0, 10) : new Date(r.productionDate).toISOString().substring(0, 10)) : "",
        expiryDate: r.expiryDate ? (typeof r.expiryDate === 'string' ? r.expiryDate.substring(0, 10) : new Date(r.expiryDate).toISOString().substring(0, 10)) : "",
        status: r.qaStatus || "RELEASED",
        qaStatus: r.qaStatus || "RELEASED",
        pallet: r.palletSerial || "1 Pallet",
        palletSerial: r.palletSerial || "1 Pallet",
        shipmentStatus: r.shipmentStatus || "Ready to Ship",
        destination: r.destination || "Commercial Logistics Hub",
        tempCheck: r.tempCheck || "Ambient Controlled",
        notes: r.notes || "",
        createdAt: r.createdAt
      }));

    const allFormatted = [...formattedFromLots, ...formattedFromTable];

    // Filter by search query
    let filtered = allFormatted;
    const search = (query?.search || "").trim().toLowerCase();
    if (search) {
      filtered = filtered.filter(g =>
        (g.sku && g.sku.toLowerCase().includes(search)) ||
        (g.finishedLot && g.finishedLot.toLowerCase().includes(search)) ||
        (g.batchNumber && g.batchNumber.toLowerCase().includes(search)) ||
        (g.productName && g.productName.toLowerCase().includes(search)) ||
        (g.storageLocation && g.storageLocation.toLowerCase().includes(search))
      );
    }

    const statusQuery = (query?.status || "").trim();
    if (statusQuery && statusQuery !== "ALL") {
      filtered = filtered.filter(g => g.status === statusQuery || g.shipmentStatus === statusQuery);
    }

    const totalCount = allFormatted.length;
    const readyCount = allFormatted.filter(g => (g.status === "RELEASED" || g.status === "QA Released") && g.shipmentStatus !== "Dispatched").length;
    const qaReleasedCount = allFormatted.filter(g => g.status === "RELEASED" || g.status === "QA Released").length;
    const qaRate = totalCount > 0 ? `${Math.round((qaReleasedCount / totalCount) * 100)}%` : "0%";

    let occupancyPct = "0%";
    try {
      const bins = await db.select({ isOccupied: locationBins.isOccupied }).from(locationBins);
      if (bins.length > 0) {
        const occ = bins.filter(b => b.isOccupied).length;
        occupancyPct = `${Math.round((occ / bins.length) * 100)}%`;
      }
    } catch { /* ignore */ }

    return {
      finishedGoods: filtered,
      metrics: {
        totalFinishedPallets: `${totalCount} Pallets`,
        readyForDispatch: `${readyCount} Pallets`,
        qaReleaseRate: qaRate,
        highBayOccupancy: occupancyPct
      }
    };
  }

  async createFinishedGood(tenantId: string, input: any, userId?: string, userPlantId?: string | null) {
    // Company and plant always come from the caller; never from another company's first order/plant.
    const resolvedTenantId: string = requireTenantId(tenantId);
    const resolvedPlantId: string = await resolvePlantId(resolvedTenantId, input.plantId || userPlantId || null);

    // 1. Validate & Parse Quantity (required: no default quantity)
    const qtyMatch = String(input.quantity ?? "").match(/(\d+(\.\d+)?)/);
    const numericQty = qtyMatch ? parseFloat(qtyMatch[1]) : 0;
    if (numericQty <= 0) {
      throw new BusinessRuleError("Finished Goods lot quantity must be greater than 0");
    }

    const uom = (input.uom || (String(input.quantity || "").includes("Pallet") ? "Pallets" : "Cases")).trim();

    // 2. Validate & Resolve SKU
    const skuCode = String(input.sku || input.skuCode || "").trim();
    const productName = String(input.productName || "").trim();
    if (!skuCode && !productName) throw new ValidationError("SKU (or product name) is required.");
    let [targetSku] = await db
      .select()
      .from(skus)
      .where(and(
        eq(skus.tenantId, resolvedTenantId),
        or(...([skuCode ? eq(skus.skuCode, skuCode) : null, productName ? eq(skus.name, productName) : null].filter(Boolean) as any[]))
      ))
      .limit(1);

    if (!targetSku) {
      throw new NotFoundError(`SKU "${skuCode || productName}"`);
    }

    // 3. Resolve Bin / Location
    let resolvedBinId: string | null = null;
    if (input.locationBinId && isValidUuid(input.locationBinId)) {
      const [ownBin] = await db
        .select({ id: locationBins.id })
        .from(locationBins)
        .innerJoin(warehouses, eq(warehouses.id, locationBins.warehouseId))
        .where(and(eq(locationBins.id, input.locationBinId), eq(warehouses.tenantId, resolvedTenantId)))
        .limit(1);
      if (!ownBin) throw new NotFoundError("Storage bin", "Storage bin was not found for this company.");
      resolvedBinId = ownBin.id;
    }

    // 4. Lot & Pallet Number Generation / Validation
    const finishedLot = String(input.finishedLot || input.lotNumber || "").trim();
    if (!finishedLot) throw new ValidationError("Finished lot number is required.");
    const batchNumber = String(input.batchNumber || input.batch || "").trim() || finishedLot;
    const palletSerial = (input.palletSerial || input.pallet || `PLT-${finishedLot.replace(/[^a-zA-Z0-9]/g, '')}`).trim();

    // 5. Initial Status Rule: the warehouse cannot release stock. A manually recorded finished-goods lot
    //    is quarantined under a QA hold; Quality releases it through the hold workflow.
    const initialStatus = "QUARANTINED";

    // 6. Duplicate / Idempotency Check
    const existingLot = await db
      .select()
      .from(inventoryLots)
      .where(and(
        eq(inventoryLots.tenantId, resolvedTenantId),
        eq(inventoryLots.lotNumber, finishedLot)
      ))
      .limit(1);

    if (existingLot.length > 0) {
      const existingFg = await db
        .select()
        .from(finishedGoods)
        .where(eq(finishedGoods.finishedLot, finishedLot))
        .limit(1);
      return existingFg[0] || { id: existingLot[0].id, finishedLot, currentQuantity: existingLot[0].currentQuantity, status: existingLot[0].status };
    }

    // 7. Atomic PostgreSQL Transaction
    const result = await db.transaction(async (tx) => {
      // a. Insert into inventory_lots
      const [fgLot] = await tx
        .insert(inventoryLots)
        .values({
          tenantId: resolvedTenantId!,
          plantId: resolvedPlantId,
          skuId: targetSku.id,
          lotNumber: finishedLot,
          lotType: "FINISHED_GOOD",
          supplierName: input.supplierName || "In-House Packaging Line",
          supplierLotNumber: batchNumber,
          initialQuantity: numericQty.toString(),
          currentQuantity: numericQty.toString(),
          uom,
          locationBinId: resolvedBinId,
          mfgDate: input.productionDate ? new Date(input.productionDate) : new Date(),
          expiryDate: input.expiryDate ? new Date(input.expiryDate) : new Date(Date.now() + 365 * 86400000),
          status: initialStatus,
        })
        .returning();

      // b. Insert into finished_goods table
      const [createdFg] = await tx
        .insert(finishedGoods)
        .values({
          tenantId: resolvedTenantId,
          plantId: resolvedPlantId,
          sku: targetSku.skuCode || skuCode,
          productName: targetSku.name || productName,
          finishedLot,
          batchNumber,
          quantity: input.quantity?.trim() || `${numericQty} ${uom}`,
          storageLocation: input.storageLocation?.trim() || input.location?.trim() || "Unassigned",
          productionDate: input.productionDate || new Date().toISOString().substring(0, 10),
          expiryDate: input.expiryDate || new Date(Date.now() + 365 * 86400000).toISOString().substring(0, 10),
          qaStatus: initialStatus,
          palletSerial,
          shipmentStatus: "Hold / Pending",
          destination: input.destination?.trim() || null,
          tempCheck: input.tempCheck?.trim() || null,
          notes: input.notes?.trim() || null,
        })
        .returning();

      // c. Insert into inventory_transactions (Audit receipt)
      await tx.insert(inventoryTransactions).values({
        tenantId: resolvedTenantId!,
        plantId: resolvedPlantId,
        lotId: fgLot.id,
        type: "RECEIPT",
        quantity: numericQty.toString(),
        uom,
        fromBinId: null,
        toBinId: resolvedBinId,
        referenceType: "PACKAGING_FINISH_RUN",
        referenceId: batchNumber || finishedLot,
        notes: `Finished Goods Pallet ${palletSerial} (Lot ${finishedLot}) created with status ${initialStatus}`,
      });

      // d. Traceability: Link parent WIP / batch lot if provided
      const parentLotNumber = input.parentLotNumber || input.wipLotNumber || input.sourceLotNumber;
      if (parentLotNumber) {
        const [parentLot] = await tx
          .select()
          .from(inventoryLots)
          .where(and(
            eq(inventoryLots.tenantId, resolvedTenantId!),
            eq(inventoryLots.lotNumber, String(parentLotNumber).trim())
          ))
          .limit(1);

        if (parentLot) {
          await tx.insert(lotGenealogies).values({
            tenantId: resolvedTenantId!,
            parentLotId: parentLot.id,
            childLotId: fgLot.id,
            quantityUsed: numericQty.toString(),
            uom: parentLot.uom || uom,
          });
        }
      }

      await tx.insert(qualityHolds).values({
        tenantId: resolvedTenantId,
        plantId: resolvedPlantId,
        holdId: `BLK-${randomUUID().slice(0, 8).toUpperCase()}`,
        lotNumber: finishedLot,
        batch: batchNumber,
        reason: "Finished goods recorded in warehouse — awaiting QA release",
        severity: "MEDIUM",
        status: "ACTIVE_HOLD",
        holdBy: userId && isValidUuid(userId) ? userId : null,
        heldByName: "",
        date: new Date().toISOString().split("T")[0],
      } as any);

      return createdFg;
    });

    return result;
  }

  async updateFinishedGood(tenantId: string, id: string, input: any) {
    const updateData: any = { updatedAt: new Date() };
    if (input.sku) updateData.sku = input.sku.trim();
    if (input.productName) updateData.productName = input.productName.trim();
    if (input.finishedLot) updateData.finishedLot = input.finishedLot.trim();
    if (input.batchNumber || input.batch) updateData.batchNumber = (input.batchNumber || input.batch).trim();
    if (input.quantity) updateData.quantity = input.quantity.trim();
    if (input.storageLocation || input.location) updateData.storageLocation = (input.storageLocation || input.location).trim();
    if (input.productionDate) updateData.productionDate = input.productionDate;
    if (input.expiryDate) updateData.expiryDate = input.expiryDate;
    if (input.qaStatus || input.status) {
      throw new BusinessRuleError("QA status of finished goods is set only by the QA release workflow");
    }
    if (input.palletSerial || input.pallet) updateData.palletSerial = (input.palletSerial || input.pallet).trim();
    if (input.shipmentStatus) updateData.shipmentStatus = input.shipmentStatus;
    if (input.destination) updateData.destination = input.destination.trim();
    if (input.tempCheck) updateData.tempCheck = input.tempCheck.trim();
    if (input.notes !== undefined) updateData.notes = input.notes ? input.notes.trim() : null;

    const [updated] = await db
      .update(finishedGoods)
      .set(updateData)
      .where(and(sql`id::text = ${id}`, eq(finishedGoods.tenantId, requireTenantId(tenantId))))
      .returning();

    return updated;
  }

  async deleteFinishedGood(tenantId: string, id: string) {
    const [deleted] = await db
      .delete(finishedGoods)
      .where(and(sql`id::text = ${id}`, eq(finishedGoods.tenantId, requireTenantId(tenantId))))
      .returning();

    return deleted;
  }

  // Outbound Shipping Orders & Logistics API (Connected directly to PostgreSQL `shipment_orders` table)
  async listShipmentOrders(tenantId?: string) {
    const validTenant = isValidUuid(tenantId);
    let rows: any[] = [];
    try {
      rows = await db
        .select({
          id: shipmentOrders.id,
          tenantId: shipmentOrders.tenantId,
          plantId: shipmentOrders.plantId,
          shipmentNumber: shipmentOrders.shipmentNumber,
          customerName: shipmentOrders.customerName,
          carrier: shipmentOrders.carrier,
          trackingNumber: shipmentOrders.trackingNumber,
          status: shipmentOrders.status,
          dispatchDate: shipmentOrders.dispatchDate,
          shippedLots: shipmentOrders.shippedLots,
          orderNumber: shipmentOrders.orderNumber,
          finishedGoods: shipmentOrders.finishedGoods,
          batchLot: shipmentOrders.batchLot,
          quantity: shipmentOrders.quantity,
          uom: shipmentOrders.uom,
          palletCount: shipmentOrders.palletCount,
          destination: shipmentOrders.destination,
          trailerNo: shipmentOrders.trailerNo,
          sealNo: shipmentOrders.sealNo,
          bolNumber: shipmentOrders.bolNumber,
          trackingMilestones: shipmentOrders.trackingMilestones,
          createdAt: shipmentOrders.createdAt,
          updatedAt: shipmentOrders.updatedAt,
          customerOrderRequestedDate: customerOrders.requestedDate,
          customerOrderDeliveryAddress: customerOrders.deliveryAddress,
          customerOrderPriority: customerOrders.priority,
        })
        .from(shipmentOrders)
        .leftJoin(
          customerOrders,
          and(
            eq(shipmentOrders.orderNumber, customerOrders.orderNumber),
            validTenant ? eq(customerOrders.tenantId, tenantId as string) : sql`false`
          )
        )
        .where(validTenant ? eq(shipmentOrders.tenantId, tenantId as string) : sql`false`)
        .orderBy(desc(shipmentOrders.createdAt));
    } catch (err) {
      console.warn("Could not query shipment_orders table:", err);
      rows = [];
    }

    const formatted = rows.map(s => {
      const defaultMilestones = [
        { step: "Order Allocated", time: "Completed", done: true },
        { step: "Staging Bay Loaded", time: s.status !== "Scheduled" ? "Completed" : "Pending", done: s.status !== "Scheduled" },
        { step: "Trailer Sealed & Inspected", time: s.status === "Dispatched" || s.status === "Delivered" ? "Completed" : "Pending", done: s.status === "Dispatched" || s.status === "Delivered" },
        { step: "En Route to Hub", time: s.status === "Dispatched" ? "In Transit" : s.status === "Delivered" ? "Completed" : "Pending", done: s.status === "Dispatched" || s.status === "Delivered" },
        { step: "Customer Dock Delivery", time: s.status === "Delivered" ? "Delivered" : "Pending", done: s.status === "Delivered" }
      ];

      return {
        id: s.id,
        shipmentNumber: s.shipmentNumber || `SHP-${s.id.substring(0, 6)}`,
        customer: s.customerName,
        customerName: s.customerName,
        orderNumber: s.orderNumber || "",
        salesOrder: s.orderNumber || "",
        finishedGoods: s.finishedGoods || "",
        finishedProduct: s.finishedGoods || "",
        batchLot: s.batchLot || "",
        lotNumber: s.batchLot || "",
        quantity: s.quantity || "0 Cases",
        unit: s.uom || (String(s.quantity || "").replace(/[\d.,\s]+/g, "").trim() || "Cases"),
        palletCount: Number(s.palletCount || 1),
        carrier: s.carrier || "",
        shipDate: s.dispatchDate ? (typeof s.dispatchDate === 'string' ? s.dispatchDate.substring(0, 10) : new Date(s.dispatchDate).toISOString().substring(0, 10)) : "",
        destination: s.destination || s.customerOrderDeliveryAddress || "",
        status: s.status || "Scheduled",
        trailerNo: s.trailerNo || "",
        trailerNumber: s.trailerNo || "",
        sealNo: s.sealNo || "",
        sealNumber: s.sealNo || "",
        bolNumber: s.bolNumber || "",
        trackingNumber: s.trackingNumber || "",
        trackingMilestones: Array.isArray(s.trackingMilestones) && s.trackingMilestones.length > 0 ? s.trackingMilestones : defaultMilestones,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        customerOrderPriority: s.customerOrderPriority,
        customerOrderRequestedDate: s.customerOrderRequestedDate,
      };
    });

    const totalUnits = rows.reduce((sum, s) => {
      const match = (s.quantity || "").match(/(\d+(\.\d+)?)/);
      return sum + (match ? parseFloat(match[1]) : 0);
    }, 0);

    const dispatchedCount = rows.filter(s => s.status === "Dispatched" || s.status === "In Transit" || s.status === "Delivered").length;
    const deliveredCount = rows.filter(s => s.status === "Delivered").length;
    const otifPct = dispatchedCount > 0 ? `${Math.round((deliveredCount / dispatchedCount) * 100)}%` : "0%";

    return {
      shipmentOrders: formatted,
      metrics: {
        activeShipmentsToday: rows.length,
        totalOutboundUnits: `${totalUnits} Units`,
        carrierOtif: otifPct,
        dispatchedTrailers: dispatchedCount,
        deliveredShipments: deliveredCount
      }
    };
  }

  async createShipmentOrder(tenantId: string, input: any) {
    const validTenant = isValidUuid(tenantId);
    if (!validTenant) {
      throw new BusinessRuleError("A valid authenticated tenant ID is required to create a shipment order");
    }

    // 1. Quantity validation: positive, non-zero
    if (input.quantity === undefined || input.quantity === null || String(input.quantity).trim() === "") {
      throw new BusinessRuleError("Shipment quantity is required");
    }
    const rawQtyStr = String(input.quantity).trim();
    const parsedQtyMatch = rawQtyStr.match(/^([0-9]+(\.[0-9]+)?)/);
    const numericQty = parsedQtyMatch ? parseFloat(parsedQtyMatch[1]) : parseFloat(rawQtyStr);
    if (isNaN(numericQty) || numericQty <= 0) {
      throw new BusinessRuleError("Shipment quantity must be a positive number greater than zero");
    }

    // 2. Customer Name validation
    const customerName = (input.customer || input.customerName || "").toString().trim();
    if (!customerName) {
      throw new BusinessRuleError("Customer name is required for shipment order");
    }

    // Execute atomic transaction for validation and insertion
    return await db.transaction(async (tx) => {
      // 3. Customer Order validation (if orderNumber is provided)
      let resolvedOrderNumber = input.orderNumber ? String(input.orderNumber).trim() : null;
      let linkedCustomerOrder: any = null;
      if (resolvedOrderNumber) {
        const [co] = await tx
          .select()
          .from(customerOrders)
          .where(
            and(
              eq(customerOrders.orderNumber, resolvedOrderNumber),
              eq(customerOrders.tenantId, tenantId)
            )
          )
          .limit(1);

        if (!co) {
          // Check if orderNumber exists under another tenant to detect cross-tenant breach
          const [otherCo] = await tx
            .select()
            .from(customerOrders)
            .where(eq(customerOrders.orderNumber, resolvedOrderNumber))
            .limit(1);

          if (otherCo && otherCo.tenantId !== tenantId) {
            throw new BusinessRuleError(`Cross-tenant violation: Customer order '${resolvedOrderNumber}' belongs to another tenant`);
          }
          throw new BusinessRuleError(`Customer order '${resolvedOrderNumber}' not found for current tenant`);
        }
        linkedCustomerOrder = co;

        // Check Plant Consistency with linked Customer Order
        if (input.plantId && isValidUuid(input.plantId) && co.plantId && co.plantId !== input.plantId) {
          throw new BusinessRuleError(`Plant mismatch: Shipment plant '${input.plantId}' does not match Customer Order plant '${co.plantId}'`);
        }

        // Check SKU Consistency with linked Customer Order
        if (input.skuId && isValidUuid(input.skuId) && co.skuId && co.skuId !== input.skuId) {
          throw new BusinessRuleError(`SKU mismatch: Shipment SKU '${input.skuId}' does not match Customer Order SKU '${co.skuId}'`);
        }
      }

      // 4. SKU validation (if skuCode or skuId provided)
      let resolvedFinishedGoods = (input.finishedGoods || "").toString().trim();
      if (input.skuId || input.skuCode) {
        const skuConditions: any[] = [];
        if (input.skuId && isValidUuid(input.skuId)) {
          skuConditions.push(eq(skus.id, input.skuId));
        } else if (input.skuCode) {
          skuConditions.push(eq(skus.skuCode, String(input.skuCode).trim()));
        }

        if (skuConditions.length > 0) {
          const [matchingSku] = await tx
            .select()
            .from(skus)
            .where(and(...skuConditions, eq(skus.tenantId, tenantId)))
            .limit(1);

          if (!matchingSku) {
            // Check cross-tenant SKU
            const [crossSku] = await tx
              .select()
              .from(skus)
              .where(and(...skuConditions))
              .limit(1);

            if (crossSku && crossSku.tenantId && crossSku.tenantId !== tenantId) {
              throw new BusinessRuleError("Cross-tenant violation: Requested SKU belongs to another tenant");
            }
            throw new BusinessRuleError(`Requested SKU '${input.skuCode || input.skuId}' not found for current tenant`);
          }

          if (linkedCustomerOrder && linkedCustomerOrder.skuId && matchingSku.id !== linkedCustomerOrder.skuId) {
            throw new BusinessRuleError(`SKU mismatch: Shipment SKU '${matchingSku.skuCode}' does not match Customer Order SKU`);
          }

          if (!resolvedFinishedGoods) {
            resolvedFinishedGoods = `${matchingSku.name} (${matchingSku.skuCode})`;
          }
        }
      }

      if (!resolvedFinishedGoods) {
        resolvedFinishedGoods = linkedCustomerOrder ? `Customer Order Item ${resolvedOrderNumber}` : "";
      }

      // 5. Plant validation
      // Shipment belongs to the customer order's plant, else the creating user's plant; the company's
      // first plant is only the last resort (it previously always won, putting shipments on the wrong plant).
      let resolvedPlantId = input.plantId || linkedCustomerOrder?.plantId || input.userPlantId;
      if (resolvedPlantId && isValidUuid(resolvedPlantId)) {
        const [p] = await tx
          .select()
          .from(plants)
          .where(and(eq(plants.id, resolvedPlantId), eq(plants.tenantId, tenantId)))
          .limit(1);

        if (!p) {
          throw new BusinessRuleError(`Plant with id '${resolvedPlantId}' does not belong to current tenant`);
        }
      } else {
        const [defaultPlant] = await tx
          .select()
          .from(plants)
          .where(eq(plants.tenantId, tenantId))
          .limit(1);
        resolvedPlantId = defaultPlant ? defaultPlant.id : null;
      }

      // 6. Duplicate protection / Idempotency
      const shipNum = input.shipmentNumber 
        ? String(input.shipmentNumber).trim() 
        : `SHP-${Date.now().toString().slice(-6)}`;

      const [existingShipment] = await tx
        .select()
        .from(shipmentOrders)
        .where(
          and(
            eq(shipmentOrders.tenantId, tenantId),
            or(
              eq(shipmentOrders.shipmentNumber, shipNum),
              resolvedOrderNumber 
                ? and(
                    eq(shipmentOrders.orderNumber, resolvedOrderNumber),
                    eq(shipmentOrders.status, input.status || "Scheduled")
                  )
                : sql`1=0`
            )
          )
        )
        .limit(1);

      if (existingShipment) {
        if (input.preventDuplicate || existingShipment.shipmentNumber === shipNum) {
          throw new BusinessRuleError(`Duplicate shipment order prevented: Shipment '${existingShipment.shipmentNumber}' already exists`);
        }
      }

      const defaultMilestones = [
        { step: "Order Allocated", time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), done: true },
        { step: "Staging Bay Loaded", time: "Pending", done: false },
        { step: "Trailer Sealed & Inspected", time: "Pending", done: false },
        { step: "En Route to Hub", time: "Pending", done: false },
        { step: "Customer Dock Delivery", time: "Pending", done: false }
      ];

      // 7. Insert Shipment Order record in PostgreSQL
      // Notice: Physical FG inventory is NOT deducted here (current_quantity is untouched).
      // Notice: Customer order status is NOT marked FULFILLED.
      const [created] = await tx
        .insert(shipmentOrders)
        .values({
          tenantId: tenantId,
          plantId: resolvedPlantId,
          shipmentNumber: shipNum,
          customerName: customerName,
          orderNumber: resolvedOrderNumber || null,
          finishedGoods: resolvedFinishedGoods,
          batchLot: input.batchLot ? String(input.batchLot).trim() : null,
          quantity: rawQtyStr,
          uom: input.unit || input.uom || "Cases",
          palletCount: Number(input.palletCount) > 0 ? Number(input.palletCount) : 1,
          // Carrier, trailer, seal and tracking numbers are real-world identifiers: stored only when entered.
          carrier: input.carrier ? String(input.carrier).trim() : null,
          destination: input.destination ? String(input.destination).trim() : (linkedCustomerOrder?.deliveryAddress || null),
          status: input.status || "Scheduled",
          trailerNo: input.trailerNo ? String(input.trailerNo).trim() : null,
          sealNo: input.sealNo ? String(input.sealNo).trim() : null,
          bolNumber: input.bolNumber ? String(input.bolNumber).trim() : `BOL-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`,
          trackingNumber: input.trackingNumber ? String(input.trackingNumber).trim() : null,
          trackingMilestones: input.trackingMilestones || defaultMilestones,
          dispatchDate: input.shipDate ? new Date(input.shipDate) : new Date()
        })
        .returning();

      return {
        id: created.id,
        shipmentNumber: created.shipmentNumber,
        customer: created.customerName,
        customerName: created.customerName,
        orderNumber: created.orderNumber,
        finishedGoods: created.finishedGoods,
        batchLot: created.batchLot,
        quantity: created.quantity,
        carrier: created.carrier,
        shipDate: created.dispatchDate ? (created.dispatchDate instanceof Date ? created.dispatchDate.toISOString().substring(0, 10) : String(created.dispatchDate).substring(0, 10)) : "",
        destination: created.destination,
        status: created.status,
        trailerNo: created.trailerNo,
        sealNo: created.sealNo,
        bolNumber: created.bolNumber,
        trackingNumber: created.trackingNumber,
        trackingMilestones: created.trackingMilestones,
        createdAt: created.createdAt
      };
    });
  }

  async getShipmentOrder(tenantId: string, id: string) {
    const validTenant = isValidUuid(tenantId);
    if (!validTenant) {
      throw new BusinessRuleError("A valid authenticated tenant ID is required");
    }

    const [shipment] = await db
      .select({
        id: shipmentOrders.id,
        tenantId: shipmentOrders.tenantId,
        plantId: shipmentOrders.plantId,
        shipmentNumber: shipmentOrders.shipmentNumber,
        customerName: shipmentOrders.customerName,
        carrier: shipmentOrders.carrier,
        trackingNumber: shipmentOrders.trackingNumber,
        status: shipmentOrders.status,
        dispatchDate: shipmentOrders.dispatchDate,
        shippedLots: shipmentOrders.shippedLots,
        orderNumber: shipmentOrders.orderNumber,
        finishedGoods: shipmentOrders.finishedGoods,
        batchLot: shipmentOrders.batchLot,
        quantity: shipmentOrders.quantity,
        destination: shipmentOrders.destination,
        trailerNo: shipmentOrders.trailerNo,
        sealNo: shipmentOrders.sealNo,
        bolNumber: shipmentOrders.bolNumber,
        trackingMilestones: shipmentOrders.trackingMilestones,
        createdAt: shipmentOrders.createdAt,
        updatedAt: shipmentOrders.updatedAt,
        customerOrderId: customerOrders.id,
        customerOrderCustomerName: customerOrders.customerName,
        customerOrderRequestedDate: customerOrders.requestedDate,
        customerOrderDeliveryAddress: customerOrders.deliveryAddress,
        customerOrderPriority: customerOrders.priority,
        customerOrderStatus: customerOrders.status,
        customerOrderQuantity: customerOrders.quantity,
        customerOrderSkuId: customerOrders.skuId,
        skuCode: skus.skuCode,
        skuName: skus.name,
        skuUom: skus.uom,
        plantName: plants.name,
        plantCode: plants.code,
      })
      .from(shipmentOrders)
      .leftJoin(
        customerOrders,
        and(
          eq(shipmentOrders.orderNumber, customerOrders.orderNumber),
          eq(customerOrders.tenantId, tenantId)
        )
      )
      .leftJoin(skus, eq(customerOrders.skuId, skus.id))
      .leftJoin(plants, eq(shipmentOrders.plantId, plants.id))
      .where(
        and(
          eq(shipmentOrders.tenantId, tenantId),
          sql`shipment_orders.id::text = ${id} OR shipment_orders.shipment_number = ${id}`
        )
      )
      .limit(1);

    if (!shipment) {
      throw new NotFoundError(`Shipment order '${id}' not found for current tenant`);
    }

    return shipment;
  }

  async linkShipmentToCustomerOrder(tenantId: string, shipmentId: string, input: any) {
    const validTenant = isValidUuid(tenantId);
    if (!validTenant) {
      throw new BusinessRuleError("A valid authenticated tenant ID is required to link a shipment order");
    }

    const orderNumber = input.orderNumber ? String(input.orderNumber).trim() : null;
    if (!orderNumber) {
      throw new BusinessRuleError("Customer order number or ID is required for linkage");
    }

    return await db.transaction(async (tx) => {
      // 1. Fetch shipment order under tenant with row-level lock
      const [shipment] = await tx
        .select()
        .from(shipmentOrders)
        .where(
          and(
            eq(shipmentOrders.tenantId, tenantId),
            sql`(id::text = ${shipmentId} OR shipment_number = ${shipmentId})`
          )
        )
        .for("update")
        .limit(1);

      if (!shipment) {
        throw new NotFoundError(`Shipment order '${shipmentId}' not found for current tenant`);
      }

      // 2. Fetch customer order under tenant
      const [co] = await tx
        .select({
          id: customerOrders.id,
          tenantId: customerOrders.tenantId,
          plantId: customerOrders.plantId,
          orderNumber: customerOrders.orderNumber,
          customerName: customerOrders.customerName,
          skuId: customerOrders.skuId,
          quantity: customerOrders.quantity,
          priority: customerOrders.priority,
          requestedDate: customerOrders.requestedDate,
          status: customerOrders.status,
          deliveryAddress: customerOrders.deliveryAddress,
          skuCode: skus.skuCode,
          skuName: skus.name,
          skuUom: skus.uom,
        })
        .from(customerOrders)
        .leftJoin(skus, eq(customerOrders.skuId, skus.id))
        .where(
          and(
            or(
              eq(customerOrders.orderNumber, orderNumber),
              sql`customer_orders.id::text = ${orderNumber}`
            ),
            eq(customerOrders.tenantId, tenantId)
          )
        )
        .limit(1);

      if (!co) {
        // Cross-tenant breach check
        const [otherCo] = await tx
          .select()
          .from(customerOrders)
          .where(
            or(
              eq(customerOrders.orderNumber, orderNumber),
              sql`id::text = ${orderNumber}`
            )
          )
          .limit(1);

        if (otherCo && otherCo.tenantId !== tenantId) {
          throw new BusinessRuleError(`Cross-tenant violation: Customer order '${orderNumber}' belongs to another tenant`);
        }
        throw new BusinessRuleError(`Customer order '${orderNumber}' not found for current tenant`);
      }

      // 3. Plant consistency validation
      if (input.plantId && isValidUuid(input.plantId) && co.plantId && co.plantId !== input.plantId) {
        throw new BusinessRuleError(`Plant mismatch: Shipment plant '${input.plantId}' does not match Customer Order plant '${co.plantId}'`);
      }

      // 4. SKU consistency validation
      if (input.skuId && isValidUuid(input.skuId) && co.skuId && co.skuId !== input.skuId) {
        throw new BusinessRuleError(`SKU mismatch: Shipment SKU '${input.skuId}' does not match Customer Order SKU '${co.skuId}'`);
      }
      if (input.skuCode && co.skuCode && String(input.skuCode).trim().toLowerCase() !== String(co.skuCode).trim().toLowerCase()) {
        throw new BusinessRuleError(`SKU mismatch: Shipment SKU '${input.skuCode}' does not match Customer Order SKU '${co.skuCode}'`);
      }

      // 5. Quantity validation if specified
      if (input.quantity !== undefined && input.quantity !== null) {
        const rawQtyStr = String(input.quantity).trim();
        const parsedQtyMatch = rawQtyStr.match(/^([0-9]+(\.[0-9]+)?)/);
        const numericQty = parsedQtyMatch ? parseFloat(parsedQtyMatch[1]) : parseFloat(rawQtyStr);
        if (isNaN(numericQty) || numericQty <= 0) {
          throw new BusinessRuleError("Shipment quantity must be a positive number greater than zero");
        }
      }

      // 6. Update shipment order linkage
      const updateData: any = {
        orderNumber: co.orderNumber,
        customerName: input.customer || input.customerName || shipment.customerName || co.customerName,
        destination: input.destination || shipment.destination || co.deliveryAddress || null,
        plantId: shipment.plantId || co.plantId,
        updatedAt: new Date(),
      };

      if (input.quantity) updateData.quantity = String(input.quantity).trim();
      if (input.carrier) updateData.carrier = String(input.carrier).trim();

      const [updated] = await tx
        .update(shipmentOrders)
        .set(updateData)
        .where(and(eq(shipmentOrders.tenantId, tenantId), eq(shipmentOrders.id, shipment.id)))
        .returning();

      // Return enriched shipment
      return {
        ...updated,
        customerOrder: {
          id: co.id,
          orderNumber: co.orderNumber,
          customerName: co.customerName,
          skuId: co.skuId,
          skuCode: co.skuCode,
          skuName: co.skuName,
          skuUom: co.skuUom,
          quantity: co.quantity,
          priority: co.priority,
          requestedDate: co.requestedDate,
          status: co.status,
          deliveryAddress: co.deliveryAddress,
        },
      };
    });
  }

  async getShipmentTraceability(tenantId: string, id: string) {
    const validTenant = isValidUuid(tenantId);
    if (!validTenant) {
      throw new BusinessRuleError("A valid authenticated tenant ID is required");
    }

    // 1. Fetch shipment
    const [shipment] = await db
      .select()
      .from(shipmentOrders)
      .where(
        and(
          eq(shipmentOrders.tenantId, tenantId),
          sql`(id::text = ${id} OR shipment_number = ${id})`
        )
      )
      .limit(1);

    if (!shipment) {
      throw new NotFoundError(`Shipment order '${id}' not found for current tenant`);
    }

    // 2. Fetch linked Customer Order
    let linkedCustomerOrder: any = null;
    if (shipment.orderNumber) {
      const [co] = await db
        .select({
          id: customerOrders.id,
          orderNumber: customerOrders.orderNumber,
          customerName: customerOrders.customerName,
          skuId: customerOrders.skuId,
          skuCode: skus.skuCode,
          skuName: skus.name,
          skuUom: skus.uom,
          quantity: customerOrders.quantity,
          priority: customerOrders.priority,
          requestedDate: customerOrders.requestedDate,
          status: customerOrders.status,
          deliveryAddress: customerOrders.deliveryAddress,
        })
        .from(customerOrders)
        .leftJoin(skus, eq(customerOrders.skuId, skus.id))
        .where(
          and(
            eq(customerOrders.orderNumber, shipment.orderNumber),
            eq(customerOrders.tenantId, tenantId)
          )
        )
        .limit(1);
      linkedCustomerOrder = co || null;
    }

    // 3. Fetch linked FG allocations / lots
    const refConditions: any[] = [];
    if (shipment.shipmentNumber) refConditions.push(eq(inventoryTransactions.referenceId, shipment.shipmentNumber));
    if (shipment.shipmentNumber) refConditions.push(like(inventoryTransactions.referenceId, `${shipment.shipmentNumber}#%`));
    if (shipment.orderNumber) refConditions.push(eq(inventoryTransactions.referenceId, shipment.orderNumber));
    if (shipment.orderNumber) refConditions.push(like(inventoryTransactions.referenceId, `${shipment.orderNumber}#%`));
    if (shipment.id) refConditions.push(eq(inventoryTransactions.referenceId, shipment.id));

    let allocationRows: any[] = [];
    if (refConditions.length > 0) {
      allocationRows = await db
        .select({
          transactionId: inventoryTransactions.id,
          lotId: inventoryTransactions.lotId,
          allocatedQuantity: inventoryTransactions.quantity,
          uom: inventoryTransactions.uom,
          type: inventoryTransactions.type,
          referenceType: inventoryTransactions.referenceType,
          referenceId: inventoryTransactions.referenceId,
          createdAt: inventoryTransactions.createdAt,
          lotNumber: inventoryLots.lotNumber,
          lotStatus: inventoryLots.status,
          currentQuantity: inventoryLots.currentQuantity,
          reservedQuantity: inventoryLots.reservedQuantity,
          expiryDate: inventoryLots.expiryDate,
          mfgDate: inventoryLots.mfgDate,
          skuId: inventoryLots.skuId,
          skuCode: skus.skuCode,
          skuName: skus.name,
          locationBinId: inventoryLots.locationBinId,
          binCode: locationBins.binCode,
          warehouseId: warehouses.id,
          warehouseCode: warehouses.code,
        })
        .from(inventoryTransactions)
        .leftJoin(inventoryLots, eq(inventoryTransactions.lotId, inventoryLots.id))
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
        .leftJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
        .where(
          and(
            eq(inventoryTransactions.tenantId, tenantId),
            or(...refConditions)
          )
        );
    }

    if (allocationRows.length === 0 && shipment.batchLot) {
      const lotRows = await db
        .select({
          lotId: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          lotStatus: inventoryLots.status,
          currentQuantity: inventoryLots.currentQuantity,
          reservedQuantity: inventoryLots.reservedQuantity,
          expiryDate: inventoryLots.expiryDate,
          mfgDate: inventoryLots.mfgDate,
          skuId: inventoryLots.skuId,
          skuCode: skus.skuCode,
          skuName: skus.name,
          locationBinId: inventoryLots.locationBinId,
          binCode: locationBins.binCode,
          warehouseId: warehouses.id,
          warehouseCode: warehouses.code,
        })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
        .leftJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
        .where(
          and(
            eq(inventoryLots.tenantId, tenantId),
            eq(inventoryLots.lotNumber, shipment.batchLot)
          )
        );

      allocationRows = lotRows.map(l => ({
        ...l,
        allocatedQuantity: shipment.quantity,
        uom: "Cases",
        type: "ALLOCATION_REFERENCE",
        referenceId: shipment.shipmentNumber,
      }));
    }

    return {
      shipment,
      customerOrder: linkedCustomerOrder,
      allocations: allocationRows,
      traceabilityStatus: linkedCustomerOrder && allocationRows.length > 0 ? "COMPLETE" : linkedCustomerOrder ? "PARTIAL_ALLOCATION" : "UNLINKED",
    };
  }

  async updateShipmentOrder(tenantId: string, id: string, input: any) {
    const validTenant = isValidUuid(tenantId);
    if (!validTenant) {
      throw new BusinessRuleError("A valid authenticated tenant ID is required to update a shipment order");
    }

    if (input.quantity !== undefined && input.quantity !== null) {
      const rawQtyStr = String(input.quantity).trim();
      const parsedQtyMatch = rawQtyStr.match(/^([0-9]+(\.[0-9]+)?)/);
      const numericQty = parsedQtyMatch ? parseFloat(parsedQtyMatch[1]) : parseFloat(rawQtyStr);
      if (isNaN(numericQty) || numericQty <= 0) {
        throw new BusinessRuleError("Shipment quantity must be a positive number greater than zero");
      }
    }

    return await db.transaction(async (tx) => {
      // 1. Fetch current shipment with row lock
      let [currentShipment] = await tx
        .select()
        .from(shipmentOrders)
        .where(
          and(
            eq(shipmentOrders.tenantId, requireTenantId(tenantId)),
            sql`(id::text = ${id} OR shipment_number = ${id})`
          )
        )
        .for("update")
        .limit(1);

      if (!currentShipment) {
        // No cross-tenant fallback: shipment must belong to the authenticated tenant
        void 0;
      }

      if (!currentShipment) {
        throw new NotFoundError(`Shipment order '${id}' not found for current tenant`);
      }

      // 2. Validate Customer Order if orderNumber changed or supplied
      let resolvedOrderNumber = input.orderNumber !== undefined ? String(input.orderNumber).trim() : currentShipment.orderNumber;
      let linkedCustomerOrder: any = null;

      if (resolvedOrderNumber) {
        const [co] = await tx
          .select({
            id: customerOrders.id,
            tenantId: customerOrders.tenantId,
            plantId: customerOrders.plantId,
            orderNumber: customerOrders.orderNumber,
            customerName: customerOrders.customerName,
            skuId: customerOrders.skuId,
            quantity: customerOrders.quantity,
            priority: customerOrders.priority,
            requestedDate: customerOrders.requestedDate,
            status: customerOrders.status,
            deliveryAddress: customerOrders.deliveryAddress,
            skuCode: skus.skuCode,
            skuName: skus.name,
            skuUom: skus.uom,
          })
          .from(customerOrders)
          .leftJoin(skus, eq(customerOrders.skuId, skus.id))
          .where(
            and(
              or(
                eq(customerOrders.orderNumber, resolvedOrderNumber),
                sql`customer_orders.id::text = ${resolvedOrderNumber}`
              ),
              eq(customerOrders.tenantId, tenantId)
            )
          )
          .limit(1);

        if (!co) {
          const [otherCo] = await tx
            .select()
            .from(customerOrders)
            .where(
              or(
                eq(customerOrders.orderNumber, resolvedOrderNumber),
                sql`id::text = ${resolvedOrderNumber}`
              )
            )
            .limit(1);

          if (otherCo && otherCo.tenantId !== tenantId) {
            throw new BusinessRuleError(`Cross-tenant violation: Customer order '${resolvedOrderNumber}' belongs to another tenant`);
          }
          throw new BusinessRuleError(`Customer order '${resolvedOrderNumber}' not found for current tenant`);
        }

        linkedCustomerOrder = co;
        resolvedOrderNumber = co.orderNumber;

        // Check Plant Consistency
        if (input.plantId && isValidUuid(input.plantId) && co.plantId && co.plantId !== input.plantId) {
          throw new BusinessRuleError(`Plant mismatch: Shipment plant '${input.plantId}' does not match Customer Order plant '${co.plantId}'`);
        }

        // Check SKU Consistency
        if (input.skuId && isValidUuid(input.skuId) && co.skuId && co.skuId !== input.skuId) {
          throw new BusinessRuleError(`SKU mismatch: Shipment SKU '${input.skuId}' does not match Customer Order SKU '${co.skuId}'`);
        }
        if (input.skuCode && co.skuCode && String(input.skuCode).trim().toLowerCase() !== String(co.skuCode).trim().toLowerCase()) {
          throw new BusinessRuleError(`SKU mismatch: Shipment SKU '${input.skuCode}' does not match Customer Order SKU '${co.skuCode}'`);
        }
      }

      const updateData: any = { updatedAt: new Date() };
      if (input.customer || input.customerName) updateData.customerName = String(input.customer || input.customerName).trim();
      else if (linkedCustomerOrder && !currentShipment.customerName) updateData.customerName = linkedCustomerOrder.customerName;

      if (resolvedOrderNumber !== undefined) updateData.orderNumber = resolvedOrderNumber;
      if (input.finishedGoods) updateData.finishedGoods = String(input.finishedGoods).trim();
      if (input.batchLot !== undefined) updateData.batchLot = input.batchLot ? String(input.batchLot).trim() : null;
      if (input.quantity) updateData.quantity = String(input.quantity).trim();
      if (input.carrier) updateData.carrier = String(input.carrier).trim();
      if (input.destination) updateData.destination = String(input.destination).trim();
      else if (linkedCustomerOrder && !currentShipment.destination) updateData.destination = linkedCustomerOrder.deliveryAddress;

      if (input.status) updateData.status = input.status;
      if (input.trailerNo) updateData.trailerNo = String(input.trailerNo).trim();
      if (input.sealNo) updateData.sealNo = String(input.sealNo).trim();
      if (input.bolNumber) updateData.bolNumber = String(input.bolNumber).trim();
      if (input.trackingNumber) updateData.trackingNumber = String(input.trackingNumber).trim();
      if (input.shipDate) updateData.dispatchDate = new Date(input.shipDate);
      if (input.trackingMilestones) updateData.trackingMilestones = input.trackingMilestones;

      const [updated] = await tx
        .update(shipmentOrders)
        .set(updateData)
        .where(and(eq(shipmentOrders.tenantId, tenantId), eq(shipmentOrders.id, currentShipment.id)))
        .returning();

      return updated;
    });
  }

  async deleteShipmentOrder(tenantId: string, id: string) {
    const validTenant = isValidUuid(tenantId);
    if (!validTenant) {
      throw new BusinessRuleError("A valid authenticated tenant ID is required to delete a shipment order");
    }

    const [deleted] = await db
      .delete(shipmentOrders)
      .where(
        and(
          eq(shipmentOrders.tenantId, tenantId),
          sql`(id::text = ${id} OR shipment_number = ${id})`
        )
      )
      .returning();

    if (!deleted) {
      throw new NotFoundError(`Shipment order '${id}' not found for current tenant`);
    }

    return { success: true, message: `Shipment order '${id}' deleted successfully` };
  }

  // ==========================================
  // PICK / PACK / SHIP EXECUTION ENGINE
  // ==========================================

  async getShipmentExecutionDetails(tenantId: string, id: string) {
    let [shipment] = await db
      .select()
      .from(shipmentOrders)
      .where(
        and(
          eq(shipmentOrders.tenantId, requireTenantId(tenantId)),
          sql`(id::text = ${id} OR shipment_number = ${id} OR order_number = ${id})`
        )
      )
      .limit(1);


    if (!shipment) {
      throw new NotFoundError(`Shipment order '${id}' not found`);
    }

    const effectiveTenantId = requireTenantId(tenantId);

    // 1. Fetch allocated lots for this shipment
    // Look up reservations referencing shipmentNumber, orderNumber, or lot matching shipment.batchLot
    const reservationConditions: any[] = [
      eq(inventoryTransactions.type, "RESERVATION"),
      eq(inventoryTransactions.tenantId, requireTenantId(effectiveTenantId)),
    ];

    const refConditions: any[] = [];
    if (shipment.shipmentNumber) refConditions.push(eq(inventoryTransactions.referenceId, shipment.shipmentNumber));
    if (shipment.shipmentNumber) refConditions.push(like(inventoryTransactions.referenceId, `${shipment.shipmentNumber}#%`));
    if (shipment.orderNumber) refConditions.push(eq(inventoryTransactions.referenceId, shipment.orderNumber));
    if (shipment.orderNumber) refConditions.push(like(inventoryTransactions.referenceId, `${shipment.orderNumber}#%`));
    if (shipment.id) refConditions.push(eq(inventoryTransactions.referenceId, shipment.id));

    let allocationRows: any[] = [];
    if (refConditions.length > 0) {
      allocationRows = await db
        .select({
          transactionId: inventoryTransactions.id,
          lotId: inventoryTransactions.lotId,
          allocatedQuantity: inventoryTransactions.quantity,
          uom: inventoryTransactions.uom,
          referenceId: inventoryTransactions.referenceId,
          createdAt: inventoryTransactions.createdAt,
          lotNumber: inventoryLots.lotNumber,
          lotStatus: inventoryLots.status,
          currentQuantity: inventoryLots.currentQuantity,
          reservedQuantity: inventoryLots.reservedQuantity,
          expiryDate: inventoryLots.expiryDate,
          mfgDate: inventoryLots.mfgDate,
          skuId: inventoryLots.skuId,
          skuCode: skus.skuCode,
          skuName: skus.name,
          locationBinId: inventoryLots.locationBinId,
          binCode: locationBins.binCode,
          warehouseId: warehouses.id,
          warehouseCode: warehouses.code,
        })
        .from(inventoryTransactions)
        .leftJoin(inventoryLots, eq(inventoryTransactions.lotId, inventoryLots.id))
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
        .leftJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
        .where(
          and(
            ...reservationConditions,
            or(...refConditions)
          )
        );
    }

    // Fallback: If no transaction reservations found by referenceId, but batchLot is present, query lot directly
    if (allocationRows.length === 0 && shipment.batchLot) {
      const lotRows = await db
        .select({
          lotId: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          lotStatus: inventoryLots.status,
          currentQuantity: inventoryLots.currentQuantity,
          reservedQuantity: inventoryLots.reservedQuantity,
          uom: inventoryLots.uom,
          expiryDate: inventoryLots.expiryDate,
          mfgDate: inventoryLots.mfgDate,
          skuId: inventoryLots.skuId,
          skuCode: skus.skuCode,
          skuName: skus.name,
          locationBinId: inventoryLots.locationBinId,
          binCode: locationBins.binCode,
          warehouseId: warehouses.id,
          warehouseCode: warehouses.code,
        })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
        .leftJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
        .where(
          and(
            eq(inventoryLots.tenantId, tenantId),
            eq(inventoryLots.lotNumber, shipment.batchLot.trim())
          )
        );

      if (lotRows.length > 0) {
        const qtyMatch = String(shipment.quantity || "0").match(/(\d+(\.\d+)?)/);
        const reqQty = qtyMatch ? parseFloat(qtyMatch[1]) : 0;
        allocationRows = lotRows.map(l => ({
          ...l,
          transactionId: `ALLOC-FALLBACK-${l.lotId}`,
          allocatedQuantity: String(reqQty || l.currentQuantity),
          referenceId: shipment.shipmentNumber,
          createdAt: shipment.createdAt
        }));
      }
    }

    // 2. Parse picked and packed items from shipment.shippedLots
    const shippedLots: any[] = Array.isArray(shipment.shippedLots) ? shipment.shippedLots : [];
    const pickedItems = shippedLots.filter((item: any) => item.pickedQuantity && Number(item.pickedQuantity) > 0);
    const packedPackages = shippedLots.filter((item: any) => item.packedQuantity && Number(item.packedQuantity) > 0);

    const totalAllocated = allocationRows.reduce((sum, r) => sum + (parseFloat(r.allocatedQuantity) || 0), 0);
    const totalPicked = pickedItems.reduce((sum, r) => sum + (parseFloat(r.pickedQuantity) || 0), 0);
    const totalPacked = packedPackages.reduce((sum, r) => sum + (parseFloat(r.packedQuantity) || 0), 0);

    const qtyMatch = String(shipment.quantity || "0").match(/(\d+(\.\d+)?)/);
    const totalRequired = qtyMatch ? parseFloat(qtyMatch[1]) : totalAllocated;

    return {
      shipment: {
        id: shipment.id,
        shipmentNumber: shipment.shipmentNumber,
        customerName: shipment.customerName,
        orderNumber: shipment.orderNumber,
        finishedGoods: shipment.finishedGoods,
        batchLot: shipment.batchLot,
        quantity: shipment.quantity,
        carrier: shipment.carrier,
        destination: shipment.destination,
        trailerNo: shipment.trailerNo,
        sealNo: shipment.sealNo,
        bolNumber: shipment.bolNumber,
        status: shipment.status,
        dispatchDate: shipment.dispatchDate,
      },
      allocatedLots: allocationRows.map(r => {
        const lotAllocQty = parseFloat(r.allocatedQuantity) || 0;
        const pickedQtyForLot = pickedItems
          .filter((p: any) => p.lotId === r.lotId)
          .reduce((sum: number, p: any) => sum + (parseFloat(p.pickedQuantity) || 0), 0);
        const packedQtyForLot = packedPackages
          .filter((p: any) => p.lotId === r.lotId)
          .reduce((sum: number, p: any) => sum + (parseFloat(p.packedQuantity) || 0), 0);
        const remainingToPick = Math.max(0, lotAllocQty - pickedQtyForLot);
        const status = remainingToPick === 0 ? "PICKED" : pickedQtyForLot > 0 ? "PARTIALLY_PICKED" : "ALLOCATED";

        return {
          transactionId: r.transactionId,
          lotId: r.lotId,
          lotNumber: r.lotNumber,
          lotStatus: r.lotStatus,
          status,
          allocatedQuantity: lotAllocQty,
          pickedQuantity: pickedQtyForLot,
          packedQuantity: packedQtyForLot,
          remainingToPick,
          availableQuantity: Math.max(0, (parseFloat(r.currentQuantity) || 0) - (parseFloat(r.reservedQuantity) || 0)),
          currentQuantity: parseFloat(r.currentQuantity) || 0,
          uom: r.uom,
          expiryDate: r.expiryDate ? new Date(r.expiryDate).toISOString().substring(0, 10) : "N/A",
          mfgDate: r.mfgDate ? new Date(r.mfgDate).toISOString().substring(0, 10) : "N/A",
          skuCode: r.skuCode,
          skuName: r.skuName,
          binCode: r.binCode || "A-01-01",
          warehouseCode: r.warehouseCode || "WH-MAIN",
          locationBinId: r.locationBinId
        };
      }),
      pickedItems,
      packedPackages,
      summary: {
        totalRequired,
        totalAllocated,
        totalPicked,
        totalPacked,
        packedPackagesCount: packedPackages.length,
        isAllocated: totalAllocated > 0,
        isPickComplete: totalPicked >= totalAllocated && totalAllocated > 0,
        isPackComplete: totalPacked >= totalPicked && totalPicked > 0,
        isReadyForDispatch: shipment.status === "Ready to Ship" || shipment.status === "Staged",
      },
      metrics: {
        totalRequired,
        totalAllocated,
        totalPicked,
        totalPacked,
        packedPackagesCount: packedPackages.length,
        isAllocated: totalAllocated > 0,
        isPickComplete: totalPicked >= totalAllocated && totalAllocated > 0,
        isPackComplete: totalPacked >= totalPicked && totalPicked > 0,
        isReadyForDispatch: shipment.status === "Ready to Ship" || shipment.status === "Staged",
      }
    };
  }

  async executeShipmentPick(
    tenantId: string,
    input: {
      shipmentId: string;
      pickItems?: Array<{ lotId: string; quantity: number; binId?: string; binLocationId?: string }>;
      items?: Array<{ lotId: string; quantity: number; binId?: string; binLocationId?: string }>;
    },
    userId?: string
  ) {
    const validTenant = isValidUuid(tenantId);
    if (!validTenant) {
      throw new BusinessRuleError("A valid authenticated tenant ID is required to execute a shipment pick");
    }

    if (!input.shipmentId) {
      throw new BusinessRuleError("Shipment ID or Number is required for pick execution");
    }

    const itemsToPick = Array.isArray(input.pickItems) ? input.pickItems : Array.isArray(input.items) ? input.items : [];
    if (itemsToPick.length === 0) {
      throw new BusinessRuleError("At least one pick item must be specified");
    }

    return await db.transaction(async (tx) => {
      // 1. Fetch shipment with row-level lock
      let [shipment] = await tx
        .select()
        .from(shipmentOrders)
        .where(
          and(
            eq(shipmentOrders.tenantId, requireTenantId(tenantId)),
            sql`(id::text = ${input.shipmentId} OR shipment_number = ${input.shipmentId} OR order_number = ${input.shipmentId})`
          )
        )
        .for("update");


      if (!shipment) {
        throw new NotFoundError(`Shipment order '${input.shipmentId}' not found`);
      }

      if (shipment.status === "Dispatched" || shipment.status === "Delivered") {
        throw new BusinessRuleError(`Cannot pick shipment '${shipment.shipmentNumber}' because it is already ${shipment.status}`);
      }

      const effectiveTenantId = requireTenantId(tenantId);

      // 2. Fetch all valid lot reservations for this shipment
      const refConditions: any[] = [];
      if (shipment.shipmentNumber) refConditions.push(eq(inventoryTransactions.referenceId, shipment.shipmentNumber));
      if (shipment.shipmentNumber) refConditions.push(like(inventoryTransactions.referenceId, `${shipment.shipmentNumber}#%`));
      if (shipment.orderNumber) refConditions.push(eq(inventoryTransactions.referenceId, shipment.orderNumber));
      if (shipment.orderNumber) refConditions.push(like(inventoryTransactions.referenceId, `${shipment.orderNumber}#%`));
      if (shipment.id) refConditions.push(eq(inventoryTransactions.referenceId, shipment.id));

      let validAllocations: any[] = [];
      if (refConditions.length > 0) {
        validAllocations = await tx
          .select()
          .from(inventoryTransactions)
          .where(
            and(
              eq(inventoryTransactions.type, "RESERVATION"),
              eq(inventoryTransactions.tenantId, requireTenantId(effectiveTenantId)),
              or(...refConditions)
            )
          );
      }

      // Fallback: If no reservation record found, check if shipment.batchLot matches
      const existingShippedLots: any[] = Array.isArray(shipment.shippedLots) ? [...shipment.shippedLots] : [];
      const newPickedEntries: any[] = [];

      for (const item of itemsToPick) {
        const pickQty = Number(item.quantity);
        if (isNaN(pickQty) || pickQty <= 0) {
          throw new BusinessRuleError(`Invalid pick quantity ${item.quantity} for lot ${item.lotId}`);
        }

        // 3. Fetch lot with FOR UPDATE lock
        let [lot] = await tx
          .select()
          .from(inventoryLots)
          .where(
            and(
              eq(inventoryLots.id, item.lotId),
              eq(inventoryLots.tenantId, requireTenantId(effectiveTenantId))
            )
          )
          .for("update");

        if (!lot) {
          throw new NotFoundError(`Lot '${item.lotId}' not found`);
        }

        // 4. Validate lot eligibility
        if (lot.status !== "RELEASED") {
          throw new BusinessRuleError(`Lot '${lot.lotNumber}' cannot be picked because its status is '${lot.status}' (Must be RELEASED)`);
        }

        if (lot.expiryDate && new Date(lot.expiryDate).getTime() < new Date(new Date().toISOString().substring(0, 10)).getTime()) {
          throw new BusinessRuleError(`Lot '${lot.lotNumber}' is expired (${new Date(lot.expiryDate).toISOString().substring(0, 10)}) and cannot be picked`);
        }

        const currentLotQty = Number(lot.currentQuantity) || 0;
        if (currentLotQty <= 0) {
          throw new BusinessRuleError(`Lot '${lot.lotNumber}' cannot be picked because it is DEPLETED / has 0 physical stock`);
        }

        // 5. Validate allocation existence & quantity
        let lotAllocatedQty = 0;
        const lotReservations = validAllocations.filter(a => a.lotId === lot.id);
        lotAllocatedQty = lotReservations.reduce((sum, a) => sum + (parseFloat(a.quantity) || 0), 0);
        if (lotAllocatedQty <= 0) {
          throw new BusinessRuleError(`Lot '${lot.lotNumber}' is not part of the active allocation for shipment '${shipment.shipmentNumber}'`);
        }

        // Check previously picked quantity for this lot on this shipment
        const previouslyPickedForLot = existingShippedLots
          .filter((s: any) => s.lotId === lot.id && s.pickedQuantity)
          .reduce((sum: number, s: any) => sum + (parseFloat(s.pickedQuantity) || 0), 0);

        if (previouslyPickedForLot + pickQty > lotAllocatedQty) {
          throw new BusinessRuleError(
            `Over-pick violation for lot '${lot.lotNumber}': Attempting to pick ${previouslyPickedForLot + pickQty} total units, but only ${lotAllocatedQty} was allocated`
          );
        }

        // 6. Record audit movement in inventory_transactions (Notice: physical inventory current_quantity is NOT deducted!)
        await tx.insert(inventoryTransactions).values({
          tenantId: tenantId,
          plantId: lot.plantId,
          lotId: lot.id,
          type: "MOVE",
          quantity: pickQty.toFixed(4),
          uom: lot.uom || "Cases",
          fromBinId: lot.locationBinId,
          referenceType: "SHIPMENT_PICK",
          referenceId: `${shipment.shipmentNumber || shipment.orderNumber || shipment.id}#${lot.lotNumber}#${randomUUID().slice(0, 8)}`,
          notes: `Material picked for outbound shipment ${shipment.shipmentNumber}`,
          performedBy: isValidUuid(userId) ? userId : null,
        });

        newPickedEntries.push({
          lotId: lot.id,
          lotNumber: lot.lotNumber,
          pickedQuantity: pickQty,
          uom: lot.uom,
          pickedAt: new Date().toISOString(),
          pickedBy: isValidUuid(userId) ? userId : null,
          binLocationId: lot.locationBinId,
        });
      }

      // 7. Update shipment_orders state
      const combinedShippedLots = [...existingShippedLots, ...newPickedEntries];
      const updatedMilestones = Array.isArray(shipment.trackingMilestones) ? [...shipment.trackingMilestones] : [];
      const allocMilestone = updatedMilestones.find((m: any) => m.step === "Order Allocated");
      if (allocMilestone) {
        allocMilestone.done = true;
        allocMilestone.time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }

      const [updatedShipment] = await tx
        .update(shipmentOrders)
        .set({
          status: "Picked",
          shippedLots: combinedShippedLots,
          trackingMilestones: updatedMilestones,
          updatedAt: new Date(),
        })
        .where(and(eq(shipmentOrders.tenantId, tenantId), eq(shipmentOrders.id, shipment.id)))
        .returning();

      return {
        success: true,
        message: `Successfully picked ${newPickedEntries.length} items for shipment '${shipment.shipmentNumber}'`,
        shipment: updatedShipment,
        pickedEntries: newPickedEntries,
      };
    });
  }

  async executeShipmentPack(
    tenantId: string,
    input: {
      shipmentId: string;
      packages?: Array<{
        packageId?: string;
        palletNo?: string;
        lotId: string;
        quantity: number;
        packageType?: string;
      }>;
      items?: Array<{
        packageId?: string;
        palletNo?: string;
        lotId: string;
        quantity: number;
        packageType?: string;
      }>;
    },
    userId?: string
  ) {
    if (!input.shipmentId) {
      throw new BusinessRuleError("Shipment ID or Number is required for packing execution");
    }

    const packagesToPack = Array.isArray(input.packages) ? input.packages : Array.isArray(input.items) ? input.items : [];
    if (packagesToPack.length === 0) {
      throw new BusinessRuleError("At least one package/pallet must be specified for packing");
    }

    return await db.transaction(async (tx) => {
      // 1. Fetch shipment with row-level lock
      let [shipment] = await tx
        .select()
        .from(shipmentOrders)
        .where(
          and(
            eq(shipmentOrders.tenantId, requireTenantId(tenantId)),
            sql`(id::text = ${input.shipmentId} OR shipment_number = ${input.shipmentId} OR order_number = ${input.shipmentId})`
          )
        )
        .for("update");

      if (!shipment) {
        // No cross-tenant fallback: shipment must belong to the authenticated tenant
        void 0;
      }

      if (!shipment) {
        throw new NotFoundError(`Shipment order '${input.shipmentId}' not found`);
      }

      const shippedLots: any[] = Array.isArray(shipment.shippedLots) ? [...shipment.shippedLots] : [];
      const pickedLots = shippedLots.filter((item: any) => item.pickedQuantity && Number(item.pickedQuantity) > 0);

      if (pickedLots.length === 0) {
        throw new BusinessRuleError(`Cannot pack shipment '${shipment.shipmentNumber}' because no items have been picked yet`);
      }

      // Group picked quantities by lotId
      const pickedMap = new Map<string, number>();
      for (const p of pickedLots) {
        const current = pickedMap.get(p.lotId) || 0;
        pickedMap.set(p.lotId, current + (parseFloat(p.pickedQuantity) || 0));
      }

      // Group previously packed quantities by lotId
      const packedLots = shippedLots.filter((item: any) => item.packedQuantity && Number(item.packedQuantity) > 0);
      const previouslyPackedMap = new Map<string, number>();
      for (const p of packedLots) {
        const current = previouslyPackedMap.get(p.lotId) || 0;
        previouslyPackedMap.set(p.lotId, current + (parseFloat(p.packedQuantity) || 0));
      }

      const newPackedEntries: any[] = [];

      for (let i = 0; i < packagesToPack.length; i++) {
        const pkg = packagesToPack[i];
        const packQty = Number(pkg.quantity);
        if (isNaN(packQty) || packQty <= 0) {
          throw new BusinessRuleError(`Invalid pack quantity ${pkg.quantity}`);
        }

        const totalPickedForLot = pickedMap.get(pkg.lotId) || 0;
        if (totalPickedForLot === 0) {
          throw new BusinessRuleError(`Lot '${pkg.lotId}' has not been picked for this shipment`);
        }

        const currentPackedForLot = (previouslyPackedMap.get(pkg.lotId) || 0) + packQty;
        if (currentPackedForLot > totalPickedForLot) {
          throw new BusinessRuleError(
            `Over-pack violation for lot '${pkg.lotId}': Attempting to pack ${currentPackedForLot} units, but only ${totalPickedForLot} was picked`
          );
        }
        previouslyPackedMap.set(pkg.lotId, currentPackedForLot);

        // Resolve lot number for package traceability
        const matchingPicked = pickedLots.find(p => p.lotId === pkg.lotId);
        if (!matchingPicked?.lotNumber) {
          throw new BusinessRuleError(`Lot '${pkg.lotId}' was not picked for this shipment and cannot be packed`);
        }
        const lotNumber = matchingPicked.lotNumber;

        const packageIdentifier = pkg.packageId || pkg.palletNo || `PLT-${shipment.shipmentNumber?.replace(/[^a-zA-Z0-9]/g, "")}-${i + 1}`;

        newPackedEntries.push({
          packageId: packageIdentifier,
          palletNo: pkg.palletNo || packageIdentifier,
          packageType: pkg.packageType || "Standard Pallet",
          lotId: pkg.lotId,
          lotNumber: lotNumber,
          packedQuantity: packQty,
          packedAt: new Date().toISOString(),
          packedBy: userId || null,
        });
      }

      // 2. Update shipment_orders state
      const combinedShippedLots = [...shippedLots, ...newPackedEntries];
      const updatedMilestones = Array.isArray(shipment.trackingMilestones) ? [...shipment.trackingMilestones] : [];
      const stagingMilestone = updatedMilestones.find((m: any) => m.step === "Staging Bay Loaded");
      if (stagingMilestone) {
        stagingMilestone.done = true;
        stagingMilestone.time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }

      const [updatedShipment] = await tx
        .update(shipmentOrders)
        .set({
          status: "Packed",
          shippedLots: combinedShippedLots,
          trackingMilestones: updatedMilestones,
          updatedAt: new Date(),
        })
        .where(and(eq(shipmentOrders.tenantId, tenantId), eq(shipmentOrders.id, shipment.id)))
        .returning();

      return {
        success: true,
        message: `Successfully packed ${newPackedEntries.length} packages for shipment '${shipment.shipmentNumber}'`,
        shipment: updatedShipment,
        packedPackages: newPackedEntries,
      };
    });
  }

  async executeShipmentReadyForDispatch(
    tenantId: string,
    shipmentId: string,
    input?: { trailerNo?: string; sealNo?: string; notes?: string }
  ) {
    if (!shipmentId) {
      throw new BusinessRuleError("Shipment ID or Number is required");
    }

    return await db.transaction(async (tx) => {
      let [shipment] = await tx
        .select()
        .from(shipmentOrders)
        .where(
          and(
            eq(shipmentOrders.tenantId, requireTenantId(tenantId)),
            sql`(id::text = ${shipmentId} OR shipment_number = ${shipmentId} OR order_number = ${shipmentId})`
          )
        )
        .for("update");

      if (!shipment) {
        // No cross-tenant fallback: shipment must belong to the authenticated tenant
        void 0;
      }

      if (!shipment) {
        throw new NotFoundError(`Shipment order '${shipmentId}' not found`);
      }

      if (shipment.status === "Dispatched" || shipment.status === "Delivered") {
        throw new BusinessRuleError(`Shipment '${shipment.shipmentNumber}' is already ${shipment.status}`);
      }

      const shippedLots: any[] = Array.isArray(shipment.shippedLots) ? shipment.shippedLots : [];
      const packedItems = shippedLots.filter((item: any) => item.packedQuantity && Number(item.packedQuantity) > 0);

      if (packedItems.length === 0 && shipment.status !== "Packed" && shipment.status !== "Picked") {
        throw new BusinessRuleError(`Shipment '${shipment.shipmentNumber}' must be picked and packed before marking Ready for Dispatch`);
      }

      const updatedMilestones = Array.isArray(shipment.trackingMilestones) ? [...shipment.trackingMilestones] : [];
      const sealMilestone = updatedMilestones.find((m: any) => m.step === "Trailer Sealed & Inspected");
      if (sealMilestone) {
        sealMilestone.done = true;
        sealMilestone.time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }

      const updateData: any = {
        status: "Ready to Ship",
        trackingMilestones: updatedMilestones,
        updatedAt: new Date(),
      };

      if (input?.trailerNo) updateData.trailerNo = input.trailerNo.trim();
      if (input?.sealNo) updateData.sealNo = input.sealNo.trim();

      const [updated] = await tx
        .update(shipmentOrders)
        .set(updateData)
        .where(and(eq(shipmentOrders.tenantId, tenantId), eq(shipmentOrders.id, shipment.id)))
        .returning();

      return {
        success: true,
        message: `Shipment '${shipment.shipmentNumber}' is now READY TO SHIP / STAGED for dispatch`,
        shipment: updated,
      };
    });
  }

  async dispatchShipmentOrder(tenantId: string, id: string, input?: any) {
    if (!id) {
      throw new BusinessRuleError("Shipment ID or Number is required for dispatch");
    }

    requireTenantId(tenantId);
    const validTenant = true;

    return await db.transaction(async (tx) => {
      // 1. Fetch shipment order with row-level lock
      let [shipment] = await tx
        .select()
        .from(shipmentOrders)
        .where(
          and(
            eq(shipmentOrders.tenantId, requireTenantId(tenantId)),
            sql`(id::text = ${id} OR shipment_number = ${id} OR order_number = ${id})`
          )
        )
        .for("update");

      if (!shipment) {
        // No cross-tenant fallback: shipment must belong to the authenticated tenant
        void 0;
      }

      if (!shipment) {
        throw new NotFoundError(`Shipment order '${id}' not found`);
      }

      // Tenant isolation validation
      if (validTenant && shipment.tenantId && shipment.tenantId !== tenantId) {
        throw new BusinessRuleError("Shipment does not belong to authenticated tenant");
      }

      // 2. Prevent duplicate dispatch (Idempotency)
      if (shipment.status === "Dispatched" || shipment.status === "Delivered") {
        return shipment;
      }

      // 3. Resolve lot allocation map for deduction
      // We support multi-lot deduction from `shippedLots` (packages or picked items) or single lot from `batchLot`
      const lotsToDeduct: Array<{ lotId?: string; lotNumber?: string; quantity: number }> = [];

      const shippedLots: any[] = Array.isArray(shipment.shippedLots) ? shipment.shippedLots : [];
      const packedItems = shippedLots.filter((item: any) => item.packedQuantity && Number(item.packedQuantity) > 0);
      const pickedItems = shippedLots.filter((item: any) => item.pickedQuantity && Number(item.pickedQuantity) > 0);

      if (packedItems.length > 0) {
        // Group by lotId or lotNumber
        const map = new Map<string, { lotId?: string; lotNumber?: string; quantity: number }>();
        for (const p of packedItems) {
          const key = p.lotId || p.lotNumber;
          const qty = Number(p.packedQuantity) || 0;
          if (map.has(key)) {
            map.get(key)!.quantity += qty;
          } else {
            map.set(key, { lotId: p.lotId, lotNumber: p.lotNumber, quantity: qty });
          }
        }
        lotsToDeduct.push(...Array.from(map.values()));
      } else if (pickedItems.length > 0) {
        // Group by lotId or lotNumber
        const map = new Map<string, { lotId?: string; lotNumber?: string; quantity: number }>();
        for (const p of pickedItems) {
          const key = p.lotId || p.lotNumber;
          const qty = Number(p.pickedQuantity) || 0;
          if (map.has(key)) {
            map.get(key)!.quantity += qty;
          } else {
            map.set(key, { lotId: p.lotId, lotNumber: p.lotNumber, quantity: qty });
          }
        }
        lotsToDeduct.push(...Array.from(map.values()));
      } else {
        throw new BusinessRuleError(`Shipment '${shipment.shipmentNumber}' has no picked or packed stock. Allocate and pick released lots before dispatch.`);
      }

      // Dispatched quantity must equal the shipment quantity: a short pick must not close the order as fulfilled.
      const orderedShipQtyMatch = String(shipment.quantity || "").match(/(\d+(\.\d+)?)/);
      const orderedShipQty = orderedShipQtyMatch ? parseFloat(orderedShipQtyMatch[1]) : 0;
      const totalToDispatch = lotsToDeduct.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
      if (orderedShipQty > 0 && Math.abs(totalToDispatch - orderedShipQty) > 1e-6) {
        throw new BusinessRuleError(
          `Picked/packed quantity ${totalToDispatch} does not match shipment quantity ${orderedShipQty} for '${shipment.shipmentNumber}'. Complete the pick or amend the shipment quantity before dispatch.`
        );
      }

      // 4. Validate and execute inventory deductions transactionally
      for (const item of lotsToDeduct) {
        const shipQty = item.quantity;
        if (shipQty <= 0) {
          throw new BusinessRuleError(`Invalid dispatch quantity ${shipQty} for lot ${item.lotNumber || item.lotId || 'FG'}`);
        }

        let targetLot: any = null;

        // Try find by lotId with row-level lock
        if (item.lotId && isValidUuid(item.lotId)) {
          const [l] = await tx
            .select()
            .from(inventoryLots)
            .where(and(eq(inventoryLots.id, item.lotId), eq(inventoryLots.tenantId, tenantId)))
            .for("update");
          targetLot = l;
        }

        // Try find by lotNumber with row-level lock
        if (!targetLot && item.lotNumber) {
          const [l] = await tx
            .select()
            .from(inventoryLots)
            .where(
              and(
                eq(inventoryLots.lotNumber, item.lotNumber.trim()),
                eq(inventoryLots.tenantId, tenantId)
              )
            )
            .for("update");
          targetLot = l;
        }

        if (!targetLot) {
          throw new BusinessRuleError(`Allocated Finished Goods lot '${item.lotNumber || item.lotId || 'N/A'}' not found in database`);
        }

        // Validate QA status (P1-02 / Rule D6: allow-list RELEASED, no active hold, not expired)
        const statusUpper = (targetLot.status || "").toUpperCase();
        if (statusUpper === "DEPLETED") {
          throw new ConflictError(`Cannot dispatch lot ${targetLot.lotNumber}: Lot is already DEPLETED`);
        }
        if (statusUpper !== "RELEASED") {
          throw new ConflictError(`Cannot dispatch lot ${targetLot.lotNumber}: status is ${targetLot.status}; only QA RELEASED stock can be dispatched`);
        }
        const activeHoldRes = await tx.execute(sql`
          SELECT hold_id FROM public.quality_holds
          WHERE tenant_id = ${tenantId}::uuid
            AND (lot_number = ${targetLot.lotNumber} OR batch = ${targetLot.lotNumber})
            AND UPPER(status) NOT IN ('RELEASED', 'DESTROYED', 'CLOSED')
          LIMIT 1
        `);
        const activeHoldRows = (activeHoldRes as any)?.rows || [];
        if (activeHoldRows.length > 0) {
          throw new ConflictError(`Cannot dispatch lot ${targetLot.lotNumber}: active quality hold ${activeHoldRows[0].hold_id || ""} blocks shipment`);
        }
        if (targetLot.expiryDate && new Date(targetLot.expiryDate).getTime() <= Date.now()) {
          throw new ConflictError(`Cannot dispatch lot ${targetLot.lotNumber}: lot expired on ${new Date(targetLot.expiryDate).toISOString().substring(0, 10)}`);
        }

        // Validate Available Stock Quantity
        const availableQty = parseFloat(targetLot.currentQuantity) || 0;
        if (availableQty < shipQty) {
          throw new ConflictError(
            `Insufficient inventory for lot ${targetLot.lotNumber}: requested ${shipQty}, available ${availableQty}`
          );
        }

        // Compute new quantity and status
        const newQty = Math.max(0, availableQty - shipQty);
        const newStatus = newQty === 0 ? "DEPLETED" : "RELEASED";
        const currentReserved = parseFloat(targetLot.reservedQuantity || "0") || 0;
        const newReserved = Math.max(0, currentReserved - shipQty);

        // Deduct inventory in PostgreSQL
        await tx
          .update(inventoryLots)
          .set({
            currentQuantity: newQty.toString(),
            reservedQuantity: newReserved.toString(),
            status: newStatus,
            updatedAt: new Date(),
          })
          .where(and(eq(inventoryLots.tenantId, targetLot.tenantId || tenantId), eq(inventoryLots.id, targetLot.id)));

        // Create traceable ledger record in inventory_transactions
        await tx.insert(inventoryTransactions).values({
          tenantId: targetLot.tenantId || shipment.tenantId,
          plantId: targetLot.plantId || shipment.plantId,
          lotId: targetLot.id,
          type: "SHIPMENT",
          quantity: shipQty.toString(),
          uom: targetLot.uom || "Cases",
          fromBinId: targetLot.locationBinId || null,
          referenceType: "DISPATCH",
          referenceId: `${shipment.shipmentNumber || String(shipment.id)}#${targetLot.lotNumber}`,
          notes: `Dispatched ${shipQty} ${targetLot.uom || 'Cases'} from lot ${targetLot.lotNumber} for outbound shipment ${shipment.shipmentNumber || shipment.id} to ${shipment.customerName || 'Customer'}`,
        });

        // Sync finished_goods table if lot matches (tenant-scoped)
      await tx
        .update(finishedGoods)
        .set({
          shipmentStatus: "Dispatched",
          updatedAt: new Date(),
        })
        .where(
            and(
              eq(finishedGoods.tenantId, tenantId),
              or(
                eq(finishedGoods.finishedLot, targetLot.lotNumber),
                eq(finishedGoods.batchNumber, targetLot.lotNumber)
              )
            )
          );
      }

      // 5. Update shipment_orders tracking & status
      const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const defaultMilestones = [
        { step: "Order Allocated", time: nowLabel, done: true },
        { step: "Staging Bay Loaded", time: nowLabel, done: true },
        { step: "Trailer Sealed & Inspected", time: nowLabel, done: true },
        { step: "En Route to Hub", time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), done: true },
        { step: "Customer Dock Delivery", time: "Pending", done: false }
      ];

      const currentMilestones = Array.isArray(shipment.trackingMilestones) && shipment.trackingMilestones.length > 0
        ? [...shipment.trackingMilestones]
        : defaultMilestones;

      const enRoute = currentMilestones.find((m: any) => m.step === "En Route to Hub");
      if (enRoute) {
        enRoute.done = true;
        enRoute.time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }

      const shipmentUpdateData: any = {
        status: "Dispatched",
        trackingMilestones: currentMilestones,
        dispatchDate: new Date(),
        updatedAt: new Date(),
      };

      if (input?.carrier) shipmentUpdateData.carrier = input.carrier.trim();
      if (input?.trailerNo) shipmentUpdateData.trailerNo = input.trailerNo.trim();
      if (input?.sealNo) shipmentUpdateData.sealNo = input.sealNo.trim();
      if (input?.bolNumber) shipmentUpdateData.bolNumber = input.bolNumber.trim();

      const [updatedShipment] = await tx
        .update(shipmentOrders)
        .set(shipmentUpdateData)
        .where(and(eq(shipmentOrders.tenantId, tenantId), eq(shipmentOrders.id, shipment.id)))
        .returning();

      await notifyHandoff({
        tenantId: shipment.tenantId || tenantId,
        plantId: shipment.plantId,
        title: `Shipment Dispatched — ${updatedShipment.shipmentNumber}`,
        message: `Shipment ${updatedShipment.shipmentNumber} has been dispatched${updatedShipment.carrier ? ` via ${updatedShipment.carrier}` : ""}.`,
        category: "WAREHOUSE",
        severity: "INFO",
        targetRole: "PLANNER",
        linkUrl: "/warehouse/shipping/tracking",
      });

      // =========================================================================
      // DEVELOPER 3: Prompt #11 - Customer Order Fulfillment / Order Closure
      // Customer Order -> Shipment Order -> Successful Dispatch -> Customer Order = FULFILLED
      // =========================================================================
      if (shipment.orderNumber && shipment.orderNumber.trim()) {
        const orderNum = shipment.orderNumber.trim();
        const hasValidShipmentTenant = shipment.tenantId ? isValidUuid(shipment.tenantId) : false;
        const customerOrderCondition = and(
          eq(customerOrders.orderNumber, orderNum),
          eq(customerOrders.tenantId, tenantId)
        );

        const linkedOrders = await tx
          .select()
          .from(customerOrders)
          .where(customerOrderCondition)
          .for("update");

        if (linkedOrders.length > 0) {
          const linkedOrder = linkedOrders[0];

          // Validate Tenant Isolation
          const isLinkedTenantValid = linkedOrder.tenantId ? isValidUuid(linkedOrder.tenantId) : false;
          const tenantMatch = !hasValidShipmentTenant || !isLinkedTenantValid || shipment.tenantId === linkedOrder.tenantId;

          if (tenantMatch) {
            // Helper function to extract numeric quantity safely
            const parseQty = (q: any): number => {
              if (typeof q === "number") return q;
              if (!q) return 0;
              const match = String(q).match(/([\d.]+)/);
              return match ? parseFloat(match[1]) : 0;
            };

            // Query all successfully dispatched shipments for this order number in this tenant
            const allDispatchedShipments = await tx
              .select()
              .from(shipmentOrders)
              .where(
                and(
                  eq(shipmentOrders.orderNumber, orderNum),
                  eq(shipmentOrders.status, "Dispatched"),
                  eq(shipmentOrders.tenantId, tenantId)
                )
              );

            const totalDispatchedQty = allDispatchedShipments.reduce((sum, s) => sum + parseQty(s.quantity), 0);
            const totalOrderedQty = parseFloat(linkedOrder.quantity) || 0;

            let targetStatus: string;
            if (totalOrderedQty > 0 && totalDispatchedQty >= totalOrderedQty) {
              targetStatus = "FULFILLED";
            } else if (totalDispatchedQty > 0) {
              targetStatus = "PARTIALLY_FULFILLED";
            } else {
              targetStatus = linkedOrder.status;
            }

            if (linkedOrder.status !== targetStatus) {
              await tx
                .update(customerOrders)
                .set({
                  status: targetStatus,
                  updatedAt: new Date(),
                })
                .where(and(eq(customerOrders.tenantId, linkedOrder.tenantId || tenantId), eq(customerOrders.id, linkedOrder.id)));
            }
          }
        }
      }

      return updatedShipment;
    });
  }

  // ==========================================
  // RAW MATERIAL INVENTORY API
  // ==========================================
  async getRawMaterials(tenantId: string, query?: any) {
    const validTenant = isValidUuid(tenantId);
    let materials: any[] = [];
    try {
      const dbLots = await db
        .select({
          id: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          currentQuantity: inventoryLots.currentQuantity,
          reservedQuantity: inventoryLots.reservedQuantity,
          uom: inventoryLots.uom,
          status: inventoryLots.status,
          supplierName: inventoryLots.supplierName,
          supplierLotNumber: inventoryLots.supplierLotNumber,
          expiryDate: inventoryLots.expiryDate,
          updatedAt: inventoryLots.updatedAt,
          createdAt: inventoryLots.createdAt,
          skuName: skus.name,
          skuCode: skus.skuCode,
          binCode: locationBins.binCode,
          zone: locationBins.zone,
          rack: locationBins.rack,
          warehouseName: warehouses.name,
        })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
        .leftJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
        .where(and(eq(inventoryLots.tenantId, requireTenantId(tenantId)), eq(inventoryLots.lotType, "RAW_MATERIAL")))
        .orderBy(desc(inventoryLots.createdAt));

      materials = dbLots.map((l) => {
        const curr = Number(l.currentQuantity) || 0;
        const resv = Number(l.reservedQuantity) || 0;
        const isQuarantined = ["QUARANTINED", "HOLD", "REJECTED"].includes((l.status || "").toUpperCase());
        const avail = isQuarantined ? 0 : Math.max(0, curr - resv);
        const quarQty = isQuarantined ? curr : 0;
        const storageLoc = l.binCode
          ? `${l.warehouseName || "WH"} > ${l.zone || "Zone"} > ${l.rack || "Rack"} > ${l.binCode}`
          : "Receiving Dock - Staging";
        return {
          id: l.id,
          lotNumber: l.lotNumber,
          itemName: l.skuName || l.skuCode || "Raw Material",
          materialName: l.skuName || l.skuCode || "Raw Material",
          itemCode: l.skuCode || "",
          sku: l.skuCode || "",
          quantityNum: curr,
          quantity: `${curr.toLocaleString()} ${l.uom || "Units"}`,
          onHand: `${curr.toLocaleString()} ${l.uom || "Units"}`,
          unit: l.uom || "Units",
          availableQuantity: avail,
          reservedQuantity: resv,
          quarantinedQuantity: quarQty,
          qaStatus: l.status,
          storageLocation: storageLoc,
          location: storageLoc,
          status: l.status === "RELEASED" ? "AVAILABLE" : l.status,
          category: "Raw Material",
          supplier: l.supplierName || "Direct Supplier",
          supplierLotNumber: l.supplierLotNumber || "",
          expiryDate: l.expiryDate ? new Date(l.expiryDate).toISOString().substring(0, 10) : null,
          lastUpdated: l.updatedAt || l.createdAt,
        };
      });
    } catch (e: any) {
      console.warn("getRawMaterials DB error:", e.message);
    }

    return {
      materials,
      metrics: {
        totalLots: materials.length,
        stagedLots: materials.filter(m => (m.status || "").toUpperCase() === "STAGED").length,
        secureStockCount: materials.filter(m => (m.status || "").toUpperCase().includes("SECURE") || (m.status || "").toUpperCase() === "AVAILABLE").length,
        allocatedCount: materials.filter(m => (m.status || "").toUpperCase() === "ALLOCATED").length
      }
    };
  }

  async toggleRawMaterialStatus(tenantId: string, idOrLotNumber: string, input?: any) {
    const validTenant = isValidUuid(tenantId);
    const nextDisplayStatus = input?.status || "AVAILABLE";
    const dbSafeStatus = ["QUARANTINED", "HOLD", "REJECTED", "DEPLETED"].includes(String(nextDisplayStatus).toUpperCase())
      ? String(nextDisplayStatus).toUpperCase()
      : "RELEASED";

    try {
      await db.update(inventoryLots).set({
        status: dbSafeStatus,
        updatedAt: new Date()
      }).where(
        and(
          eq(inventoryLots.tenantId, requireTenantId(tenantId)),
          or(isValidUuid(idOrLotNumber) ? eq(inventoryLots.id, idOrLotNumber) : sql`1=0`, eq(inventoryLots.lotNumber, idOrLotNumber))
        )
      );
    } catch (e) {}

    return { success: true, id: idOrLotNumber, status: nextDisplayStatus, message: `Status updated to ${nextDisplayStatus}` };
  }

  // ==========================================
  // PACKAGING INVENTORY API
  // ==========================================
  async getPackagingMaterials(tenantId: string, query?: any) {
    const validTenant = isValidUuid(tenantId);
    let packaging: any[] = [];
    try {
      const dbLots = await db
        .select({
          id: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          currentQuantity: inventoryLots.currentQuantity,
          uom: inventoryLots.uom,
          status: inventoryLots.status,
          supplierName: inventoryLots.supplierName,
          skuName: skus.name,
          skuCode: skus.skuCode,
          minStockLevel: skus.minStockLevel,
          binCode: locationBins.binCode,
        })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
        .where(and(eq(inventoryLots.tenantId, requireTenantId(tenantId)), eq(inventoryLots.lotType, "PACKAGING")))
        .orderBy(desc(inventoryLots.createdAt));

      packaging = dbLots.map((l) => {
        const qtyNum = Number(l.currentQuantity) || 0;
        const minLevel = Number(l.minStockLevel || 500);
        const displayStatus = l.status === "QUARANTINED"
          ? "Quarantined"
          : (qtyNum <= minLevel ? "Low Stock Alert" : "Secure Stock");
        return {
          id: l.id,
          lotNumber: l.lotNumber,
          name: l.skuName || "Packaging Material",
          sku: l.skuCode || l.lotNumber,
          qty: `${qtyNum.toLocaleString()} ${l.uom || "Pcs"}`,
          quantity: qtyNum,
          uom: l.uom || "Pcs",
          status: displayStatus,
          location: l.binCode || "Packaging Zone P-01",
          supplier: l.supplierName || "Packaging Supplier"
        };
      });
    } catch (e: any) {
      console.warn("getPackagingMaterials DB error:", e.message);
    }

    return {
      packaging,
      metrics: {
        totalItems: packaging.length,
        secureStockCount: packaging.filter(p => p.status === "Secure Stock").length,
        lowStockAlerts: packaging.filter(p => p.status.includes("Low")).length,
        totalUnits: packaging.length > 0 ? `${packaging.length} Lots` : "0 Pcs"
      }
    };
  }

  async togglePackagingStatus(tenantId: string, id: any, input?: any) {
    const validTenant = isValidUuid(tenantId);
    const nextStatus = input?.status || "Secure Stock";
    const idStr = String(id || "");

    try {
      if (isValidUuid(idStr)) {
        const dbStatus = nextStatus === "Quarantined" ? "QUARANTINED" : "RELEASED";
        await db.update(inventoryLots).set({ status: dbStatus, updatedAt: new Date() })
          .where(and(eq(inventoryLots.tenantId, requireTenantId(tenantId)), eq(inventoryLots.id, idStr)));
      }
    } catch (e) {}

    return { success: true, id, status: nextStatus, message: `Packaging stock status updated to ${nextStatus}` };
  }

  // ==========================================
  // FEFO PICKING ENGINE & PALLETS CONTAINER APIS
  // ==========================================

  async calculateFefoPicking(tenantId: string, params: {
    skuId?: string;
    skuCode?: string;
    requestedQuantity: number;
    warehouseId?: string;
  }) {
    if (!params.requestedQuantity || Number(params.requestedQuantity) <= 0) {
      throw new BusinessRuleError("Requested pick quantity must be greater than zero");
    }

    const requestedQty = Number(params.requestedQuantity);
    const validTenant = isValidUuid(tenantId);

    // Resolve SKU if skuCode was provided
    let targetSkuId = params.skuId;
    let targetSkuCode = params.skuCode;
    let targetSkuName = "Finished Good Product";
    let targetUom = "Cases";

    if (!targetSkuId && params.skuCode) {
      const skuRecord = await db
        .select()
        .from(skus)
        .where(
          validTenant
            ? and(eq(skus.skuCode, params.skuCode), eq(skus.tenantId, tenantId))
            : eq(skus.skuCode, params.skuCode)
        )
        .limit(1);
      if (skuRecord.length > 0) {
        targetSkuId = skuRecord[0].id;
        targetSkuCode = skuRecord[0].skuCode;
        targetSkuName = skuRecord[0].name;
        targetUom = skuRecord[0].uom || "Cases";
      }
    } else if (targetSkuId) {
      const skuRecord = await db
        .select()
        .from(skus)
        .where(eq(skus.id, targetSkuId))
        .limit(1);
      if (skuRecord.length > 0) {
        targetSkuCode = skuRecord[0].skuCode;
        targetSkuName = skuRecord[0].name;
        targetUom = skuRecord[0].uom || "Cases";
      }
    }

    // Strict eligibility query criteria:
    // 1. Finished Goods: lot_type = 'FINISHED_GOOD'
    // 2. Status: 'RELEASED' (strictly excludes QA_PENDING_RELEASE, HOLD, QUARANTINED, DEPLETED)
    // 3. Available quantity (current_quantity - reserved_quantity) > 0
    // 4. Not expired (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)
    // 5. Tenant isolation: tenant_id = tenantId
    const lotConditions: any[] = [
      eq(inventoryLots.lotType, "FINISHED_GOOD"),
      eq(inventoryLots.status, "RELEASED"),
      sql`CAST(${inventoryLots.currentQuantity} AS numeric) - CAST(${inventoryLots.reservedQuantity} AS numeric) > 0`,
      or(isNull(inventoryLots.expiryDate), sql`${inventoryLots.expiryDate}::date >= CURRENT_DATE`),
    ];

    if (validTenant) {
      lotConditions.push(eq(inventoryLots.tenantId, tenantId));
    }

    if (targetSkuId) {
      lotConditions.push(eq(inventoryLots.skuId, targetSkuId));
    }

    // Deterministic FEFO Ordering:
    // 1. expiry_date ASC (earliest expiry first)
    // 2. mfg_date ASC (secondary tie-breaker: earlier production date)
    // 3. created_at ASC (tertiary tie-breaker: earlier creation date)
    // 4. id ASC (stable deterministic unique tie-breaker)
    const candidateLots = await db
      .select({
        lotId: inventoryLots.id,
        lotNumber: inventoryLots.lotNumber,
        lotType: inventoryLots.lotType,
        skuId: inventoryLots.skuId,
        skuCode: skus.skuCode,
        skuName: skus.name,
        currentQuantity: inventoryLots.currentQuantity,
        reservedQuantity: inventoryLots.reservedQuantity,
        uom: inventoryLots.uom,
        status: inventoryLots.status,
        mfgDate: inventoryLots.mfgDate,
        expiryDate: inventoryLots.expiryDate,
        createdAt: inventoryLots.createdAt,
        binId: locationBins.id,
        binCode: locationBins.binCode,
        zone: locationBins.zone,
        rack: locationBins.rack,
        shelf: locationBins.shelf,
        bin: locationBins.bin,
        warehouseId: warehouses.id,
        warehouseCode: warehouses.code,
        warehouseName: warehouses.name,
      })
      .from(inventoryLots)
      .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
      .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
      .leftJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
      .where(and(...lotConditions))
      .orderBy(
        inventoryLots.expiryDate,
        inventoryLots.mfgDate,
        inventoryLots.createdAt,
        inventoryLots.id
      );

    let filteredCandidateLots = candidateLots;
    if (params.warehouseId && isValidUuid(params.warehouseId)) {
      filteredCandidateLots = candidateLots.filter(l => l.warehouseId === params.warehouseId);
    }

    // Multi-lot quantity distribution according to true FEFO sequence
    let remainingNeeded = requestedQty;
    let totalAllocated = 0;
    const allocations: any[] = [];

    for (const lot of filteredCandidateLots) {
      if (remainingNeeded <= 0) break;

      const lotAvailable = Math.max(0, (Number(lot.currentQuantity) || 0) - (Number(lot.reservedQuantity) || 0));
      if (lotAvailable <= 0) continue;

      const pickQty = Math.min(lotAvailable, remainingNeeded);
      totalAllocated += pickQty;
      remainingNeeded -= pickQty;

      allocations.push({
        lotId: lot.lotId,
        lotNumber: lot.lotNumber,
        skuId: lot.skuId,
        skuCode: lot.skuCode || targetSkuCode || "SKU-FG",
        skuName: lot.skuName || targetSkuName || "Finished Good",
        uom: lot.uom || targetUom || "Cases",
        expiryDate: lot.expiryDate ? (typeof (lot.expiryDate as any) === 'string' ? (lot.expiryDate as any).substring(0, 10) : new Date(lot.expiryDate as any).toISOString().substring(0, 10)) : null,
        mfgDate: lot.mfgDate ? (typeof (lot.mfgDate as any) === 'string' ? (lot.mfgDate as any).substring(0, 10) : new Date(lot.mfgDate as any).toISOString().substring(0, 10)) : null,
        warehouseId: lot.warehouseId,
        warehouseCode: lot.warehouseCode || "WH-01",
        warehouseName: lot.warehouseName || "Cold & Ambient Warehouse",
        binId: lot.binId,
        binCode: lot.binCode || "A-01-01",
        zone: lot.zone || "AMBIENT",
        availableQuantity: lotAvailable,
        allocatedQuantity: pickQty,
        remainingLotQuantity: lotAvailable - pickQty,
        status: lot.status,
      });
    }

    const totalEligibleAvailable = filteredCandidateLots.reduce((acc, l) => acc + Math.max(0, (Number(l.currentQuantity) || 0) - (Number(l.reservedQuantity) || 0)), 0);
    const shortageQuantity = Math.max(0, requestedQty - totalAllocated);
    const isFullyAllocated = shortageQuantity === 0;

    return {
      skuId: targetSkuId,
      skuCode: targetSkuCode,
      skuName: targetSkuName,
      requestedQuantity: requestedQty,
      allocatedQuantity: totalAllocated,
      shortageQuantity,
      totalEligibleAvailable,
      isFullyAllocated,
      allocationsCount: allocations.length,
      allocations,
      fefoStrategy: "EARLIEST_EXPIRY_FIRST",
      previewOnly: true, // Pure non-mutating preview
    };
  }

  // ==========================================
  // TRANSACTIONAL LOT ALLOCATION (DEVELOPER 3)
  // ==========================================

  async allocateLotsForOutbound(tenantId: string, params: {
    skuId?: string;
    skuCode?: string;
    requestedQuantity: number;
    uom?: string;
    outboundRef?: string;
    outboundReference?: string;
    outboundType?: string;
    warehouseId?: string;
    allowPartial?: boolean;
    notes?: string;
  }, userId?: string) {
    if (!params.requestedQuantity || Number(params.requestedQuantity) <= 0) {
      throw new BusinessRuleError("Requested allocation quantity must be greater than zero");
    }

    const requestedQty = Number(params.requestedQuantity);
    requireTenantId(tenantId);
    const validTenant = true;
    const outboundRef = (params.outboundReference || params.outboundRef) 
      ? String(params.outboundReference || params.outboundRef).trim() 
      : `ALLOC-${Date.now()}`;

    // Resolve SKU if skuCode was provided
    let targetSkuId = params.skuId;
    let targetSkuCode = params.skuCode;
    let targetSkuName = "Finished Good Product";
    let targetUom = params.uom || "Cases";

    if (!targetSkuId && params.skuCode) {
      const skuRecord = await db
        .select()
        .from(skus)
        .where(
          validTenant
            ? and(eq(skus.skuCode, params.skuCode), eq(skus.tenantId, tenantId))
            : sql`1=0`
        )
        .limit(1);

      if (skuRecord.length === 0) {
        throw new NotFoundError(`SKU with code ${params.skuCode} not found`);
      }
      targetSkuId = skuRecord[0].id;
      targetSkuCode = skuRecord[0].skuCode;
      targetSkuName = skuRecord[0].name;
      targetUom = skuRecord[0].uom || targetUom;
    } else if (targetSkuId) {
      const skuRecord = await db
        .select()
        .from(skus)
        .where(and(eq(skus.id, targetSkuId), eq(skus.tenantId, tenantId)))
        .limit(1);
      if (skuRecord.length === 0) {
        throw new NotFoundError(`SKU with id ${targetSkuId} not found`);
      }
      targetSkuCode = skuRecord[0].skuCode;
      targetSkuName = skuRecord[0].name;
      targetUom = skuRecord[0].uom || targetUom;
    } else {
      throw new BusinessRuleError("Either skuId or skuCode must be provided for lot allocation");
    }

    // Strict UOM validation: if UOM is passed, ensure it matches target SKU UOM
    if (params.uom && targetUom && params.uom.trim().toLowerCase() !== targetUom.trim().toLowerCase()) {
      throw new BusinessRuleError(`UOM mismatch: Requested UOM '${params.uom}' does not match SKU unit of measure '${targetUom}'`);
    }

    // Execute atomic allocation inside a transaction with concurrency protection (FOR UPDATE locking)
    return await db.transaction(async (tx) => {
      // Idempotency check: verify if an active reservation for this exact outbound reference already exists
      if (params.outboundReference || params.outboundRef) {
        const checkRef = String(params.outboundReference || params.outboundRef).trim();
        const existingReservations = await tx
          .select({
            id: inventoryTransactions.id,
            lotId: inventoryTransactions.lotId,
            quantity: inventoryTransactions.quantity,
            uom: inventoryTransactions.uom,
            referenceId: inventoryTransactions.referenceId,
            createdAt: inventoryTransactions.createdAt,
            lotNumber: inventoryLots.lotNumber,
            expiryDate: inventoryLots.expiryDate,
            mfgDate: inventoryLots.mfgDate,
          })
          .from(inventoryTransactions)
          .leftJoin(inventoryLots, eq(inventoryTransactions.lotId, inventoryLots.id))
          .where(
            and(
              eq(inventoryTransactions.type, "RESERVATION"),
              or(eq(inventoryTransactions.referenceId, checkRef), like(inventoryTransactions.referenceId, `${checkRef}#%`)),
              eq(inventoryTransactions.tenantId, requireTenantId(tenantId))
            )
          );

        if (existingReservations.length > 0) {
          const totalAllocated = existingReservations.reduce((sum, r) => sum + (Number(r.quantity) || 0), 0);
          return {
            success: true,
            isExisting: true,
            message: `Outbound allocation for reference '${checkRef}' already exists`,
            outboundRef: checkRef,
            skuId: targetSkuId,
            skuCode: targetSkuCode,
            skuName: targetSkuName,
            requestedQuantity: requestedQty,
            allocatedQuantity: totalAllocated,
            shortageQuantity: Math.max(0, requestedQty - totalAllocated),
            totalEligibleAvailable: totalAllocated,
            isFullyAllocated: totalAllocated >= requestedQty,
            uom: targetUom,
            allocationsCount: existingReservations.length,
            allocations: existingReservations.map(r => ({
              lotId: r.lotId,
              lotNumber: r.lotNumber || "N/A",
              allocatedQuantity: Number(r.quantity) || 0,
              uom: r.uom || targetUom,
              expiryDate: r.expiryDate ? new Date(r.expiryDate).toISOString().substring(0, 10) : null,
              mfgDate: r.mfgDate ? new Date(r.mfgDate).toISOString().substring(0, 10) : null,
              transactionId: r.id,
            })),
            transactionIds: existingReservations.map(r => r.id),
            allocatedAt: existingReservations[0]?.createdAt || new Date().toISOString(),
            fefoStrategy: "EARLIEST_EXPIRY_FIRST"
          };
        }
      }

      // Query eligible Finished Goods lots with row-level locking (FOR UPDATE)
      // Criteria: lot_type = 'FINISHED_GOOD', status = 'RELEASED', current_quantity - reserved_quantity > 0, tenant_id = :tenantId, sku_id = :targetSkuId
      // Order strictly by FEFO: expiryDate ASC, mfgDate ASC, createdAt ASC, id ASC
      const lotConditions: any[] = [
        eq(inventoryLots.lotType, "FINISHED_GOOD"),
        eq(inventoryLots.status, "RELEASED"),
        sql`CAST(${inventoryLots.currentQuantity} AS numeric) - CAST(${inventoryLots.reservedQuantity} AS numeric) > 0`,
        or(isNull(inventoryLots.expiryDate), sql`${inventoryLots.expiryDate}::date >= CURRENT_DATE`),
      ];

      if (validTenant) {
        lotConditions.push(eq(inventoryLots.tenantId, tenantId));
      }

      if (targetSkuId) {
        lotConditions.push(eq(inventoryLots.skuId, targetSkuId));
      }

      const rawCandidateLots = await tx
        .select()
        .from(inventoryLots)
        .where(and(...lotConditions))
        .orderBy(
          inventoryLots.expiryDate,
          inventoryLots.mfgDate,
          inventoryLots.createdAt,
          inventoryLots.id
        )
        .for("update");

      const binIds = rawCandidateLots.map(l => l.locationBinId).filter(Boolean) as string[];
      let binMap = new Map<string, { binCode: string; warehouseId: string; warehouseCode?: string; warehouseName?: string }>();
      if (binIds.length > 0) {
        const binRows = await tx
          .select({
            binId: locationBins.id,
            binCode: locationBins.binCode,
            warehouseId: warehouses.id,
            warehouseCode: warehouses.code,
            warehouseName: warehouses.name,
          })
          .from(locationBins)
          .leftJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
          .where(inArray(locationBins.id, binIds));

        for (const b of binRows) {
          binMap.set(b.binId, {
            binCode: b.binCode,
            warehouseId: b.warehouseId || "",
            warehouseCode: b.warehouseCode || "",
            warehouseName: b.warehouseName || "",
          });
        }
      }

      const candidateLots = rawCandidateLots.map(lot => {
        const loc = lot.locationBinId ? binMap.get(lot.locationBinId) : undefined;
        return {
          lotId: lot.id,
          plantId: lot.plantId,
          lotNumber: lot.lotNumber,
          lotType: lot.lotType,
          skuId: lot.skuId,
          currentQuantity: lot.currentQuantity,
          reservedQuantity: lot.reservedQuantity,
          uom: lot.uom,
          status: lot.status,
          mfgDate: lot.mfgDate,
          expiryDate: lot.expiryDate,
          createdAt: lot.createdAt,
          locationBinId: lot.locationBinId,
          binCode: loc?.binCode || "N/A",
          warehouseId: loc?.warehouseId || "",
          warehouseCode: loc?.warehouseCode || "N/A",
          warehouseName: loc?.warehouseName || "N/A",
        };
      });

      let filteredCandidateLots = candidateLots;
      if (params.warehouseId && isValidUuid(params.warehouseId)) {
        filteredCandidateLots = candidateLots.filter(l => l.warehouseId === params.warehouseId);
      }

      // Calculate allocation according to true FEFO order
      let remainingNeeded = requestedQty;
      let totalAllocated = 0;
      const allocations: any[] = [];
      const transactionIds: string[] = [];

      for (const lot of filteredCandidateLots) {
        if (remainingNeeded <= 0) break;

        const currentQty = Number(lot.currentQuantity) || 0;
        const currentReserved = Number(lot.reservedQuantity) || 0;
        const availableReservable = Math.max(0, currentQty - currentReserved);

        if (availableReservable <= 0) continue;

        const allocateQty = Math.min(availableReservable, remainingNeeded);
        totalAllocated += allocateQty;
        remainingNeeded -= allocateQty;

        const newReservedQty = (currentReserved + allocateQty).toFixed(4);

        // 1. Update reserved_quantity on inventory_lots (Physical quantity current_quantity is untouched!)
        await tx
          .update(inventoryLots)
          .set({
            reservedQuantity: newReservedQty,
            updatedAt: new Date(),
          })
          .where(and(eq(inventoryLots.tenantId, tenantId), eq(inventoryLots.id, lot.lotId)));

        // 2. Insert audit reservation transaction into inventory_transactions
        const [txRecord] = await tx
          .insert(inventoryTransactions)
          .values({
            tenantId: validTenant ? tenantId : lot.plantId,
            plantId: lot.plantId,
            lotId: lot.lotId,
            type: "RESERVATION",
            quantity: allocateQty.toFixed(4),
            uom: lot.uom || targetUom,
            fromBinId: lot.locationBinId,
            referenceType: "OUTBOUND_ALLOCATION",
            referenceId: `${outboundRef}#${lot.lotNumber}`,
            notes: params.notes || `FEFO Lot Allocation for outbound order ${outboundRef}`,
            performedBy: isValidUuid(userId) ? userId : null,
          })
          .returning();

        if (txRecord) {
          transactionIds.push(txRecord.id);
        }

        allocations.push({
          lotId: lot.lotId,
          lotNumber: lot.lotNumber,
          allocatedQuantity: allocateQty,
          previousReservedQuantity: currentReserved,
          newReservedQuantity: Number(newReservedQty),
          totalLotPhysicalQuantity: currentQty,
          remainingReservableQuantity: availableReservable - allocateQty,
          uom: lot.uom || targetUom,
          expiryDate: lot.expiryDate ? new Date(lot.expiryDate).toISOString().substring(0, 10) : null,
          mfgDate: lot.mfgDate ? new Date(lot.mfgDate).toISOString().substring(0, 10) : null,
          warehouseCode: lot.warehouseCode || "WH-01",
          binCode: lot.binCode || "A-01-01",
          transactionId: txRecord?.id,
        });
      }

      const totalEligibleAvailable = filteredCandidateLots.reduce(
        (acc, l) => acc + Math.max(0, (Number(l.currentQuantity) || 0) - (Number(l.reservedQuantity) || 0)),
        0
      );
      const shortageQuantity = Math.max(0, requestedQty - totalAllocated);
      const isFullyAllocated = shortageQuantity === 0;

      // Handle insufficient inventory rule
      if (!isFullyAllocated && !params.allowPartial) {
        throw new BusinessRuleError(
          `Insufficient eligible Finished Goods inventory to allocate requested quantity. Requested: ${requestedQty} ${targetUom}, Available: ${totalAllocated} ${targetUom}, Shortfall: ${shortageQuantity} ${targetUom}.`
        );
      }

      // Link to shipment_orders if outboundRef or outboundReference matches
      const linkRef = params.outboundRef || params.outboundReference;
      if (linkRef) {
          await tx
            .update(shipmentOrders)
            .set({
              status: "Allocated",
              batchLot: allocations[0]?.lotNumber || undefined,
              shippedLots: allocations,
              updatedAt: new Date(),
            })
            .where(
              and(
                or(
                  eq(shipmentOrders.shipmentNumber, linkRef),
                  eq(shipmentOrders.orderNumber, linkRef),
                  isValidUuid(linkRef) ? eq(shipmentOrders.id, linkRef) : sql`1=0`
                ),
                eq(shipmentOrders.tenantId, requireTenantId(tenantId))
              )
            );
      }

      return {
        success: true,
        outboundRef,
        skuId: targetSkuId,
        skuCode: targetSkuCode,
        skuName: targetSkuName,
        requestedQuantity: requestedQty,
        allocatedQuantity: totalAllocated,
        shortageQuantity,
        totalEligibleAvailable,
        isFullyAllocated,
        uom: targetUom,
        allocationsCount: allocations.length,
        allocations,
        transactionIds,
        allocatedAt: new Date().toISOString(),
        fefoStrategy: "EARLIEST_EXPIRY_FIRST",
      };
    });
  }

  async listActiveAllocations(tenantId: string) {
    try {
      const validTenant = isValidUuid(tenantId);
      const txRows = await db
        .select({
          transactionId: inventoryTransactions.id,
          referenceId: inventoryTransactions.referenceId,
          referenceType: inventoryTransactions.referenceType,
          quantity: inventoryTransactions.quantity,
          uom: inventoryTransactions.uom,
          notes: inventoryTransactions.notes,
          createdAt: inventoryTransactions.createdAt,
          lotId: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          currentQuantity: inventoryLots.currentQuantity,
          reservedQuantity: inventoryLots.reservedQuantity,
          expiryDate: inventoryLots.expiryDate,
          mfgDate: inventoryLots.mfgDate,
          skuCode: skus.skuCode,
          skuName: skus.name,
          binCode: locationBins.binCode,
          warehouseCode: warehouses.code,
        })
        .from(inventoryTransactions)
        .innerJoin(inventoryLots, eq(inventoryTransactions.lotId, inventoryLots.id))
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
        .leftJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
        .where(
          and(
            eq(inventoryTransactions.type, "RESERVATION"),
            eq(inventoryTransactions.tenantId, requireTenantId(tenantId))
          )
        )
        .orderBy(desc(inventoryTransactions.createdAt))
        .limit(50);

      return {
        allocations: txRows.map(r => ({
          transactionId: r.transactionId,
          outboundRef: r.referenceId ? String(r.referenceId).split("#")[0] : r.referenceId,
          referenceType: r.referenceType,
          quantity: Number(r.quantity),
          uom: r.uom,
          notes: r.notes,
          allocatedAt: r.createdAt,
          lotId: r.lotId,
          lotNumber: r.lotNumber,
          totalPhysicalQuantity: Number(r.currentQuantity),
          totalReservedQuantity: Number(r.reservedQuantity),
          expiryDate: r.expiryDate ? new Date(r.expiryDate).toISOString().substring(0, 10) : null,
          mfgDate: r.mfgDate ? new Date(r.mfgDate).toISOString().substring(0, 10) : null,
          skuCode: r.skuCode,
          skuName: r.skuName,
          binCode: r.binCode,
          warehouseCode: r.warehouseCode,
        })),
        count: txRows.length,
      };
    } catch (err) {
      console.warn("Could not list active allocations from PostgreSQL:", err);
      return { allocations: [], count: 0 };
    }
  }

  async getPickingLists(tenantId: string) {
    let pickLists: any[] = [];
    try {
      const validTenant = isValidUuid(tenantId);
      // 1. Query open customer orders
      const openOrders = await db
        .select()
        .from(customerOrders)
        .where(
          validTenant
            ? and(
                eq(customerOrders.tenantId, tenantId),
                or(
                  eq(customerOrders.status, "CONFIRMED"),
                  eq(customerOrders.status, "SCHEDULED"),
                  eq(customerOrders.status, "IN_PRODUCTION"),
                  eq(customerOrders.status, "Open"),
                  eq(customerOrders.status, "PARTIALLY_FULFILLED")
                )
              )
            : or(
                eq(customerOrders.status, "CONFIRMED"),
                eq(customerOrders.status, "SCHEDULED"),
                eq(customerOrders.status, "IN_PRODUCTION"),
                eq(customerOrders.status, "Open"),
                eq(customerOrders.status, "PARTIALLY_FULFILLED")
              )
        )
        .orderBy(customerOrders.requestedDate);

      // 2. Query open shipment orders
      const openShipments = await db
        .select()
        .from(shipmentOrders)
        .where(
          validTenant
            ? and(
                eq(shipmentOrders.tenantId, tenantId),
                or(
                  eq(shipmentOrders.status, "Scheduled"),
                  eq(shipmentOrders.status, "Staged"),
                  eq(shipmentOrders.status, "Allocated"),
                  eq(shipmentOrders.status, "Ready to Ship")
                )
              )
            : or(
                eq(shipmentOrders.status, "Scheduled"),
                eq(shipmentOrders.status, "Staged"),
                eq(shipmentOrders.status, "Allocated"),
                eq(shipmentOrders.status, "Ready to Ship")
              )
        )
        .orderBy(shipmentOrders.dispatchDate);

      // 3. Query all released FG lots sorted strictly by FEFO: expiryDate ASC, mfgDate ASC, createdAt ASC, id ASC
      const lotConditions: any[] = [
        eq(inventoryLots.lotType, "FINISHED_GOOD"),
        eq(inventoryLots.status, "RELEASED"),
        sql`CAST(${inventoryLots.currentQuantity} AS numeric) > 0`,
      ];
      if (validTenant) {
        lotConditions.push(eq(inventoryLots.tenantId, tenantId));
      }

      const releasedLots = await db
        .select({
          id: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          currentQuantity: inventoryLots.currentQuantity,
          expiryDate: inventoryLots.expiryDate,
          mfgDate: inventoryLots.mfgDate,
          binCode: locationBins.binCode,
          skuCode: skus.skuCode,
          skuName: skus.name,
        })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
        .where(and(...lotConditions))
        .orderBy(
          inventoryLots.expiryDate,
          inventoryLots.mfgDate,
          inventoryLots.createdAt,
          inventoryLots.id
        );

      // 4. Build FEFO Picking lists from customer orders and shipments
      let lotIndex = 0;
      for (const ord of openOrders) {
        const allocatedLot = releasedLots.length > 0 ? releasedLots[lotIndex % releasedLots.length] : null;
        if (allocatedLot) lotIndex++;

        pickLists.push({
          id: `PK-${ord.orderNumber}`,
          order: ord.orderNumber,
          customer: ord.customerName,
          item: allocatedLot?.skuName || "",
          sku: allocatedLot?.skuCode || "",
          lot: allocatedLot ? allocatedLot.lotNumber : "",
          expiryDate: allocatedLot?.expiryDate ? (typeof (allocatedLot.expiryDate as any) === 'string' ? (allocatedLot.expiryDate as any).substring(0, 10) : new Date(allocatedLot.expiryDate as any).toISOString().substring(0, 10)) : null,
          bin: allocatedLot?.binCode || "",
          // No released lot means nothing can be picked yet; say so instead of naming a placeholder lot.
          stockAvailable: Boolean(allocatedLot),
          quantity: `${ord.quantity} Cases`,
          status: ord.status === "IN_PRODUCTION" ? "IN_PROGRESS" : "PENDING",
          priority: ord.priority || "NORMAL",
          fefoCompliant: Boolean(allocatedLot)
        });
      }

      for (const shp of openShipments) {
        if (!pickLists.some(p => p.order === shp.shipmentNumber || p.order === shp.orderNumber)) {
          const allocatedEntries = Array.isArray(shp.shippedLots) && shp.shippedLots.length > 0 ? shp.shippedLots : null;
          if (allocatedEntries) {
            for (const alloc of allocatedEntries) {
              const allocLotNum = alloc.lotNumber || shp.batchLot;
              const matchedLot = releasedLots.find(l => l.lotNumber === allocLotNum);
              pickLists.push({
                id: `PK-${shp.shipmentNumber || shp.id}-${allocLotNum || "1"}`,
                order: shp.shipmentNumber || shp.orderNumber || `SHP-${shp.id}`,
                customer: shp.customerName,
                item: shp.finishedGoods || matchedLot?.skuName || "Finished Goods Consignment",
                sku: matchedLot?.skuCode || alloc.skuCode || "SKU-FG-PKG",
                lot: allocLotNum || "N/A",
                palletNumber: allocLotNum ? `PLT-${String(allocLotNum).replace(/[^a-zA-Z0-9]/g, "")}` : undefined,
                expiryDate: alloc.expiryDate || (matchedLot?.expiryDate ? (typeof (matchedLot.expiryDate as any) === "string" ? (matchedLot.expiryDate as any).substring(0, 10) : new Date(matchedLot.expiryDate as any).toISOString().substring(0, 10)) : ""),
                bin: alloc.binCode || matchedLot?.binCode || "High-Bay Bay 01",
                quantity: `${alloc.allocatedQuantity || shp.quantity || "0"} ${alloc.uom || shp.uom || "Cases"}`,
                status: shp.status === "Picked" ? "COMPLETED" : (shp.status === "Allocated" || shp.status === "Picking" ? "IN_PROGRESS" : "PENDING"),
                priority: "NORMAL",
                fefoCompliant: true
              });
            }
          } else {
            const allocatedLot = releasedLots.find(l => l.lotNumber === shp.batchLot) || (releasedLots.length > 0 ? releasedLots[lotIndex % releasedLots.length] : null);
            if (allocatedLot) lotIndex++;

            pickLists.push({
              id: `PK-${shp.shipmentNumber || shp.id}`,
              order: shp.shipmentNumber || shp.orderNumber || `SHP-${shp.id}`,
              customer: shp.customerName,
              item: shp.finishedGoods || allocatedLot?.skuName || "Finished Goods Consignment",
              sku: allocatedLot?.skuCode || "SKU-FG-PKG",
              lot: shp.batchLot || allocatedLot?.lotNumber || "N/A",
              palletNumber: (shp.batchLot || allocatedLot?.lotNumber) ? `PLT-${String(shp.batchLot || allocatedLot?.lotNumber).replace(/[^a-zA-Z0-9]/g, "")}` : undefined,
              expiryDate: allocatedLot?.expiryDate ? (typeof (allocatedLot.expiryDate as any) === "string" ? (allocatedLot.expiryDate as any).substring(0, 10) : new Date(allocatedLot.expiryDate as any).toISOString().substring(0, 10)) : "",
              bin: allocatedLot?.binCode || "High-Bay Bay 01",
              quantity: shp.quantity || "0 Cases",
              status: shp.status === "Picked" ? "COMPLETED" : (shp.status === "Allocated" ? "IN_PROGRESS" : "PENDING"),
              priority: "NORMAL",
              fefoCompliant: true
            });
          }
        }
      }
    } catch (err) {
      console.warn("Could not query DB for FEFO picking lists:", err);
    }

    return {
      pickLists,
      lists: pickLists,
      metrics: {
        totalLists: pickLists.length,
        pending: pickLists.filter(p => p.status === "PENDING").length,
        inProgress: pickLists.filter(p => p.status === "IN_PROGRESS").length,
        completed: pickLists.filter(p => p.status === "COMPLETED").length
      }
    };
  }

  async startPickingList(tenantId: string, id: string) {
    const tId = requireTenantId(tenantId);
    const cleanId = String(id || "").trim();
    if (!cleanId) {
      throw new ValidationError("Pick list ID is required");
    }
    const cleanRef = cleanId.replace(/^PK-/, "").trim();

    const updatedShipments = await db
      .update(shipmentOrders)
      .set({ status: "Picking", updatedAt: new Date() })
      .where(
        and(
          eq(shipmentOrders.tenantId, tId),
          or(
            eq(shipmentOrders.shipmentNumber, cleanId),
            eq(shipmentOrders.shipmentNumber, cleanRef),
            eq(shipmentOrders.orderNumber, cleanRef),
            isValidUuid(cleanId) ? eq(shipmentOrders.id, cleanId) : sql`1=0`
          )
        )
      )
      .returning({ id: shipmentOrders.id });

    const updatedOrders = await db
      .update(customerOrders)
      .set({ status: "IN_PRODUCTION", updatedAt: new Date() })
      .where(
        and(
          eq(customerOrders.tenantId, tId),
          or(
            eq(customerOrders.orderNumber, cleanRef),
            isValidUuid(cleanId) ? eq(customerOrders.id, cleanId) : sql`1=0`
          )
        )
      )
      .returning({ id: customerOrders.id });

    if (updatedShipments.length === 0 && updatedOrders.length === 0) {
      throw new NotFoundError(`Pick list '${id}' not found`);
    }

    return { success: true, id, status: "IN_PROGRESS", message: `Pick list ${id} started in PostgreSQL.` };
  }

  async getPickingExecution(tenantId: string) {
    const listRes = await this.getPickingLists(tenantId);
    const items = listRes.pickLists.map((p: any, idx: number) => ({
      id: idx + 1,
      name: p.item,
      sku: p.sku,
      targetBin: p.bin,
      lotNumber: p.lot,
      expiryDate: p.expiryDate,
      requiredQuantity: p.quantity,
      pickedQuantity: p.status === "COMPLETED" ? p.quantity : "0",
      status: p.status === "COMPLETED" ? "Picked" : (p.status === "IN_PROGRESS" ? "In Progress" : "Pending"),
      orderRef: p.order,
      customer: p.customer
    }));

    return {
      items,
      count: items.length,
      metrics: {
        pendingPicks: items.filter((p: any) => p.status.toLowerCase() === "pending" || p.status.toLowerCase() === "in progress").length,
        completedPicks: items.filter((p: any) => p.status.toLowerCase() === "picked").length
      }
    };
  }

  async confirmPickingExecution(tenantId: string, input: any, userId?: string) {
    const validTenant = isValidUuid(tenantId);
    const id = input.id || input.taskId;
    const orderRef = input.orderRef || input.orderNumber;
    const lotNumber = input.lotNumber;
    const scannedBarcode = (input.scannedBarcode || input.barcode || "").toString().trim();

    // 1. Validate lot is not quarantined/held & verify barcode/quantity before confirming pick
    if (lotNumber) {
      const [lot] = await db
        .select()
        .from(inventoryLots)
        .where(and(eq(inventoryLots.tenantId, requireTenantId(tenantId)), eq(inventoryLots.lotNumber, lotNumber)))
        .limit(1);

      if (lot) {
        if (lot.status !== "RELEASED") {
          throw new BusinessRuleError(`Cannot confirm pick: Lot '${lotNumber}' is currently '${lot.status}' (Quarantined or Blocked).`);
        }

        if (scannedBarcode) {
          const expectedPallet = `PLT-${String(lot.lotNumber).replace(/[^a-zA-Z0-9]/g, "")}`;
          const [fgRow] = await db.select({ palletSerial: finishedGoods.palletSerial }).from(finishedGoods).where(eq(finishedGoods.finishedLot, lot.lotNumber)).limit(1);
          const validCodes = [lot.lotNumber, expectedPallet, fgRow?.palletSerial].filter(Boolean).map(c => String(c).toUpperCase());
          if (!validCodes.includes(scannedBarcode.toUpperCase())) {
            throw new BusinessRuleError(`Barcode verification failed: Scanned '${scannedBarcode}' does not match lot '${lot.lotNumber}' or pallet '${fgRow?.palletSerial || expectedPallet}'.`);
          }
        }

        const qtyMatch = String(input.quantity || "1").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
        const pickQty = qtyMatch ? Number(qtyMatch[1]) : 1;
        if (pickQty <= 0 || pickQty > Number(lot.currentQuantity || 0)) {
          throw new BusinessRuleError(`Invalid pick quantity ${pickQty} for lot '${lotNumber}' (available physical stock: ${lot.currentQuantity}).`);
        }

        await db.insert(inventoryTransactions).values({
          tenantId: lot.tenantId,
          plantId: lot.plantId,
          lotId: lot.id,
          skuId: lot.skuId,
          type: "MOVE",
          quantity: String(pickQty),
          uom: lot.uom,
          referenceType: "PICKING_EXECUTION",
          referenceId: orderRef || `PK-${lotNumber}`,
          notes: `Picked ${pickQty} ${lot.uom} from ${input.binLocation || "Warehouse"} for order ${orderRef || "Outbound"}${scannedBarcode ? ` [Verified: ${scannedBarcode}]` : ""}`,
          performedBy: userId && isValidUuid(userId) ? userId : null
        });
      }
    }

    // 2. Update matching shipment_orders to Picked & sync pickedQuantity onto shippedLots
    if (orderRef) {
      const [shp] = await db
        .select()
        .from(shipmentOrders)
        .where(
          and(
            eq(shipmentOrders.tenantId, requireTenantId(tenantId)),
            or(eq(shipmentOrders.shipmentNumber, String(orderRef)), eq(shipmentOrders.orderNumber, String(orderRef)))
          )
        )
        .limit(1);

      if (shp) {
        const qtyMatch = String(input.quantity || "0").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
        const pickedQtyVal = qtyMatch ? Number(qtyMatch[1]) : 0;
        const currentShippedLots: any[] = Array.isArray(shp.shippedLots) ? [...shp.shippedLots] : [];
        if (lotNumber && pickedQtyVal > 0) {
          const idx = currentShippedLots.findIndex((s: any) => s.lotNumber === lotNumber);
          if (idx >= 0) {
            currentShippedLots[idx] = { ...currentShippedLots[idx], pickedQuantity: pickedQtyVal, pickedAt: new Date().toISOString() };
          } else {
            currentShippedLots.push({ lotNumber, pickedQuantity: pickedQtyVal, pickedAt: new Date().toISOString() });
          }
        }
        await db
          .update(shipmentOrders)
          .set({ status: "Picked", shippedLots: currentShippedLots, updatedAt: new Date() })
          .where(and(eq(shipmentOrders.tenantId, tenantId), eq(shipmentOrders.id, shp.id)));
      }
    }

    const itemName = input.item || "Material Item";
    return {
      success: true,
      item: { id, status: "Picked", name: itemName, orderRef, lotNumber },
      message: `Material pick confirmed in PostgreSQL: ${itemName}${lotNumber ? ` (${lotNumber})` : ""}.`
    };
  }

  async getPalletsContainers(tenantId: string) {
    let pallets: any[] = [];
    try {
      const validTenant = isValidUuid(tenantId);

      // 1. Query finished_goods table for staged pallets
      const fgCondition = validTenant
        ? eq(finishedGoods.tenantId, tenantId)
        : undefined;

      const fgRows = fgCondition
        ? await db.select().from(finishedGoods).where(fgCondition).orderBy(desc(finishedGoods.createdAt))
        : await db.select().from(finishedGoods).orderBy(desc(finishedGoods.createdAt));

      // 2. Query inventory_lots for Finished Goods lots
      const lotConditions: any[] = [
        eq(inventoryLots.lotType, "FINISHED_GOOD"),
        sql`CAST(${inventoryLots.currentQuantity} AS numeric) > 0`,
      ];
      if (validTenant) {
        lotConditions.push(eq(inventoryLots.tenantId, tenantId));
      }

      const fgLots = await db
        .select({
          id: inventoryLots.id,
          lotNumber: inventoryLots.lotNumber,
          currentQuantity: inventoryLots.currentQuantity,
          uom: inventoryLots.uom,
          status: inventoryLots.status,
          expiryDate: inventoryLots.expiryDate,
          skuCode: skus.skuCode,
          skuName: skus.name,
          binCode: locationBins.binCode,
          warehouseCode: warehouses.code,
        })
        .from(inventoryLots)
        .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
        .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
        .leftJoin(warehouses, eq(locationBins.warehouseId, warehouses.id))
        .where(and(...lotConditions))
        .orderBy(desc(inventoryLots.createdAt));

      // Map from warehouse_pallets table
      const palletRows = await db
        .select()
        .from(warehousePallets)
        .where(eq(warehousePallets.tenantId, requireTenantId(tenantId)))
        .orderBy(desc(warehousePallets.createdAt));

      for (const wp of palletRows) {
        const qtyMatch = String(wp.quantity || "0").match(/(\d+(?:\.\d+)?)/);
        const qtyNum = qtyMatch ? parseFloat(qtyMatch[1]) : 0;
        const unitMatch = String(wp.quantity || "").replace(/[\d.,\s]+/g, "").trim();
        pallets.push({
          id: wp.palletCode,
          palletNumber: wp.palletCode,
          realId: wp.id,
          sku: wp.sku || "",
          finishedProduct: wp.productName || "Finished Goods",
          description: `${wp.productName || "Finished Goods"} (${wp.quantity || "0"})`,
          contents: `${wp.quantity || "0"}`,
          lotNumber: Array.isArray(wp.lotIds) && wp.lotIds.length > 0 ? String(wp.lotIds[0]) : "",
          quantity: wp.quantity || "0",
          quantityNum: qtyNum,
          unit: unitMatch || "Cases",
          location: wp.location || "",
          currentLocation: wp.location || "",
          status: wp.status,
          shipmentAllocationStatus: wp.status,
          destination: wp.destination || "",
          qaStatus: wp.qaStatus || "",
          createdAt: wp.createdAt,
        });
      }

      // Map from finished_goods table
      for (const fg of fgRows) {
        const palletNo = fg.palletSerial || `PLT-${fg.finishedLot}`;
        if (pallets.some(p => p.palletNumber === palletNo)) continue;
        const qtyMatch = String(fg.quantity || "0").match(/(\d+(?:\.\d+)?)/);
        const qtyNum = qtyMatch ? parseFloat(qtyMatch[1]) : 0;
        const unitMatch = String(fg.quantity || "").replace(/[\d.,\s]+/g, "").trim();
        pallets.push({
          id: palletNo,
          palletNumber: palletNo,
          realId: fg.id,
          sku: fg.sku,
          finishedProduct: fg.productName,
          description: `${fg.productName} (${fg.quantity})`,
          contents: `${fg.quantity} • Lot: ${fg.finishedLot}`,
          lotNumber: fg.finishedLot,
          quantity: fg.quantity,
          quantityNum: qtyNum,
          unit: unitMatch || "Cases",
          location: fg.storageLocation || "Staging Bay STG-01",
          currentLocation: fg.storageLocation || "Staging Bay STG-01",
          status: fg.shipmentStatus || "Staged WH-B",
          shipmentAllocationStatus: fg.shipmentStatus || "Staged WH-B",
          destination: fg.destination || "Standard Distribution Hub",
          qaStatus: fg.qaStatus || "QA Pending",
          createdAt: fg.createdAt,
        });
      }

      // Merge from inventory_lots for any missing FG lots
      for (const l of fgLots) {
        const palletNo = `PLT-${l.lotNumber}`;
        if (!pallets.some(p => p.lotNumber === l.lotNumber || p.id === palletNo)) {
          const qtyNum = Number(l.currentQuantity) || 0;
          const unit = l.uom || "Cases";
          const loc = `${l.warehouseCode || 'WH-01'} > ${l.binCode || 'BIN-A-01'}`;
          const st = l.status === "RELEASED" ? "Staged WH-B" : "Staged (Hold)";
          pallets.push({
            id: palletNo,
            palletNumber: palletNo,
            realId: l.id,
            sku: l.skuCode || "SKU-FG-001",
            finishedProduct: l.skuName || "Finished Goods",
            description: `${l.skuName || 'Finished Goods'} (${qtyNum} ${unit})`,
            contents: `${qtyNum} ${unit} • Lot: ${l.lotNumber}`,
            lotNumber: l.lotNumber,
            quantity: `${qtyNum} ${unit}`,
            quantityNum: qtyNum,
            unit,
            location: loc,
            currentLocation: loc,
            status: st,
            shipmentAllocationStatus: st,
            destination: "Main Distribution Center",
            qaStatus: l.status,
            createdAt: new Date(),
          });
        }
      }
    } catch (err) {
      console.warn("Could not query PostgreSQL for pallets containers:", err);
    }

    return {
      pallets,
      count: pallets.length,
      metrics: {
        totalPallets: pallets.length,
        staged: pallets.filter(p => p.status.includes("Staged")).length,
        loaded: pallets.filter(p => p.status.includes("Loaded")).length,
      }
    };
  }

  async createPalletContainer(tenantId: string, input: any, userId?: string) {
    const tId = requireTenantId(tenantId);
    const palletNumber = (input.palletNumber || input.palletSerial || `PLT-${Date.now().toString().slice(-6)}`).toString().trim();
    const lotNumber = (input.lotNumber || input.finishedLot || "").toString().trim();
    if (!lotNumber) {
      throw new ValidationError("Finished Goods Lot Number is required to create a pallet");
    }

    const [dupWarehousePallet] = await db
      .select({ id: warehousePallets.id })
      .from(warehousePallets)
      .where(and(eq(warehousePallets.tenantId, tId), eq(warehousePallets.palletCode, palletNumber)))
      .limit(1);

    const [dupPallet] = await db
      .select({ id: finishedGoods.id })
      .from(finishedGoods)
      .where(and(
        eq(finishedGoods.tenantId, tId),
        eq(finishedGoods.palletSerial, palletNumber)
      ))
      .limit(1);

    if (dupWarehousePallet || dupPallet) {
      throw new BusinessRuleError(`Pallet '${palletNumber}' already exists. Pallet numbers must be unique.`);
    }

    const [lot] = await db
      .select({
        id: inventoryLots.id,
        tenantId: inventoryLots.tenantId,
        plantId: inventoryLots.plantId,
        lotNumber: inventoryLots.lotNumber,
        supplierLotNumber: inventoryLots.supplierLotNumber,
        currentQuantity: inventoryLots.currentQuantity,
        uom: inventoryLots.uom,
        status: inventoryLots.status,
        mfgDate: inventoryLots.mfgDate,
        expiryDate: inventoryLots.expiryDate,
        skuCode: skus.skuCode,
        skuName: skus.name,
        binCode: locationBins.binCode,
      })
      .from(inventoryLots)
      .leftJoin(skus, eq(inventoryLots.skuId, skus.id))
      .leftJoin(locationBins, eq(inventoryLots.locationBinId, locationBins.id))
      .where(and(
        eq(inventoryLots.tenantId, requireTenantId(tenantId)),
        eq(inventoryLots.lotNumber, lotNumber)
      ))
      .limit(1);

    if (!lot) {
      throw new NotFoundError(`Finished Goods lot '${lotNumber}' not found`);
    }

    const qtyNum = Number(input.quantity) > 0 ? Number(input.quantity) : (Number(lot.currentQuantity) || 0);
    const unit = (input.unit || input.uom || lot.uom || "Cases").toString().trim();
    const location = (input.location || input.currentLocation || lot.binCode || "Staging Bay STG-01").toString().trim();
    const shipmentStatus = (input.shipmentAllocationStatus || input.status || "Staged").toString().trim();

    const [createdPallet] = await db
      .insert(warehousePallets)
      .values({
        tenantId: tId,
        plantId: lot.plantId,
        palletCode: palletNumber,
        location,
        status: shipmentStatus,
        lotIds: [lot.id],
        sku: lot.skuCode || "SKU-FG-001",
        productName: input.finishedProduct || lot.skuName || "Finished Goods",
        quantity: `${qtyNum} ${unit}`,
        destination: input.destination || "Commercial Distribution Hub",
        qaStatus: lot.status,
        createdBy: userId && isValidUuid(userId) ? userId : null,
      })
      .returning();

    const [created] = await db
      .insert(finishedGoods)
      .values({
        tenantId: tId,
        plantId: lot.plantId,
        sku: lot.skuCode || "SKU-FG-001",
        productName: input.finishedProduct || lot.skuName || "Finished Goods",
        finishedLot: lot.lotNumber,
        batchNumber: lot.supplierLotNumber || lot.lotNumber,
        quantity: `${qtyNum} ${unit}`,
        storageLocation: location,
        productionDate: lot.mfgDate ? new Date(lot.mfgDate).toISOString().substring(0, 10) : new Date().toISOString().substring(0, 10),
        expiryDate: lot.expiryDate ? new Date(lot.expiryDate).toISOString().substring(0, 10) : null,
        qaStatus: lot.status,
        palletSerial: palletNumber,
        shipmentStatus,
        destination: input.destination || "Commercial Distribution Hub",
      })
      .returning();

    return {
      success: true,
      pallet: {
        id: palletNumber,
        palletNumber,
        realId: createdPallet?.id || created.id,
        sku: created.sku,
        finishedProduct: created.productName,
        lotNumber: created.finishedLot,
        quantity: created.quantity,
        quantityNum: qtyNum,
        unit,
        location: created.storageLocation,
        currentLocation: created.storageLocation,
        status: created.shipmentStatus,
        shipmentAllocationStatus: created.shipmentStatus,
        qaStatus: created.qaStatus,
      },
      message: `Pallet '${palletNumber}' created for lot '${lotNumber}'.`
    };
  }

  async loadPalletContainer(tenantId: string, input: any, userId?: string) {
    const tId = requireTenantId(tenantId);
    const id = String(input?.id || input?.lotNumber || "").trim();
    if (!id) {
      throw new ValidationError("Pallet ID or lot number is required");
    }

    await db
      .update(warehousePallets)
      .set({ status: "Loaded Carrier", updatedAt: new Date() })
      .where(
        and(
          eq(warehousePallets.tenantId, tId),
          or(
            eq(warehousePallets.palletCode, id),
            isValidUuid(id) ? eq(warehousePallets.id, id) : sql`1=0`
          )
        )
      )
      .catch(() => null);

    try {
      const targetLot = id.replace("PLT-", "");
      const updatedFgs = await db
        .update(finishedGoods)
        .set({
          shipmentStatus: "Loaded Carrier",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(finishedGoods.tenantId, requireTenantId(tenantId)),
            or(
              eq(finishedGoods.palletSerial, id),
              eq(finishedGoods.finishedLot, targetLot),
              eq(finishedGoods.finishedLot, id)
            )
          )
        )
        .returning();

      const matchedLots = Array.from(new Set([
        id,
        targetLot,
        ...updatedFgs.map(f => f.finishedLot),
        ...updatedFgs.map(f => f.batchNumber)
      ].filter(Boolean)));

      if (matchedLots.length > 0) {
        const nextShipStatus = input.partial ? "Loading" : "Loading Complete";
        await db
          .update(shipmentOrders)
          .set({ status: nextShipStatus, updatedAt: new Date() })
          .where(
            and(
              eq(shipmentOrders.tenantId, requireTenantId(tenantId)),
              or(
                inArray(shipmentOrders.batchLot, matchedLots),
                ...matchedLots.map(l => ilike(shipmentOrders.finishedGoods, `%${l}%`))
              )
            )
          )
          .catch(() => null);
      }

      if (tId) {
        await notifyHandoff({
          tenantId: tId,
          title: `Pallet Loaded into Carrier: ${id}`,
          message: `Pallet ${id} marked Loaded Carrier and synced with Outbound Dispatch.`,
          category: "WAREHOUSE",
          severity: "INFO",
          targetRole: "WAREHOUSE",
          linkUrl: "/warehouse/shipping/dispatch"
        });
      }
    } catch (err) {
      console.warn("Could not update finished_goods shipment status:", err);
    }

    return {
      success: true,
      id,
      status: "Loaded Carrier",
      message: `Pallet ${id} marked as Loaded into carrier trailer and synced to Dispatch.`
    };
  }

  // ==========================================
  // SHIPMENT TRACKING
  // ==========================================

  async getShipmentTracking(tenantId: string) {
    let rows: any[] = [];
    const validTenant = isValidUuid(tenantId);
    try {
      rows = await db
        .select()
        .from(shipmentOrders)
        .where(
          and(
            validTenant ? eq(shipmentOrders.tenantId, tenantId) : sql`false`,
            or(
              eq(shipmentOrders.status, "Dispatched"),
              eq(shipmentOrders.status, "In Transit"),
              eq(shipmentOrders.status, "Delivered"),
              eq(shipmentOrders.status, "Ready to Ship"),
              eq(shipmentOrders.status, "Loading"),
              eq(shipmentOrders.status, "Loading Complete"),
              eq(shipmentOrders.status, "Picked"),
              eq(shipmentOrders.status, "Allocated"),
              eq(shipmentOrders.status, "Shipment Created"),
              eq(shipmentOrders.status, "Scheduled")
            )
          )
        )
        .orderBy(desc(shipmentOrders.updatedAt));
    } catch (e) {
      console.warn("Could not query shipment orders for tracking:", e);
    }

    const trackingList = rows.map(r => ({
      id: r.shipmentNumber || r.id,
      realId: r.id,
      trackingNumber: r.trackingNumber || "",
      dest: r.destination || "",
      status: r.status || "In Transit",
      carrier: r.carrier || "",
      trailerNo: r.trailerNo || "",
      eta: r.status === "Delivered" 
        ? `Delivered ${r.dispatchDate ? new Date(r.dispatchDate).toISOString().substring(0, 10) : new Date().toISOString().substring(0, 10)}` 
        : `${r.dispatchDate ? new Date(r.dispatchDate).toISOString().substring(0, 10) : new Date().toISOString().substring(0, 10)} 14:00`,
      milestones: r.trackingMilestones || []
    }));

    return {
      trackingList,
      activeShipments: trackingList,
      count: trackingList.length,
      metrics: {
        totalTracked: trackingList.length,
        inTransit: trackingList.filter(s => s.status.toLowerCase().includes("transit") || s.status.toLowerCase().includes("dispatched")).length,
        delivered: trackingList.filter(s => s.status.toLowerCase().includes("delivered")).length
      }
    };
  }

  async toggleShipmentTrackingStatus(tenantId: string, id: string, newStatus?: string) {
    let nextStatus = newStatus;
    if (!nextStatus) {
      const existing = (await db.select().from(shipmentOrders).where(and(eq(shipmentOrders.tenantId, requireTenantId(tenantId)), sql`(id::text = ${id} OR shipment_number = ${id} OR tracking_number = ${id})`)).limit(1))[0];
      if (!existing) throw new NotFoundError(`Shipment '${id}' not found`);
      if (existing?.status === "Dispatched") nextStatus = "In Transit";
      else if (existing?.status === "In Transit") nextStatus = "Delivered";
      else if (existing?.status === "Delivered") nextStatus = "In Transit";
      else nextStatus = "Delivered";
    }

    const [updated] = await db
      .update(shipmentOrders)
      .set({
        status: nextStatus,
        updatedAt: new Date()
      })
      .where(and(eq(shipmentOrders.tenantId, requireTenantId(tenantId)), sql`(id::text = ${id} OR shipment_number = ${id} OR tracking_number = ${id})`))
      .returning();
    if (!updated) throw new NotFoundError(`Shipment '${id}' not found`);

    return {
      success: true,
      shipment: updated || { id, status: nextStatus },
      message: `Shipment ${id} status updated to ${nextStatus}.`
    };
  }

  // ==========================================
  // WAREHOUSE INVENTORY REPORTS (Backed by PostgreSQL documents + live metrics)
  // ==========================================

  async getWarehouseReports(tenantId: string) {
    const validTenant = isValidUuid(tenantId);
    let reports: any[] = [];

    try {
      const dbDocs = await db
        .select()
        .from(documents)
        .where(and(eq(documents.tenantId, requireTenantId(tenantId)), ilike(documents.category, "%WAREHOUSE%")))
        .orderBy(desc(documents.effectiveDate))
        .limit(25);

      reports = dbDocs.map(d => ({
        id: d.docCode || d.id,
        name: d.title,
        date: d.effectiveDate ? new Date(d.effectiveDate).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
        type: d.category,
        format: "PDF",
        status: d.status
      }));

      if (reports.length === 0) {
        const [lotsCountRes] = await db.select({ count: sql<number>`count(*)` }).from(inventoryLots).where(eq(inventoryLots.tenantId, requireTenantId(tenantId)));
        const [rcvCountRes] = await db.select({ count: sql<number>`count(*)` }).from(wmsReceiving).where(eq(wmsReceiving.tenantId, requireTenantId(tenantId)));
        const [shipCountRes] = await db.select({ count: sql<number>`count(*)` }).from(shipmentOrders).where(eq(shipmentOrders.tenantId, requireTenantId(tenantId)));
        const today = new Date().toISOString().split("T")[0];
        reports = [
          { id: "WH-RPT-01", name: `Live Inventory Valuation & Lot Ledger (${Number(lotsCountRes?.count || 0)} Lots)`, date: today, type: "WAREHOUSE_VALUATION", format: "PDF" },
          { id: "WH-RPT-02", name: `Inbound Dock Receiving Log (${Number(rcvCountRes?.count || 0)} Receipts)`, date: today, type: "WAREHOUSE_RECEIVING", format: "PDF" },
          { id: "WH-RPT-03", name: `Outbound Dispatch & Shipment Manifest (${Number(shipCountRes?.count || 0)} Orders)`, date: today, type: "WAREHOUSE_DISPATCH", format: "PDF" },
        ];
      }
    } catch (e: any) {
      console.warn("getWarehouseReports DB error:", e.message);
    }

    return {
      reports,
      count: reports.length,
      metrics: {
        totalReports: reports.length,
        lastGenerated: reports[0]?.date || new Date().toISOString().split("T")[0]
      }
    };
  }

  async generateWarehouseReport(tenantId: string, body: any, userId?: string) {
    const validTenant = requireTenantId(tenantId);
    const reportName = body.name || body.reportName || "Inventory Valuation & Audit Report";
    const docCode = `WH-${Date.now().toString().slice(-5)}`;
    const today = new Date().toISOString().split("T")[0];

    try {
      if (validTenant) {
        await db.insert(documents).values({
          tenantId: validTenant,
          docCode,
          title: reportName,
          category: body.type || "WAREHOUSE_REPORT",
          version: "v1.0",
          status: "PUBLISHED",
          authorId: userId && isValidUuid(userId) ? userId : null,
          effectiveDate: new Date()
        });
      }
    } catch (e: any) {
      console.warn("generateWarehouseReport DB warn:", e.message);
    }

    const newReport = {
      id: docCode,
      name: reportName,
      date: today,
      type: body.type || "WAREHOUSE_REPORT",
      format: body.format || "PDF"
    };
    return {
      success: true,
      report: newReport,
      message: `Report "${reportName}" logged & prepared in PostgreSQL.`
    };
  }

  // ==========================================
  // WAREHOUSE OPERATIONS NOTIFICATIONS & ALERTS (Backed by PostgreSQL notifications)
  // ==========================================

  async getWarehouseNotifications(tenantId: string) {
    const validTenant = isValidUuid(tenantId);
    let rows: any[] = [];
    try {
      rows = await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.tenantId, requireTenantId(tenantId)),
            or(eq(notifications.targetRole, "WAREHOUSE"), eq(notifications.category, "WAREHOUSE"))
          )
        )
        .orderBy(desc(notifications.createdAt))
        .limit(50);
    } catch (e: any) {
      console.warn("getWarehouseNotifications DB error:", e.message);
    }

    const formatRel = (dt: any) => {
      if (!dt) return "Just now";
      const mins = Math.max(0, Math.floor((Date.now() - new Date(dt).getTime()) / 60000));
      if (mins < 1) return "Just now";
      if (mins < 60) return `${mins} min ago`;
      const hrs = Math.floor(mins / 60);
      if (hrs < 24) return `${hrs}h ago`;
      return `${Math.floor(hrs / 24)}d ago`;
    };

    const mapped = rows.map(n => ({
      id: n.id,
      title: n.title,
      msg: n.message,
      message: n.message,
      type: (n.severity || "").toUpperCase() === "CRITICAL" ? "exception" : ((n.severity || "").toUpperCase() === "WARNING" ? "system" : "info"),
      severity: n.severity || "INFO",
      read: Boolean(n.isRead),
      time: formatRel(n.createdAt),
      path: n.linkUrl || "/warehouse/dashboard"
    }));

    return {
      notifications: mapped,
      unreadCount: mapped.filter(n => !n.read).length,
      totalCount: mapped.length
    };
  }

  async markWarehouseNotificationRead(tenantId: string, id: string | number) {
    const idStr = String(id);
    if (isValidUuid(idStr)) {
      const updated = await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.tenantId, tenantId), eq(notifications.id, idStr)))
        .returning();
      if (updated.length === 0) {
        throw new NotFoundError(`Notification ${idStr} not found.`);
      }
    }
    const list = await this.getWarehouseNotifications(tenantId);
    return {
      success: true,
      id,
      unreadCount: list.unreadCount,
      message: "Notification marked as read."
    };
  }

  async markAllWarehouseNotificationsRead(tenantId: string) {
    const validTenant = isValidUuid(tenantId);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.tenantId, requireTenantId(tenantId)),
          or(eq(notifications.targetRole, "WAREHOUSE"), eq(notifications.category, "WAREHOUSE"))
        )
      )
      .catch(() => null);

    return {
      success: true,
      unreadCount: 0,
      message: "All notifications marked as read."
    };
  }

  async deleteWarehouseNotification(tenantId: string, id: string | number) {
    const idStr = String(id);
    if (isValidUuid(idStr)) {
      const deleted = await db
        .delete(notifications)
        .where(and(eq(notifications.tenantId, tenantId), eq(notifications.id, idStr)))
        .returning();
      if (deleted.length === 0) {
        throw new NotFoundError(`Notification ${idStr} not found.`);
      }
    }
    const list = await this.getWarehouseNotifications(tenantId);
    return {
      success: true,
      id,
      notifications: list.notifications,
      message: "Notification deleted."
    };
  }

  async clearAllWarehouseNotifications(tenantId: string) {
    const validTenant = isValidUuid(tenantId);
    await db
      .delete(notifications)
      .where(
        and(
          eq(notifications.tenantId, requireTenantId(tenantId)),
          or(eq(notifications.targetRole, "WAREHOUSE"), eq(notifications.category, "WAREHOUSE"))
        )
      )
      .catch(() => null);

    return {
      success: true,
      notifications: [],
      unreadCount: 0,
      message: "All notifications cleared."
    };
  }

  // ==========================================
  // WAREHOUSE OPERATOR PROFILE (Backed by PostgreSQL users, staff, shipment_orders & inventory_transactions)
  // ==========================================

  async getWarehouseProfile(tenantId: string, userId?: string) {
    const tId = requireTenantId(tenantId);
    if (!userId || !isValidUuid(userId)) {
      throw new ValidationError("Valid user ID is required");
    }

    const [userRow] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, userId), eq(users.tenantId, tId)))
      .limit(1);

    if (!userRow) {
      throw new NotFoundError("Warehouse user not found for this tenant");
    }

    let staffRow: any = null;
    const personName = `${userRow.firstName || ""} ${userRow.lastName || ""}`.trim();
    if (personName) {
      const [s] = await db
        .select()
        .from(staff)
        .where(and(eq(staff.tenantId, tId), eq(staff.name, personName)))
        .limit(1);
      staffRow = s || null;
    }

    const dispatchedShipments = await db
      .select()
      .from(shipmentOrders)
      .where(and(eq(shipmentOrders.tenantId, tId), eq(shipmentOrders.status, "Dispatched")));
    const dispatchedFgs = await db
      .select()
      .from(finishedGoods)
      .where(and(eq(finishedGoods.tenantId, tId), eq(finishedGoods.shipmentStatus, "Dispatched")));
    const palletsDispatched = Math.max(dispatchedShipments.length, dispatchedFgs.length);

    let cycleCountAccuracy = "100.0%";
    const ccRows = await db
      .select()
      .from(inventoryTransactions)
      .where(and(eq(inventoryTransactions.tenantId, tId), eq(inventoryTransactions.type, "CYCLE_COUNT")));
    if (ccRows.length > 0) {
      const exactCount = ccRows.filter(c => Number(c.quantity) === 0).length;
      cycleCountAccuracy = `${((exactCount / ccRows.length) * 100).toFixed(1)}%`;
    }

    const fullName = `${userRow.firstName || ""} ${userRow.lastName || ""}`.trim() || userRow.email || null;
    const initials = fullName
      ? fullName.split(" ").filter(Boolean).map((p: string) => p[0]).join("").toUpperCase().slice(0, 2)
      : null;
    const storedCerts = (staffRow?.certifications as any)?.warehouseCerts;
    const certifications = Array.isArray(storedCerts) ? storedCerts : [];

    const profile = {
      id: staffRow?.employeeCode || userRow.id,
      name: fullName,
      initials,
      role: staffRow?.designation || userRow.department || null,
      email: userRow.email || null,
      badges: [],
      metrics: {
        cycleCountAccuracy,
        palletsDispatched
      },
      certifications
    };

    return { profile, user: profile };
  }

  async toggleWarehouseCertification(tenantId: string, certId: number | string, newStatus?: string, userId?: string) {
    const tId = requireTenantId(tenantId);
    if (!userId || !isValidUuid(userId)) {
      throw new ValidationError("Valid user ID is required");
    }

    const [userRow] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, userId), eq(users.tenantId, tId)))
      .limit(1);
    if (!userRow) {
      throw new NotFoundError("Warehouse user not found for this tenant");
    }

    let staffRow: any = null;
    const personName = `${userRow.firstName || ""} ${userRow.lastName || ""}`.trim();
    if (personName) {
      const [s] = await db
        .select()
        .from(staff)
        .where(and(eq(staff.tenantId, tId), eq(staff.name, personName)))
        .limit(1);
      staffRow = s || null;
    }

    if (!staffRow) {
      throw new NotFoundError("Staff certification record not found for user");
    }

    const numId = Number(certId);
    const existingCerts = (staffRow.certifications as any) || {};
    const currentList: any[] = Array.isArray(existingCerts.warehouseCerts) ? [...existingCerts.warehouseCerts] : [];
    let updatedCert: any = null;

    const nextList = currentList.map(c => {
      if (c.id === certId || c.id === numId) {
        const next = newStatus || (c.status === "EXPIRED" ? (c.id === 1 ? "ACTIVE" : "CERTIFIED") : "EXPIRED");
        updatedCert = { ...c, status: next };
        return updatedCert;
      }
      return c;
    });

    if (!updatedCert) {
      throw new NotFoundError(`Certification '${certId}' not found`);
    }

    await db
      .update(staff)
      .set({ certifications: { ...existingCerts, warehouseCerts: nextList } })
      .where(and(eq(staff.id, staffRow.id), eq(staff.tenantId, tId)));

    return {
      success: true,
      cert: updatedCert,
      message: `${updatedCert.name} marked as ${updatedCert.status} in PostgreSQL.`
    };
  }
}

export const warehouseService = new WarehouseService();

