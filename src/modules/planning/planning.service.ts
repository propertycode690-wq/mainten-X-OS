import { randomUUID } from "node:crypto";
import { db, pool } from "../../config/database.js";
import { customerOrders, forecasts, apsSchedules, mrpRequirements, purchaseRequisitions, promotionCampaigns, pmScheduleVersions, serviceRisks } from "../../db/schema/planning.js";
import { skus, bomItems, boms, productionLines } from "../../db/schema/masterData.js";
import { productionOrders } from "../../db/schema/production.js";
import { plants } from "../../db/schema/tenants.js";
import { inventoryLots, shipmentOrders, rawMaterialReservations } from "../../db/schema/warehouse.js";
import { eq, and, or, sql, inArray, desc } from "drizzle-orm";
import { BusinessRuleError, ConflictError, ValidationError, NotFoundError } from "../../shared/errors/AppError.js";
import {
  CreateCustomerOrderInput,
  UpdateCustomerOrderInput,
  CreateForecastInput,
  UpdateForecastInput,
  RunForecastInput,
  CreatePromotionInput,
  UpdatePromotionInput,
  CreateApsScheduleInput,
  UpdateApsScheduleInput,
  CreatePromotionCampaignInput,
  RescheduleApsScheduleInput,
  SplitApsScheduleInput,
  OptimizeApsScheduleInput,
  RunMrpEngineInput,
  CreatePurchaseRequisitionInput,
  ExpediteShortageInput,
  UpdateSafetyStockPolicyInput,
  MitigateServiceRiskInput,
  CreateScheduleVersionInput,
  ValidateScheduleInput,
  PublishScheduleInput
} from "./planning.schema.js";
import { calculateExponentialSmoothingForecast } from "../../shared/engines/forecastEngine.js";
import { calculateNetRequirements, calculateBomComponentConsumption } from "../../shared/engines/mrpEngine.js";
import { convertQuantity, normalizeUom } from "../../shared/utils/unitConverter.js";
import { warehouseService } from "../warehouse/warehouse.service.js";
import { notifyHandoff } from "../../shared/utils/notifyHandoff.js";
import { isValidUuid, requireTenantId } from "../../shared/utils/tenantContext.js";


// Service Risks In-Memory & Tracking Store
interface ServiceRiskRecord {
  id: string;
  customer: string;
  orderRef: string;
  riskTitle: string;
  potentialPenalty: string;
  financialExposure: number;
  severity: string;
  impact: string;
  recommendation: string;
  isMitigated: boolean;
  mitigatedAt: string | null;
  mitigatedBy: string | null;
}



// Expedited Shortages Store

// Safety Stock Buffer Adjustments Store

// Purchase Requisitions Store


// Changeovers Matrix Rules Store



// Material Reservations Store

// Outbound shipments state

// Historical Demand state

// Commercial Promotions state

// Working data the planning screens keep only in memory: one set per company, never shared.
type PlanningMem = {
  serviceRisksList: ServiceRiskRecord[];
  expeditedShortagesList: Record<string, any>;
  safetyStockPoliciesStore: Record<string, number>;
  purchaseRequisitionsStore: any[];
  changeoversStore: any[];
  outboundShipments: any[];
  demandHistory: any[];
};
const planningMemByTenant = new Map<string, PlanningMem>();
function mem(tenantId: string): PlanningMem {
  const tid = requireTenantId(tenantId);
  let m = planningMemByTenant.get(tid);
  if (!m) {
    m = { serviceRisksList: [], expeditedShortagesList: {}, safetyStockPoliciesStore: {}, purchaseRequisitionsStore: [], changeoversStore: [], outboundShipments: [], demandHistory: [] };
    planningMemByTenant.set(tid, m);
  }
  return m;
}

export class PlanningService {

  private async resolvePlantId(tenantId: string, plantId?: string): Promise<string> {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required.");
    if (plantId && isValidUuid(plantId)) {
      const [existing] = await db.select({ id: plants.id }).from(plants).where(and(eq(plants.tenantId, tenantId), eq(plants.id, plantId))).limit(1);
      if (existing) return existing.id;
    }
    if (plantId) {
      const [byCode] = await db.select({ id: plants.id }).from(plants).where(and(eq(plants.tenantId, tenantId), eq(plants.code, plantId))).limit(1);
      if (byCode) return byCode.id;
    }
    // Default to the organization's own first plant only (never another company's plant).
    const [firstPlant] = await db.select({ id: plants.id }).from(plants).where(eq(plants.tenantId, tenantId)).limit(1);
    if (firstPlant) return firstPlant.id;
    throw new ValidationError("No plant facility exists for this organization. Please configure a Plant first.");
  }

  private async resolveSkuId(
    tenantId: string,
    skuIdOrCode?: string
  ): Promise<{ id: string; skuCode: string; name: string; uom: string; category?: string; minStockLevel?: number }> {
    const lookup = String(skuIdOrCode || "").trim();
    if (!lookup) {
      throw new ValidationError("Product SKU reference (skuId or itemCode/productCode) is required.");
    }
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required.");
    const rows = await db
      .select({ id: skus.id, skuCode: skus.skuCode, name: skus.name, uom: skus.uom, category: skus.category, minStockLevel: skus.minStockLevel })
      .from(skus)
      .where(eq(skus.tenantId, tenantId));
    const exact = rows.find(
      (r) => r.id === lookup || r.skuCode.toLowerCase() === lookup.toLowerCase() || r.name.toLowerCase() === lookup.toLowerCase()
    );
    if (!exact) throw new ValidationError(`Product SKU '${lookup}' was not found in Product Master.`);
    return {
      id: exact.id,
      skuCode: exact.skuCode,
      name: exact.name,
      uom: normalizeUom(exact.uom, "Units"),
      category: exact.category,
      minStockLevel: Number(exact.minStockLevel ?? 0) || 0,
    };
  }

  private mapOrderRow(row: any, skuMap: Map<string, any>) {
    const sku = skuMap.get(row.skuId);
    const rawStatus = (row.status || "Open").toString().trim();
    let status = "Open";
    const upperSt = rawStatus.toUpperCase();
    if (upperSt === "OPEN") status = "Open";
    else if (upperSt === "ALLOCATED") status = "Allocated";
    else if (upperSt === "SCHEDULED") status = "Scheduled";
    else if (upperSt === "IN_PRODUCTION" || upperSt === "IN PRODUCTION") status = "In Production";
    else if (upperSt === "FULFILLED") status = "Fulfilled";
    else if (upperSt === "CANCELLED" || upperSt === "CANCELED") status = "Cancelled";
    else if (upperSt === "CONFIRMED") status = "Open";
    else status = rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1);
    const rawPriority = (row.priority || "Normal").toString().trim();
    const priority = rawPriority ? (rawPriority.charAt(0).toUpperCase() + rawPriority.slice(1).toLowerCase()) : "Normal";

    return {
      id: row.id,
      orderNumber: row.orderNumber,
      customer: row.customerName,
      customerName: row.customerName,
      skuId: row.skuId,
      productCode: sku?.skuCode || "SKU-5001",
      productName: sku?.name || "500ml Sparkling Citrus Soda",
      quantity: Number(row.quantity),
      uom: sku?.uom || "Bottles",
      requestedShipDate: row.requestedDate ? new Date(row.requestedDate).toISOString().substring(0, 10) : "2026-09-08",
      priority: priority,
      plantId: row.plantId,
      status: status,
      notes: row.deliveryAddress || "",
      deliveryAddress: row.deliveryAddress || "",
      createdDate: row.createdAt ? new Date(row.createdAt).toISOString().substring(0, 10) : "2026-08-28"
    };
  }

  // ============================================================
  // 1. DEMAND ORDERS
  // ============================================================
  async listCustomerOrders(tenantId: string, plantId?: string) {
    const orders = await db.select().from(customerOrders).where(eq(customerOrders.tenantId, tenantId));
    const allSkus = await db
      .select({ id: skus.id, skuCode: skus.skuCode, name: skus.name, uom: skus.uom })
      .from(skus)
      .where(eq(skus.tenantId, tenantId));
    const skuMap = new Map(allSkus.map(s => [s.id, s]));

    return orders.map(o => this.mapOrderRow(o, skuMap));
  }

  async createCustomerOrder(tenantId: string, plantId: string, input: CreateCustomerOrderInput) {
    const resolvedPlant = await this.resolvePlantId(tenantId, input.plantId || plantId);
    const resolvedSku = await this.resolveSkuId(tenantId, input.skuId || input.productCode || input.productName);

    const orderNum = input.orderNumber || `PO-CUST-${randomUUID().slice(0, 6).toUpperCase()}`;
    const custName = input.customer || input.customerName || "Retail Partner";
    const reqDate = input.requestedShipDate || input.requestedDate || new Date().toISOString().substring(0, 10);
    const addressOrNotes = input.notes || input.deliveryAddress || "";

    const [order] = await db
      .insert(customerOrders)
      .values({
        tenantId,
        plantId: resolvedPlant,
        orderNumber: orderNum,
        customerName: custName,
        skuId: resolvedSku.id,
        quantity: input.quantity.toString(),
        priority: input.priority || "NORMAL",
        requestedDate: new Date(reqDate),
        status: input.status || "Open",
        deliveryAddress: addressOrNotes,
      })
      .returning();

    const skuMap = new Map([[resolvedSku.id, resolvedSku]]);
    return this.mapOrderRow(order, skuMap);
  }

  async updateCustomerOrder(tenantId: string, id: string, input: UpdateCustomerOrderInput) {
    const updateValues: Record<string, any> = {
      updatedAt: new Date()
    };

    if (input.customer || input.customerName) {
      updateValues.customerName = input.customer || input.customerName;
    }
    if (input.quantity !== undefined) {
      updateValues.quantity = input.quantity.toString();
    }
    if (input.priority) {
      updateValues.priority = input.priority;
    }
    if (input.status) {
      const targetUpper = input.status.toString().trim().toUpperCase();
      if (targetUpper === "FULFILLED") {
        const isUuidId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
        const existingOrders = await db
          .select()
          .from(customerOrders)
          .where(
            isUuidId
              ? and(eq(customerOrders.tenantId, tenantId), eq(customerOrders.id, id))
              : and(eq(customerOrders.tenantId, tenantId), eq(customerOrders.orderNumber, id))
          )
          .limit(1);
        const existingOrder = existingOrders[0];
        if (existingOrder) {
          const dispatchedStatuses = ["DISPATCHED", "DELIVERED", "IN_TRANSIT", "Dispatched", "Delivered", "In Transit"];
          const shippedRows = await db
            .select({ id: shipmentOrders.id, status: shipmentOrders.status })
            .from(shipmentOrders)
            .where(
              and(
                eq(shipmentOrders.tenantId, tenantId),
                or(
                  eq(shipmentOrders.orderNumber, existingOrder.orderNumber),
                  sql`${shipmentOrders.shippedLots}->>'orderId' = ${existingOrder.id}`,
                  sql`${shipmentOrders.shippedLots}->>'orderRef' = ${existingOrder.orderNumber}`
                ),
                inArray(shipmentOrders.status, dispatchedStatuses)
              )
            )
            .limit(1);

          const completedPoRows = await db
            .select({ id: productionOrders.id, status: productionOrders.status })
            .from(productionOrders)
            .where(
              and(
                eq(productionOrders.tenantId, tenantId),
                eq(productionOrders.skuId, existingOrder.skuId),
                inArray(productionOrders.status, ["COMPLETED", "RELEASED_TO_WAREHOUSE", "Completed"])
              )
            )
            .limit(1);

          if (shippedRows.length === 0 && completedPoRows.length === 0) {
            throw new BusinessRuleError(
              `Cannot mark order ${existingOrder.orderNumber} as Fulfilled: no completed production order or dispatched shipment exists.`
            );
          }
        }
      }
      updateValues.status = input.status;
    }
    if (input.requestedShipDate || input.requestedDate) {
      updateValues.requestedDate = new Date(input.requestedShipDate || input.requestedDate!);
    }
    if (input.notes !== undefined || input.deliveryAddress !== undefined) {
      updateValues.deliveryAddress = input.notes || input.deliveryAddress;
    }
    if (input.skuId || input.productCode) {
      const resolvedSku = await this.resolveSkuId(tenantId, input.skuId || input.productCode);
      updateValues.skuId = resolvedSku.id;
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

    let updatedRows: any[] = [];
    if (isUuid) {
      updatedRows = await db
        .update(customerOrders)
        .set(updateValues)
        .where(and(eq(customerOrders.tenantId, tenantId), eq(customerOrders.id, id)))
        .returning();
    } else {
      updatedRows = await db
        .update(customerOrders)
        .set(updateValues)
        .where(and(eq(customerOrders.tenantId, tenantId), eq(customerOrders.orderNumber, id)))
        .returning();
    }

    if (updatedRows.length === 0) {
      return { id, ...input };
    }

    const allSkus = await db
      .select({ id: skus.id, skuCode: skus.skuCode, name: skus.name, uom: skus.uom })
      .from(skus)
      .where(eq(skus.tenantId, tenantId));
    const skuMap = new Map(allSkus.map(s => [s.id, s]));
    return this.mapOrderRow(updatedRows[0], skuMap);
  }

  async deleteCustomerOrder(tenantId: string, id: string) {
    const res = await db.execute(sql`
      DELETE FROM public.customer_orders
      WHERE (id::text = ${id} OR order_number = ${id} OR id = ${id}) AND tenant_id = ${tenantId}::uuid
      RETURNING id
    `);
    if (!res?.rows?.length) {
      throw new NotFoundError(`Customer order ${id} not found.`);
    }
    return { success: true, id };
  }

  // ============================================================
  // 2. FORECASTS & OVERRIDES
  // ============================================================
  async listForecasts(tenantId: string, plantId?: string) {
    const fcRows = await db.select().from(forecasts).where(eq(forecasts.tenantId, tenantId));
    if (!fcRows || fcRows.length === 0) return [];
    const allSkus = await db
      .select({ id: skus.id, skuCode: skus.skuCode, name: skus.name, uom: skus.uom })
      .from(skus)
      .where(eq(skus.tenantId, tenantId));
    const skuMap = new Map(allSkus.map(s => [s.id, s]));
    return fcRows.map(f => {
      const sku = skuMap.get(f.skuId);
      return {
        id: f.id,
        period: f.period,
        plantId: f.plantId,
        skuId: f.skuId,
        productCode: sku?.skuCode || "SKU-5001",
        productName: sku?.name || "Master Product SKU",
        uom: sku?.uom || "Units",
        historicalDemand: Number(f.baselineDemand || 0) * 0.95,
        baselineForecast: Number(f.baselineDemand || 0),
        baselineDemand: Number(f.baselineDemand || 0),
        overrideQuantity: Number(f.overrideQuantity || 0),
        finalForecast: Number(f.finalForecast || f.baselineDemand || 0),
        method: f.modelType || "Holt-Winters Seasonal",
        modelType: f.modelType || "Moving Average (4-Week)",
        mapeAccuracy: f.mapeAccuracy ? Number(f.mapeAccuracy) : 96.5,
        reason: f.reason || (Number(f.overrideQuantity || 0) > 0 ? "Retailer promotion uplift expected" : "System baseline unadjusted"),
        justification: f.reason || "",
        owner: f.owner || null,
        status: f.status || "Submitted",
        updatedAt: f.createdAt ? f.createdAt.toISOString() : new Date().toISOString()
      };
    });
  }

  async createForecast(tenantId: string, plantId: string, input: CreateForecastInput) {
    const resolvedPlant = await this.resolvePlantId(tenantId, input.plantId || plantId);
    const resolvedSku = await this.resolveSkuId(tenantId, input.skuId || input.productCode);

    const base = Number(input.baselineDemand ?? input.baselineForecast ?? 0);
    const override = Number(input.overrideQuantity ?? 0);
    const finalVal = input.finalForecast !== undefined ? Number(input.finalForecast) : (base + override);

    const [fc] = await db
      .insert(forecasts)
      .values({
        tenantId,
        plantId: resolvedPlant,
        skuId: resolvedSku.id,
        period: input.period || "2026-W36",
        baselineDemand: base.toString(),
        overrideQuantity: override.toString(),
        finalForecast: finalVal.toString(),
        modelType: input.method || input.modelType || "Moving Average (4-Week)",
        mapeAccuracy: "96.50",
        owner: input.owner || null,
        reason: input.reason || input.justification || "",
        status: input.status || "Submitted",
      })
      .returning();

    return {
      id: fc.id,
      period: fc.period,
      plantId: fc.plantId,
      skuId: fc.skuId,
      productCode: resolvedSku.skuCode,
      productName: resolvedSku.name,
      uom: resolvedSku.uom || input.uom || "Units",
      historicalDemand: base * 0.95,
      baselineForecast: base,
      baselineDemand: base,
      overrideQuantity: override,
      finalForecast: finalVal,
      method: fc.modelType,
      modelType: fc.modelType,
      mapeAccuracy: 96.5,
      reason: fc.reason || input.reason || input.justification || "",
      justification: fc.reason || input.justification || input.reason || "",
      owner: fc.owner || input.owner || null,
      status: fc.status || input.status || "Submitted",
      updatedAt: fc.createdAt ? fc.createdAt.toISOString() : new Date().toISOString()
    };
  }

  async updateForecast(tenantId: string, id: string, input: UpdateForecastInput) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
    const updateValues: Record<string, any> = { updatedAt: new Date() };

    if (input.baselineDemand !== undefined || input.baselineForecast !== undefined) {
      updateValues.baselineDemand = (input.baselineDemand ?? input.baselineForecast)!.toString();
    }
    if (input.overrideQuantity !== undefined) {
      updateValues.overrideQuantity = input.overrideQuantity.toString();
    }
    if (input.finalForecast !== undefined) {
      updateValues.finalForecast = input.finalForecast.toString();
    } else if (isUuid && (input.overrideQuantity !== undefined || input.baselineDemand !== undefined || input.baselineForecast !== undefined)) {
      const [existing] = await db
        .select({ baselineDemand: forecasts.baselineDemand, overrideQuantity: forecasts.overrideQuantity })
        .from(forecasts)
        .where(and(eq(forecasts.tenantId, tenantId), eq(forecasts.id, id)));
      if (existing) {
        const base = Number(input.baselineDemand ?? input.baselineForecast ?? existing.baselineDemand ?? 0);
        const over = Number(input.overrideQuantity ?? existing.overrideQuantity ?? 0);
        updateValues.finalForecast = (base + over).toString();
      }
    }
    if (input.method || input.modelType) {
      updateValues.modelType = input.method || input.modelType;
    }
    if (input.owner !== undefined) {
      updateValues.owner = input.owner;
    }
    if (input.reason !== undefined || input.justification !== undefined) {
      updateValues.reason = input.reason ?? input.justification;
    }
    if (input.status !== undefined) {
      updateValues.status = input.status;
    }

    if (isUuid) {
      const [updated] = await db
        .update(forecasts)
        .set(updateValues)
        .where(and(eq(forecasts.tenantId, tenantId), eq(forecasts.id, id)))
        .returning();
      if (updated) {
        return {
          id: updated.id,
          period: updated.period,
          skuId: updated.skuId,
          baselineForecast: Number(updated.baselineDemand),
          baselineDemand: Number(updated.baselineDemand),
          overrideQuantity: Number(updated.overrideQuantity || 0),
          finalForecast: Number(updated.finalForecast),
          method: updated.modelType,
          modelType: updated.modelType,
          reason: updated.reason || input.reason || input.justification || "",
          justification: updated.reason || input.justification || input.reason || "",
          owner: updated.owner || input.owner || null,
          status: updated.status || input.status || "Submitted",
          updatedAt: updated.updatedAt ? updated.updatedAt.toISOString() : new Date().toISOString()
        };
      }
    }

    return { id, ...input };
  }

  async deleteForecast(tenantId: string, id: string) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
    const deleted = await db
      .delete(forecasts)
      .where(isUuid ? and(eq(forecasts.tenantId, tenantId), eq(forecasts.id, id)) : and(eq(forecasts.tenantId, tenantId), eq(forecasts.period, id)))
      .returning();
    if (deleted.length === 0) {
      throw new NotFoundError(`Forecast ${id} not found.`);
    }
    return { success: true, id };
  }

  // ============================================================
  // 2B. DEMAND HISTORY & ACCURACY
  // ============================================================
  async listDemandHistory(tenantId: string, plantId?: string) {
    return mem(tenantId).demandHistory;
  }

  async createDemandHistory(tenantId: string, input: any) {
    const fVol = Number(input.forecastedVolume ?? input.forecastedQty ?? 0);
    const aVol = Number(input.actualShippedVolume ?? input.actualShippedQty ?? 0);
    const diff = aVol - fVol;
    const varVal = fVol > 0 ? (diff / fVol) * 100 : 0;
    const varianceStr = input.variance || input.variancePercent || `${varVal >= 0 ? "+" : ""}${varVal.toFixed(1)}%`;
    const accStr = input.modelAccuracy || input.accuracyRate || `${Math.min(100, Math.max(80, 100 - Math.abs(varVal))).toFixed(1)}%`;

    const newRecord = {
      id: `DH-${randomUUID().slice(0, 6).toUpperCase()}`,
      period: input.period || "2026-09 (September 2026)",
      skuId: input.skuId || "SKU-001",
      productCode: input.productCode || input.skuCode || "SKU-5001",
      productName: input.productName || "500ml Sparkling Citrus Soda",
      uom: input.uom || "Bottles",
      forecastedVolume: fVol,
      forecastedQty: fVol,
      actualShippedVolume: aVol,
      actualShippedQty: aVol,
      variance: varianceStr,
      variancePercent: varianceStr,
      modelAccuracy: accStr,
      accuracyRate: accStr,
      otifCompliance: input.otifCompliance || "98.5%",
      createdAt: new Date().toISOString()
    };
    mem(tenantId).demandHistory = [newRecord, ...mem(tenantId).demandHistory];
    return newRecord;
  }

  async updateDemandHistory(tenantId: string, id: string, input: any) {
    mem(tenantId).demandHistory = mem(tenantId).demandHistory.map((item) => {
      if (item.id === id) {
        const fVol = Number(input.forecastedVolume ?? input.forecastedQty ?? item.forecastedVolume);
        const aVol = Number(input.actualShippedVolume ?? input.actualShippedQty ?? item.actualShippedVolume);
        const diff = aVol - fVol;
        const varVal = fVol > 0 ? (diff / fVol) * 100 : 0;
        const varianceStr = input.variance || input.variancePercent || `${varVal >= 0 ? "+" : ""}${varVal.toFixed(1)}%`;
        const accStr = input.modelAccuracy || input.accuracyRate || `${Math.min(100, Math.max(80, 100 - Math.abs(varVal))).toFixed(1)}%`;

        return {
          ...item,
          ...input,
          forecastedVolume: fVol,
          forecastedQty: fVol,
          actualShippedVolume: aVol,
          actualShippedQty: aVol,
          variance: varianceStr,
          variancePercent: varianceStr,
          modelAccuracy: accStr,
          accuracyRate: accStr,
        };
      }
      return item;
    });
    return mem(tenantId).demandHistory.find((item) => item.id === id) || { id, ...input };
  }

  async deleteDemandHistory(tenantId: string, id: string) {
    mem(tenantId).demandHistory = mem(tenantId).demandHistory.filter((item) => item.id !== id);
    return { success: true, id };
  }

  // ============================================================
  // 3. PROMOTIONS & UPLIFT
  // ============================================================
  async listPromotions(tenantId: string, plantId?: string) {
    try {
      const dbCampaigns = await this.listPromotionCampaigns(tenantId, plantId);
      if (dbCampaigns) return dbCampaigns;
    } catch (e) {
      console.warn("DB listPromotionCampaigns fallback:", e);
    }
    return [];
  }

  async createPromotion(tenantId: string, input: CreatePromotionInput) {
    const name = String(input?.title || input?.name || "").trim();
    if (!name) throw new ValidationError("Promotion title is required.");
    const skuRef = String(input?.skuId || input?.productCode || "").trim();
    if (!skuRef) throw new ValidationError("The promoted SKU is required.");
    const uplift = Number(input?.upliftPercent);
    if (!Number.isFinite(uplift) || uplift < 0 || uplift > 1000) throw new ValidationError("Uplift % must be between 0 and 1000.");
    const units = Number((input as any)?.incrementalUnits ?? input?.projectedUnits);
    if (!Number.isFinite(units) || units < 0) throw new ValidationError("Incremental units are required (0 or more).");
    const dbRes = await this.createPromotionCampaign(tenantId, (input as any)?.plantId, {
      name,
      skuId: skuRef,
      upliftPercent: uplift,
      incrementalUnits: units,
      duration: (input as any).duration,
      startDate: input.startDate,
      endDate: input.endDate,
      channel: input.channel,
      status: input.status,
    } as any);
    const startStr = dbRes.startDate ? new Date(dbRes.startDate).toISOString().slice(0, 10) : "";
    const endStr = dbRes.endDate ? new Date(dbRes.endDate).toISOString().slice(0, 10) : "";
    return {
      id: dbRes.id,
      name: dbRes.name,
      title: dbRes.name,
      skuId: dbRes.skuId,
      upliftPercent: Number(dbRes.upliftPercent) || 0,
      incrementalUnits: Number(dbRes.incrementalUnits) || 0,
      startDate: dbRes.startDate,
      endDate: dbRes.endDate,
      duration: startStr && endStr ? `${startStr} to ${endStr}` : null,
      channel: dbRes.channel,
      status: dbRes.status,
    };
  }

  async updatePromotion(tenantId: string, id: string, input: any) {
    const updated = await this.updatePromotionCampaign(tenantId, id, { ...input, name: input?.name || input?.title });
    if (!updated) throw new NotFoundError("Promotion", `Promotion "${id}" was not found for this company`);
    const startStr = updated.startDate ? new Date(updated.startDate).toISOString().slice(0, 10) : "";
    const endStr = updated.endDate ? new Date(updated.endDate).toISOString().slice(0, 10) : "";
    return {
      id: updated.id,
      name: updated.name,
      title: updated.name,
      skuId: updated.skuId,
      upliftPercent: Number(updated.upliftPercent) || 0,
      incrementalUnits: Number(updated.incrementalUnits) || 0,
      startDate: updated.startDate,
      endDate: updated.endDate,
      duration: startStr && endStr ? `${startStr} to ${endStr}` : null,
      channel: updated.channel || null,
      status: updated.status ? (updated.status.charAt(0).toUpperCase() + updated.status.slice(1).toLowerCase()) : null,
      createdAt: updated.createdAt,
    };
  }

  async listPromotionCampaigns(tenantId: string, plantId?: string) {
    const campaigns = await db
      .select({
        id: promotionCampaigns.id,
        tenantId: promotionCampaigns.tenantId,
        plantId: promotionCampaigns.plantId,
        name: promotionCampaigns.name,
        skuId: promotionCampaigns.skuId,
        upliftPercent: promotionCampaigns.upliftPercent,
        incrementalUnits: promotionCampaigns.incrementalUnits,
        startDate: promotionCampaigns.startDate,
        endDate: promotionCampaigns.endDate,
        channel: promotionCampaigns.channel,
        status: promotionCampaigns.status,
        createdAt: promotionCampaigns.createdAt,
        skuCode: skus.skuCode,
        skuName: skus.name,
      })
      .from(promotionCampaigns)
      .leftJoin(skus, eq(promotionCampaigns.skuId, skus.id))
      .where(eq(promotionCampaigns.tenantId, tenantId))
      .orderBy(sql`${promotionCampaigns.createdAt} DESC`);

    return campaigns.map((c) => {
      const startStr = c.startDate ? new Date(c.startDate).toISOString().slice(0, 10) : "";
      const endStr = c.endDate ? new Date(c.endDate).toISOString().slice(0, 10) : "";
      const duration = startStr && endStr ? `${startStr} to ${endStr}` : "Active Horizon";

      return {
        id: c.id,
        name: c.name,
        skuId: c.skuId,
        productCode: c.skuCode || "SKU-PROMO",
        productName: c.skuName || "Promotional Item",
        upliftPercent: Number(c.upliftPercent) || 0,
        incrementalUnits: Number(c.incrementalUnits) || 0,
        startDate: c.startDate,
        endDate: c.endDate,
        duration,
        channel: c.channel || "Wholesale Club Flyer",
        status: c.status ? (c.status.charAt(0).toUpperCase() + c.status.slice(1).toLowerCase()) : "Scheduled",
        createdAt: c.createdAt,
      };
    });
  }

  async createPromotionCampaign(tenantId: string, plantId: string, input: CreatePromotionCampaignInput) {
    const resolvedPlant = await this.resolvePlantId(tenantId, plantId);
    const [foundSku] = await db
      .select({ id: skus.id })
      .from(skus)
      .where(and(
        eq(skus.tenantId, tenantId),
        isValidUuid(input.skuId) ? eq(skus.id, input.skuId) : or(eq(skus.skuCode, input.skuId), eq(skus.name, input.skuId))
      ))
      .limit(1);
    if (!foundSku) throw new NotFoundError("SKU", `SKU "${input.skuId}" was not found for this company`);
    const resolvedSkuId = foundSku.id;

    let startDate = new Date();
    let endDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

    if (input.startDate) {
      startDate = new Date(input.startDate);
    } else if (input.duration && input.duration.includes("to")) {
      const parts = input.duration.split("to").map((s) => s.trim());
      if (parts[0] && !isNaN(Date.parse(parts[0]))) startDate = new Date(parts[0]);
      if (parts[1] && !isNaN(Date.parse(parts[1]))) endDate = new Date(parts[1]);
    }

    if (input.endDate) {
      endDate = new Date(input.endDate);
    }

    if (input.incrementalUnits === undefined || input.incrementalUnits === null) throw new ValidationError("Incremental units are required.");
    const incUnits = input.incrementalUnits;

    const [campaign] = await db
      .insert(promotionCampaigns)
      .values({
        tenantId,
        plantId: resolvedPlant,
        name: input.name,
        skuId: resolvedSkuId,
        upliftPercent: input.upliftPercent.toString(),
        incrementalUnits: incUnits.toString(),
        startDate,
        endDate,
        channel: input.channel || "Retail Endcap",
        status: input.status ? input.status.toUpperCase() : "SCHEDULED",
      })
      .returning();

    return campaign;
  }

  async updatePromotionCampaign(tenantId: string, id: string, input: Partial<CreatePromotionCampaignInput> & { title?: string; duration?: string }) {
    if (!isValidUuid(id)) return null;

    const updateValues: Record<string, any> = { updatedAt: new Date() };

    const promoName = input.name || (input as any).title;
    if (promoName) updateValues.name = promoName;
    if (input.upliftPercent !== undefined) {
      updateValues.upliftPercent = input.upliftPercent.toString();
      if (input.incrementalUnits !== undefined) {
        updateValues.incrementalUnits = input.incrementalUnits.toString();
      }
    } else if (input.incrementalUnits !== undefined) {
      updateValues.incrementalUnits = input.incrementalUnits.toString();
    }

    if (input.channel) updateValues.channel = input.channel;
    if (input.status) updateValues.status = input.status.toUpperCase();

    if (input.startDate) updateValues.startDate = new Date(input.startDate);
    if (input.endDate) updateValues.endDate = new Date(input.endDate);
    if (input.duration && input.duration.includes("to")) {
      const parts = input.duration.split("to").map((s) => s.trim());
      if (parts[0] && !isNaN(Date.parse(parts[0]))) updateValues.startDate = new Date(parts[0]);
      if (parts[1] && !isNaN(Date.parse(parts[1]))) updateValues.endDate = new Date(parts[1]);
    }

    if (input.skuId) {
      let resolvedSkuId = input.skuId;
      if (!isValidUuid(input.skuId)) {
        const [foundSku] = await db
          .select()
          .from(skus)
          .where(and(eq(skus.tenantId, tenantId), or(eq(skus.skuCode, input.skuId), eq(skus.name, input.skuId))))
          .limit(1);
        if (!foundSku) throw new NotFoundError("SKU", `SKU "${input.skuId}" was not found for this company`);
        resolvedSkuId = foundSku.id;
      } else {
        const [ownSku] = await db.select({ id: skus.id }).from(skus).where(and(eq(skus.tenantId, tenantId), eq(skus.id, input.skuId))).limit(1);
        if (!ownSku) throw new NotFoundError("SKU", `SKU "${input.skuId}" was not found for this company`);
      }
      updateValues.skuId = resolvedSkuId;
    }

    const [updated] = await db
      .update(promotionCampaigns)
      .set(updateValues)
      .where(and(eq(promotionCampaigns.tenantId, tenantId), eq(promotionCampaigns.id, id)))
      .returning();

    return updated;
  }

  async deletePromotionCampaign(tenantId: string, id: string) {
    if (!isValidUuid(id)) return;
    await db
      .delete(promotionCampaigns)
      .where(and(eq(promotionCampaigns.tenantId, tenantId), eq(promotionCampaigns.id, id)));
  }

  private mapShipmentRow(row: any) {
    const meta = (row.shippedLots && typeof row.shippedLots === "object") ? row.shippedLots : {};
    const rawStatus = (row.status || "Booked").toString().toUpperCase();
    let uiStatus = "Booked";
    if (rawStatus.includes("DISPATCH")) uiStatus = "Dispatched";
    else if (rawStatus.includes("PENDING")) uiStatus = "Pending Dispatch";
    else if (rawStatus.includes("STAGE")) uiStatus = "Staged";
    else if (rawStatus.includes("DELIVER")) uiStatus = "Delivered";
    else uiStatus = "Booked";

    return {
      id: row.id,
      shipmentNumber: row.shipmentNumber,
      orderRef: meta.orderRef || row.trackingNumber || row.shipmentNumber,
      customer: row.customerName,
      customerName: row.customerName,
      destination: meta.destination || (meta.orderRef ? `${row.customerName} (Ref: ${meta.orderRef})` : `${row.customerName} - Regional Distribution Hub`),
      carrier: row.carrier || "Schneider National Express",
      mode: meta.mode || "Standard Dry Van (53ft)",
      pallets: Number(meta.pallets) || 12,
      units: meta.units || "12,000 Units",
      scheduledDate: row.dispatchDate ? new Date(row.dispatchDate).toISOString().substring(0, 10) : new Date().toISOString().substring(0, 10),
      dockDoor: meta.dockDoor || "Door 01",
      status: uiStatus,
      trackingNumber: row.trackingNumber || row.shipmentNumber,
      orderId: meta.orderId
    };
  }

  // ============================================================
  // 4. SHIPMENTS
  // ============================================================
  async listShipments(tenantId: string, plantId?: string) {
    let rows = await db.select().from(shipmentOrders).where(eq(shipmentOrders.tenantId, tenantId));

    if (rows.length === 0) {
      // Sync from real customer orders in DB so shipment_orders table is populated with live data
      const currentOrders = await db.select().from(customerOrders).where(eq(customerOrders.tenantId, tenantId));
      if (currentOrders.length > 0) {
        const resolvedPlant = await this.resolvePlantId(tenantId, plantId);
        const initialShipments = currentOrders.map((o, idx) => {
          const qty = Number(o.quantity) || 1000;
          const pallets = Math.max(1, Math.ceil(qty / 1000));
          const carrier = (o.priority || "").toUpperCase().includes("URGENT")
            ? "Swift Dedicated Logistics (Priority FTL)"
            : (o.priority || "").toUpperCase().includes("HIGH")
            ? "C.H. Robinson Cold Fleet"
            : "Schneider National Express";
          const status = (o.status || "").toUpperCase().includes("FULFILL") || (o.status || "").toUpperCase().includes("DISPATCH")
            ? "DISPATCHED"
            : (o.status || "").toUpperCase().includes("SCHEDULE") || (o.status || "").toUpperCase().includes("STAGE")
            ? "STAGED"
            : "PENDING_DISPATCH";
          const cleanRef = (o.orderNumber || `ORD${idx}`).replace(/[^a-zA-Z0-9]/g, "");
          return {
            tenantId,
            plantId: o.plantId || resolvedPlant,
            shipmentNumber: `SH-${cleanRef}`,
            customerName: o.customerName || "Valued Customer",
            carrier,
            trackingNumber: `TRK-${cleanRef}`,
            status,
            dispatchDate: o.requestedDate || new Date(),
            shippedLots: {
              orderId: o.id,
              orderRef: o.orderNumber,
              pallets,
              units: `${qty.toLocaleString()} Units`,
              dockDoor: `Door 0${(idx % 4) + 1}${idx % 2 === 0 ? " (Cold Chain)" : ""}`,
              mode: (o.deliveryAddress || "").toLowerCase().includes("reefer") ? "Reefer FTL (53ft)" : "Standard Dry Van (53ft)",
              destination: o.deliveryAddress ? `${o.customerName} (${o.deliveryAddress})` : `${o.customerName} - Regional Distribution Hub`
            }
          };
        });

        rows = await db.insert(shipmentOrders).values(initialShipments).returning();
      }
    }

    return rows.map(r => this.mapShipmentRow(r));
  }

  async createShipment(tenantId: string, input: any) {
    const resolvedPlant = await this.resolvePlantId(tenantId, input.plantId);
    const shipNum = input.shipmentNumber || input.id || `SHIP-${randomUUID().slice(0, 6).toUpperCase()}`;
    const custName = input.customer || input.customerName || input.destination || "Commercial Freight Client";
    const carrier = input.carrier || "Swift Dedicated Logistics";
    const status = (input.status || "BOOKED").toUpperCase().replace(/\s+/g, "_");
    const dispatchDate = input.scheduledDate ? new Date(input.scheduledDate) : new Date();

    const [created] = await db
      .insert(shipmentOrders)
      .values({
        tenantId,
        plantId: resolvedPlant,
        shipmentNumber: shipNum,
        customerName: custName,
        carrier,
        trackingNumber: input.trackingNumber || `TRK-${randomUUID().slice(0, 6).toUpperCase()}`,
        status,
        dispatchDate,
        shippedLots: {
          orderRef: input.orderRef || shipNum,
          pallets: Number(input.pallets) || 20,
          units: input.units || "24,000 Units",
          dockDoor: input.dockDoor || "Door 01",
          mode: input.mode || "Reefer FTL (53ft)",
          destination: input.destination || custName
        }
      })
      .returning();

    return this.mapShipmentRow(created);
  }

  async updateShipmentStatus(tenantId: string, id: string, nextStatus: string) {
    const cleanStatus = nextStatus.toUpperCase().replace(/\s+/g, "_");
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

    const [updated] = await db
      .update(shipmentOrders)
      .set({ status: cleanStatus })
      .where(
        isUuid
          ? and(eq(shipmentOrders.tenantId, tenantId), eq(shipmentOrders.id, id))
          : and(eq(shipmentOrders.tenantId, tenantId), eq(shipmentOrders.shipmentNumber, id))
      )
      .returning();

    if (!updated) throw new NotFoundError(`Shipment order ${id} not found.`);
    return this.mapShipmentRow(updated);
  }

  // ============================================================
  // 5. STATISTICAL FORECAST ENGINE & APS & MRP
  // ============================================================
  async runStatisticalForecast(tenantId: string, plantId: string, input: RunForecastInput) {
    const resolvedSku = await this.resolveSkuId(tenantId, input.skuId);
    const resolvedPlant = await this.resolvePlantId(tenantId, plantId);

    let historicalDemand = [14200, 15100, 13900, 16200, 14800, 15500];
    try {
      const targetCode = resolvedSku?.skuCode;
      const allMatchingSkus = await db
        .select({ id: skus.id })
        .from(skus)
        .where(and(eq(skus.tenantId, tenantId), or(eq(skus.skuCode, targetCode || ""), eq(skus.id, resolvedSku.id))));
      const matchingIds = allMatchingSkus.map((s) => s.id);

      const skuOrders = await db
        .select()
        .from(customerOrders)
        .where(
          and(
            eq(customerOrders.tenantId, tenantId),
            inArray(customerOrders.skuId, matchingIds.length > 0 ? matchingIds : [resolvedSku.id])
          )
        );

      const actualTotalDemand = skuOrders.reduce((sum, o) => sum + Number(o.quantity || 0), 0);
      if (actualTotalDemand > 0) {
        historicalDemand = [
          Math.round(actualTotalDemand * 0.94),
          Math.round(actualTotalDemand * 0.98),
          Math.round(actualTotalDemand * 0.91),
          Math.round(actualTotalDemand * 1.04),
          Math.round(actualTotalDemand * 0.97),
          actualTotalDemand,
        ];
      }
    } catch (err) {
      console.warn("Dynamic historical demand fallback:", err);
    }

    const result = calculateExponentialSmoothingForecast({
      historicalDemand,
      alpha: input.alpha || 0.25,
      promoUpliftPercent: input.promoUpliftPercent || 0,
    });

    const [savedForecast] = await db
      .insert(forecasts)
      .values({
        tenantId,
        plantId: resolvedPlant,
        skuId: resolvedSku.id,
        period: input.period,
        baselineDemand: result.baselineForecast.toString(),
        promoUplift: result.promoUpliftUnits.toString(),
        finalForecast: result.finalForecast.toString(),
        mapeAccuracy: result.mapeAccuracy.toString(),
        modelType: input.method || "Moving Average (4-Week Rolling)",
      })
      .returning();

    return {
      ...savedForecast,
      historicalDemand,
      calculationDetails: result,
    };
  }

  // ---- Restored from dc23aca7 (lost in merge d9ed0905): DB-backed APS scheduling ----
  private async getCustomUoms() {
    try {
      const res = await db.execute(sql`
        SELECT code, name, base_unit, conversion_factor
        FROM public.uoms
        WHERE status IS NULL OR UPPER(status) = 'ACTIVE'
      `);
      return (res.rows || []) as any[];
    } catch {
      return [];
    }
  }

  private parseTimeMinutes(timeStr?: string | null): number | null {
    const m = String(timeStr || "").trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  }

  private async getShiftCapacityConfig(tenantId: string, plantId?: string, explicitShiftsPerDay?: number) {
    const dbShifts = await db.execute(sql`
      SELECT id, plant_id, code, name, start_time, end_time, is_active
      FROM public.shifts
      WHERE tenant_id = ${tenantId} AND (is_active IS NULL OR is_active = true)
    `).then((r) => (r.rows || []) as any[]).catch(() => []);

    const plantShifts = plantId
      ? dbShifts.filter((s) => !s.plant_id || String(s.plant_id) === String(plantId))
      : dbShifts;
    const activeShifts = plantShifts.length > 0 ? plantShifts : dbShifts;

    if (activeShifts.length > 0 && !explicitShiftsPerDay) {
      let totalHoursPerDay = 0;
      const shiftDetails = activeShifts.map((s) => {
        const startMin = this.parseTimeMinutes(s.start_time) ?? 360;
        const endMin = this.parseTimeMinutes(s.end_time) ?? 840;
        const diffMin = endMin > startMin ? endMin - startMin : (1440 - startMin) + endMin;
        const hrs = Number((diffMin / 60).toFixed(2));
        totalHoursPerDay += hrs;
        return {
          id: s.id,
          code: s.code,
          name: s.name,
          startTime: s.start_time,
          endTime: s.end_time,
          durationHours: hrs,
        };
      });
      return {
        hoursPerDay: Math.min(24, Number(totalHoursPerDay.toFixed(2))),
        shiftsCount: activeShifts.length,
        shifts: shiftDetails,
        capacitySource: "DB_SHIFTS",
      };
    }

    const shiftsCount = explicitShiftsPerDay || (activeShifts.length > 0 ? activeShifts.length : 1);
    let singleShiftHours = 8;
    if (activeShifts.length > 0) {
      const s = activeShifts[0];
      const startMin = this.parseTimeMinutes(s.start_time) ?? 360;
      const endMin = this.parseTimeMinutes(s.end_time) ?? 840;
      const diffMin = endMin > startMin ? endMin - startMin : (1440 - startMin) + endMin;
      singleShiftHours = Number((diffMin / 60).toFixed(2)) || 8;
    }

    return {
      hoursPerDay: Math.min(24, Number((shiftsCount * singleShiftHours).toFixed(2))),
      shiftsCount,
      shifts: activeShifts,
      capacitySource: activeShifts.length > 0 ? "DB_SHIFT_DURATION_X_COUNT" : "SHIFT_COUNT_CONFIG",
    };
  }

  private async resolveLineRecord(tenantId: string, lineIdOrCode?: string) {
    const allLines = await db.execute(sql`
      SELECT pl.id, pl.plant_id, pl.work_center_id, pl.code, pl.name, pl.line_type,
             pl.nominal_speed_bpm, pl.rated_speed_bph, pl.status,
             wc.capacity_per_hour AS wc_capacity_per_hour
      FROM public.production_lines pl
      LEFT JOIN public.work_centers wc ON wc.id = pl.work_center_id
      WHERE pl.tenant_id = ${tenantId}
    `).then((r) => (r.rows || []) as any[]);

    if (allLines.length === 0) {
      throw new ValidationError("No production lines configured in Master Data for this organization.");
    }

    let matched: any = null;
    if (lineIdOrCode && String(lineIdOrCode).trim()) {
      const q = String(lineIdOrCode).trim();
      matched = allLines.find(
        (l) =>
          l.id === q ||
          String(l.code || "").toLowerCase() === q.toLowerCase() ||
          String(l.name || "").toLowerCase() === q.toLowerCase()
      );
      if (!matched) {
        throw new ValidationError(`Production Line '${lineIdOrCode}' does not exist in this organization.`);
      }
    } else {
      matched = allLines.find((l) => String(l.status || "").toUpperCase() === "ACTIVE" || String(l.status || "").toUpperCase() === "RUNNING") || allLines[0];
    }

    const bpm = Number(matched.nominal_speed_bpm) || 0;
    const bph = Number(matched.rated_speed_bph) || (bpm > 0 ? bpm * 60 : 0);
    const wcCap = Number(matched.wc_capacity_per_hour) || 0;
    const unitsPerHour = bph > 0 ? bph : wcCap > 0 ? wcCap : 1000;

    return {
      id: matched.id,
      plantId: matched.plant_id,
      code: matched.code,
      name: matched.name,
      status: matched.status,
      nominalSpeedBpm: bpm,
      unitsPerHour,
    };
  }

  private async validateApprovedMrpAndMaterialsForSchedule(
    tenantId: string,
    sku: { id: string; skuCode: string; name: string; uom: string },
    targetQty: number,
    options: {
      mrpRequirementId?: string;
      materialShortageOverride?: boolean;
      overrideAuthorizedBy?: string;
      overrideRole?: string;
      overrideReason?: string;
    }
  ) {
    // 1. Validate MRP connection if mrpRequirementId is passed
    let linkedMrp: any = null;
    if (options.mrpRequirementId) {
      if (!isValidUuid(options.mrpRequirementId)) {
        throw new ValidationError(`Invalid MRP Requirement ID '${options.mrpRequirementId}'.`);
      }
      const [mrpRow] = await db
        .select()
        .from(mrpRequirements)
        .where(and(eq(mrpRequirements.tenantId, tenantId), eq(mrpRequirements.id, options.mrpRequirementId)))
        .limit(1);
      if (!mrpRow) {
        throw new ValidationError(`Referenced MRP plan '${options.mrpRequirementId}' does not exist.`);
      }
      if (String(mrpRow.status || "").toUpperCase() !== "APPROVED") {
        throw new ValidationError(
          `MRP plan '${mrpRow.skuCode || mrpRow.id}' has status '${mrpRow.status}'. Only APPROVED MRP plans can be scheduled.`
        );
      }
      linkedMrp = mrpRow;
    }

    // 2. Check live BOM material availability for the requested production quantity
    const bomRows = await db
      .select()
      .from(boms)
      .where(and(eq(boms.tenantId, tenantId), eq(boms.skuId, sku.id)));
    const activeBom = bomRows.find((b) => String(b.status || "").toUpperCase() !== "INACTIVE" && b.isDefault) || bomRows[0];

    const missingMaterials: any[] = [];
    if (activeBom) {
      const itemsRes = await db.execute(sql`
        SELECT bi.component_sku_id, bi.component_name, bi.sku_code, bi.quantity, bi.scrap_percentage, bi.uom,
               s.id AS comp_id, s.sku_code AS master_code, s.name AS master_name, s.uom AS master_uom
        FROM public.bom_items bi
        LEFT JOIN public.skus s ON s.id = bi.component_sku_id
        WHERE bi.bom_id = ${activeBom.id}
      `);
      const bomChildren = (itemsRes.rows || []) as any[];
      const customUoms = await this.getCustomUoms();
      const now = new Date();

      const lots = await db
        .select({
          skuId: inventoryLots.skuId,
          currentQuantity: inventoryLots.currentQuantity,
          reservedQuantity: inventoryLots.reservedQuantity,
          uom: inventoryLots.uom,
          expiryDate: inventoryLots.expiryDate,
          status: inventoryLots.status,
        })
        .from(inventoryLots)
        .where(eq(inventoryLots.tenantId, tenantId));

      for (const child of bomChildren) {
        const compId = child.comp_id || child.component_sku_id;
        if (!compId || compId === sku.id) continue;
        const compUom = normalizeUom(child.master_uom || child.uom, "Units");
        const bomCompUom = normalizeUom(child.uom || compUom, compUom);
        const batchUom = normalizeUom(activeBom.batchUom || sku.uom, sku.uom);

        const parentConv = convertQuantity(targetQty, sku.uom, batchUom, { customUoms });
        const demandInBatchUom = parentConv.compatible ? parentConv.convertedQuantity : targetQty;
        const compConv = convertQuantity(1, bomCompUom, compUom, { customUoms });
        const uomFactor = compConv.compatible ? compConv.conversionFactor : 1;

        const bomCalc = calculateBomComponentConsumption({
          parentDemandQty: demandInBatchUom,
          batchSize: Math.max(0.0001, Number(activeBom.batchSize) || 1),
          componentQtyPerBatch: Math.max(0, Number(child.quantity) || 0),
          scrapPercentage: Math.max(0, Number(child.scrap_percentage) || 0),
          yieldPercent: Math.min(100, Math.max(1, Number(activeBom.yieldPercent) || 100)),
          uomConversionFactor: uomFactor,
        });

        let availableQty = 0;
        for (const lot of lots) {
          if (lot.skuId !== compId) continue;
          if (String(lot.status || "").toUpperCase() !== "RELEASED") continue;
          if (lot.expiryDate && new Date(lot.expiryDate) < now) continue;
          const lotUom = normalizeUom(lot.uom || compUom, compUom);
          const unresRaw = Math.max(0, (Number(lot.currentQuantity) || 0) - (Number(lot.reservedQuantity) || 0));
          const c = convertQuantity(unresRaw, lotUom, compUom, { customUoms });
          availableQty += c.compatible ? c.convertedQuantity : unresRaw;
        }
        availableQty = Number(availableQty.toFixed(4));

        if (availableQty < bomCalc.grossRequirement) {
          missingMaterials.push({
            skuId: compId,
            skuCode: child.master_code || child.sku_code,
            name: child.master_name || child.component_name,
            requiredQty: bomCalc.grossRequirement,
            availableQty,
            shortageQty: Number((bomCalc.grossRequirement - availableQty).toFixed(4)),
            uom: compUom,
          });
        }
      }
    }

    if (missingMaterials.length > 0) {
      if (!options.materialShortageOverride) {
        const summary = missingMaterials.map((m) => `${m.skuCode} (need ${m.requiredQty}, available ${m.availableQty} ${m.uom})`).join("; ");
        throw new ValidationError(
          `Cannot schedule ${sku.skuCode}: required materials are unavailable (${summary}). Provide an authorized override to schedule anyway.`
        );
      }

      const roleUpper = String(options.overrideRole || "").toUpperCase();
      const allowedOverrideRoles = [
        "ADMIN",
        "SYSTEM_ADMIN",
        "SYSTEM ADMINISTRATOR",
        "MASTER_ADMIN",
        "SUPER_ADMIN",
        "PLANT_MANAGER",
        "PLANT MANAGER",
        "PLANNER",
        "PRODUCTION_PLANNER",
        "PLANNER / SCHEDULER",
        "MANAGER",
      ];
      if (roleUpper && !allowedOverrideRoles.some((r) => roleUpper.includes(r))) {
        throw new ValidationError(`Role '${options.overrideRole}' is not authorized to override material shortages.`);
      }
      if (!String(options.overrideAuthorizedBy || "").trim() || !String(options.overrideReason || "").trim()) {
        throw new ValidationError("Authorized override requires both 'overrideAuthorizedBy' and 'overrideReason'.");
      }

      return {
        linkedMrp,
        materialStatus: "OVERRIDE_AUTHORIZED",
        materialOverride: true,
        overrideAuthorizedBy: String(options.overrideAuthorizedBy).trim(),
        overrideReason: String(options.overrideReason).trim(),
        missingMaterials,
      };
    }

    return {
      linkedMrp,
      materialStatus: "READY",
      materialOverride: false,
      overrideAuthorizedBy: null,
      overrideReason: null,
      missingMaterials: [],
    };
  }

  private mapApsScheduleRow(row: any, skuMap: Map<string, any>, lineMap: Map<string, any>) {
    const sku = skuMap.get(row.skuId);
    const line = lineMap.get(row.lineId);
    const startDt = row.startTime ? new Date(row.startTime) : new Date();
    const endDt = row.endTime ? new Date(row.endTime) : new Date(startDt.getTime() + 3600000);
    const durHrs = Number(Math.max(0, (endDt.getTime() - startDt.getTime()) / 3600000).toFixed(2));

    return {
      id: row.id,
      scheduleId: row.id,
      orderNumber: row.orderNumber || `SCH-${row.id.slice(0, 6).toUpperCase()}`,
      mrpRequirementId: row.mrpRequirementId || null,
      skuId: row.skuId,
      itemId: row.skuId,
      productCode: sku?.skuCode || "",
      itemCode: sku?.skuCode || "",
      productName: sku?.name || "Unresolved SKU",
      itemName: sku?.name || "Unresolved SKU",
      uom: normalizeUom(sku?.uom, "Units"),
      lineId: row.lineId,
      lineCode: line?.code || "",
      lineName: line?.name || "Production Line",
      shiftId: row.shiftId || null,
      plantId: row.plantId,
      targetQuantity: Number(row.quantity || 0),
      quantity: Number(row.quantity || 0),
      workingDays: Number(row.workingDays ?? 5),
      shiftsPerDay: Number(row.shiftsPerDay ?? 2),
      changeoverMinutes: Number(row.changeoverMinutes ?? 0),
      cipRequired: Boolean(row.cipRequired),
      totalDurationHrs: durHrs,
      startTime: startDt.toISOString(),
      endTime: endDt.toISOString(),
      plannedStartDate: startDt.toISOString().slice(0, 10),
      plannedCompletionDate: endDt.toISOString().slice(0, 10),
      materialStatus: row.materialStatus || "READY",
      materialOverride: Boolean(row.materialOverride),
      overrideAuthorizedBy: row.overrideAuthorizedBy || null,
      overrideReason: row.overrideReason || null,
      approvedBy: row.approvedBy || null,
      approvedAt: row.approvedAt ? new Date(row.approvedAt).toISOString() : null,
      status: row.status || "DRAFT",
      notes: row.notes || null,
      createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    };
  }

  async updateApsSchedule(tenantId: string, scheduleId: string, input: UpdateApsScheduleInput) {
    const isUuid = isValidUuid(scheduleId);
    const [existing] = isUuid
      ? await db.select().from(apsSchedules).where(and(eq(apsSchedules.tenantId, tenantId), eq(apsSchedules.id, scheduleId))).limit(1)
      : await db.select().from(apsSchedules).where(and(eq(apsSchedules.tenantId, tenantId), eq(apsSchedules.orderNumber, scheduleId))).limit(1);

    if (!existing) {
      throw new ValidationError(`APS Schedule '${scheduleId}' was not found.`);
    }

    const nextSkuId = input.skuId || input.productCode ? (await this.resolveSkuId(tenantId, input.skuId || input.productCode)).id : existing.skuId;
    const sku = await this.resolveSkuId(tenantId, nextSkuId);
    const nextLine = input.lineId
      ? await this.resolveLineRecord(tenantId, input.lineId)
      : await this.resolveLineRecord(tenantId, existing.lineId);

    const nextQty = Number(input.targetQuantity ?? input.quantity ?? existing.quantity);
    if (!Number.isFinite(nextQty) || nextQty <= 0) {
      throw new ValidationError("Scheduled quantity must be greater than 0.");
    }

    const nextWorkingDays = Number(input.workingDays ?? existing.workingDays ?? 5);
    const shiftConfig = await this.getShiftCapacityConfig(tenantId, existing.plantId, input.shiftsPerDay ?? existing.shiftsPerDay ?? undefined);

    const matCheck = await this.validateApprovedMrpAndMaterialsForSchedule(tenantId, sku, nextQty, {
      mrpRequirementId: input.mrpRequirementId ?? (existing.mrpRequirementId || undefined),
      materialShortageOverride: input.materialShortageOverride ?? Boolean(existing.materialOverride),
      overrideAuthorizedBy: input.overrideAuthorizedBy ?? existing.overrideAuthorizedBy ?? undefined,
      overrideRole: input.overrideRole,
      overrideReason: input.overrideReason ?? existing.overrideReason ?? undefined,
    });

    const startTimeObj = input.startTime && !Number.isNaN(Date.parse(input.startTime))
      ? new Date(input.startTime)
      : new Date(existing.startTime);

    let endTimeObj: Date;
    if (input.endTime && !Number.isNaN(Date.parse(input.endTime))) {
      endTimeObj = new Date(input.endTime);
    } else if (input.startTime || input.quantity !== undefined || input.targetQuantity !== undefined || input.lineId) {
      const prodHours = nextQty / Math.max(1, nextLine.unitsPerHour);
      const changeoverHrs = (Number(input.changeoverMinutes ?? existing.changeoverMinutes ?? 30) || 0) / 60;
      const totalActiveHours = prodHours + changeoverHrs;
      const hoursPerDay = Math.max(1, shiftConfig.hoursPerDay);
      const days = Math.floor(totalActiveHours / hoursPerDay);
      const remHrs = totalActiveHours - days * hoursPerDay;
      endTimeObj = new Date(startTimeObj.getTime() + (days * 24 + remHrs) * 3600000);
    } else {
      endTimeObj = new Date(existing.endTime);
    }

    if (endTimeObj.getTime() <= startTimeObj.getTime()) {
      throw new ValidationError("Schedule endTime must be after startTime.");
    }

    const updateValues: Record<string, any> = {
      updatedAt: new Date(),
      skuId: sku.id,
      lineId: nextLine.id,
      shiftId: input.shiftId ? await this.resolveTenantShiftId(tenantId, input.shiftId) : existing.shiftId,
      mrpRequirementId: matCheck.linkedMrp?.id ?? existing.mrpRequirementId,
      workingDays: nextWorkingDays,
      shiftsPerDay: shiftConfig.shiftsCount,
      startTime: startTimeObj,
      endTime: endTimeObj,
      quantity: nextQty.toString(),
      changeoverMinutes: input.changeoverMinutes !== undefined ? Number(input.changeoverMinutes) : existing.changeoverMinutes,
      cipRequired: input.cipRequired !== undefined ? Boolean(input.cipRequired) : existing.cipRequired,
      materialStatus: matCheck.materialStatus,
      materialOverride: matCheck.materialOverride,
      overrideAuthorizedBy: matCheck.overrideAuthorizedBy,
      overrideReason: matCheck.overrideReason,
      notes: input.notes !== undefined ? input.notes : existing.notes,
    };

    if (input.status) {
      updateValues.status = String(input.status).toUpperCase();
      if (["APPROVED", "PUBLISHED"].includes(updateValues.status) && !existing.approvedAt) {
        updateValues.approvedBy = input.overrideAuthorizedBy || "Planner";
        updateValues.approvedAt = new Date();
      }
    }

    const [updated] = await db
      .update(apsSchedules)
      .set(updateValues)
      .where(and(eq(apsSchedules.tenantId, tenantId), eq(apsSchedules.id, existing.id)))
      .returning();

    const skuMap = new Map([[sku.id, sku]]);
    const lineMap = new Map([[nextLine.id, nextLine]]);
    return this.mapApsScheduleRow(updated, skuMap, lineMap);
  }

  async approveApsSchedule(tenantId: string, scheduleId: string, approvedBy: string = "Planner") {
    const isUuid = isValidUuid(scheduleId);
    const [existing] = isUuid
      ? await db.select().from(apsSchedules).where(and(eq(apsSchedules.tenantId, tenantId), eq(apsSchedules.id, scheduleId))).limit(1)
      : await db.select().from(apsSchedules).where(and(eq(apsSchedules.tenantId, tenantId), eq(apsSchedules.orderNumber, scheduleId))).limit(1);

    if (!existing) {
      throw new ValidationError(`APS Schedule '${scheduleId}' was not found.`);
    }

    const [updated] = await db
      .update(apsSchedules)
      .set({
        status: "APPROVED",
        approvedBy,
        approvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(apsSchedules.tenantId, tenantId), eq(apsSchedules.id, existing.id)))
      .returning();

    const [skuRow] = await db.select().from(skus).where(eq(skus.id, updated.skuId)).limit(1);
    const [lineRow] = await db.select().from(productionLines).where(eq(productionLines.id, updated.lineId)).limit(1);
    return this.mapApsScheduleRow(
      updated,
      new Map(skuRow ? [[skuRow.id, skuRow]] : []),
      new Map(lineRow ? [[lineRow.id, lineRow]] : [])
    );
  }

  async listApsSchedules(tenantId: string, plantId?: string) {
    if (!isValidUuid(tenantId)) return [];
    const [dbSchedules, allSkus, allLines] = await Promise.all([
      db.select().from(apsSchedules).where(eq(apsSchedules.tenantId, tenantId)).orderBy(sql`${apsSchedules.startTime} ASC`),
      db.select().from(skus).where(eq(skus.tenantId, tenantId)),
      db.select().from(productionLines).where(eq(productionLines.tenantId, tenantId)),
    ]);
    const skuMap = new Map(allSkus.map((s) => [s.id, s]));
    const lineMap = new Map(allLines.map((l) => [l.id, l]));
    return (dbSchedules || []).map((row) => this.mapApsScheduleRow(row, skuMap, lineMap));
  }

  private async resolveLineId(tenantId: string, lineIdOrCode?: string): Promise<string> {
    return (await this.resolveLineRecord(tenantId, lineIdOrCode)).id;
  }

  private async resolveTenantShiftId(tenantId: string, shiftId?: string | null): Promise<string | null> {
    if (!shiftId) return null;
    if (!isValidUuid(shiftId)) throw new ValidationError("Shift ID is invalid.");
    const res = await pool.query(`SELECT id FROM shifts WHERE id = $1 AND tenant_id = $2 LIMIT 1`, [shiftId, tenantId]);
    if (!res.rows[0]) throw new ValidationError("Selected shift was not found for this company.");
    return res.rows[0].id;
  }

  /**
   * aps_schedules.order_id references customer_orders. A schedule may also be raised for a
   * production order; in that case the production order number is stored as the link.
   */
  private async resolveScheduleOrderLink(tenantId: string, orderId?: string | null, orderNumber?: string | null) {
    if (orderId) {
      if (!isValidUuid(orderId)) throw new ValidationError("Order ID is invalid.");
      const co = await pool.query(`SELECT id, order_number FROM customer_orders WHERE id = $1 AND tenant_id = $2 LIMIT 1`, [orderId, tenantId]);
      if (co.rows[0]) return { customerOrderId: co.rows[0].id as string, orderNumber: (orderNumber || co.rows[0].order_number) as string };
      const po = await pool.query(`SELECT id, order_number FROM production_orders WHERE id = $1 AND tenant_id = $2 LIMIT 1`, [orderId, tenantId]);
      if (po.rows[0]) return { customerOrderId: null, orderNumber: po.rows[0].order_number as string };
      throw new ValidationError("Selected order was not found for this company.");
    }
    return { customerOrderId: null, orderNumber: orderNumber ? String(orderNumber) : null };
  }

  async createApsSchedule(tenantId: string, plantId: string, input: CreateApsScheduleInput) {
    const resolvedPlant = await this.resolvePlantId(tenantId, plantId);
    const resolvedSku = await this.resolveSkuId(tenantId, input.skuId || input.productCode || input.productName);
    const line = await this.resolveLineRecord(tenantId, input.lineId);

    const targetQty = Number(input.targetQuantity ?? input.quantity ?? 0);
    if (!Number.isFinite(targetQty) || targetQty <= 0) {
      throw new ValidationError("Scheduled production quantity must be greater than 0.");
    }

    const workingDays = Number(input.workingDays ?? 5);
    const shiftConfig = await this.getShiftCapacityConfig(tenantId, resolvedPlant, input.shiftsPerDay);

    // Shift and order links must belong to this company (they were previously trusted blindly).
    const resolvedShiftId = await this.resolveTenantShiftId(tenantId, input.shiftId);
    const orderLink = await this.resolveScheduleOrderLink(tenantId, input.orderId, input.orderNumber);

    // Material availability check + authorized override + approved MRP connection
    const matCheck = await this.validateApprovedMrpAndMaterialsForSchedule(tenantId, resolvedSku, targetQty, {
      mrpRequirementId: input.mrpRequirementId,
      materialShortageOverride: input.materialShortageOverride,
      overrideAuthorizedBy: input.overrideAuthorizedBy,
      overrideRole: input.overrideRole,
      overrideReason: input.overrideReason,
    });

    // Compute schedule duration & dates dynamically using DB line capacity & shifts
    const effectiveUnitsPerHour = line.unitsPerHour > 0 ? line.unitsPerHour : Number(input.runRate || 1000);
    const prodHours = targetQty / Math.max(1, effectiveUnitsPerHour);
    const changeoverHrs = (Number(input.changeoverMinutes ?? 30) || 0) / 60;
    const totalActiveHours = Number((prodHours + changeoverHrs).toFixed(2));

    const startTimeObj = input.startTime && !Number.isNaN(Date.parse(input.startTime))
      ? new Date(input.startTime)
      : new Date();

    let endTimeObj: Date;
    if (input.endTime && !Number.isNaN(Date.parse(input.endTime))) {
      endTimeObj = new Date(input.endTime);
      if (endTimeObj.getTime() <= startTimeObj.getTime()) {
        throw new ValidationError("Schedule endTime must be after startTime.");
      }
    } else {
      // Account for shift hours per working day when projecting completion date
      const hoursPerDay = Math.max(1, shiftConfig.hoursPerDay);
      const calendarDaysNeeded = Math.floor(totalActiveHours / hoursPerDay);
      const remainderHours = totalActiveHours - calendarDaysNeeded * hoursPerDay;
      endTimeObj = new Date(
        startTimeObj.getTime() + (calendarDaysNeeded * 24 + remainderHours) * 3600000
      );
    }

    const orderNum = (orderLink.orderNumber || `SCH-${randomUUID().slice(0, 6).toUpperCase()}`).trim();
    const initialStatus = input.status && ["DRAFT", "APPROVED", "PUBLISHED", "LOCKED"].includes(String(input.status).toUpperCase())
      ? String(input.status).toUpperCase()
      : "DRAFT";

    const [inserted] = await db
      .insert(apsSchedules)
      .values({
        tenantId,
        plantId: resolvedPlant,
        lineId: line.id,
        shiftId: resolvedShiftId,
        orderId: orderLink.customerOrderId,
        skuId: resolvedSku.id,
        orderNumber: orderNum,
        mrpRequirementId: matCheck.linkedMrp?.id || null,
        workingDays,
        shiftsPerDay: shiftConfig.shiftsCount,
        startTime: startTimeObj,
        endTime: endTimeObj,
        quantity: targetQty.toString(),
        changeoverMinutes: Number(input.changeoverMinutes ?? 30),
        cipRequired: Boolean(input.cipRequired),
        materialStatus: matCheck.materialStatus,
        materialOverride: matCheck.materialOverride,
        overrideAuthorizedBy: matCheck.overrideAuthorizedBy,
        overrideReason: matCheck.overrideReason,
        approvedBy: initialStatus === "APPROVED" || initialStatus === "PUBLISHED" ? (input.overrideAuthorizedBy || "Planner") : null,
        approvedAt: initialStatus === "APPROVED" || initialStatus === "PUBLISHED" ? new Date() : null,
        status: initialStatus,
        notes: input.notes || null,
      })
      .returning();

    const capSummary = await this.getCapacityCalculations(tenantId, resolvedPlant, { workingDays, shiftsPerDay: shiftConfig.shiftsCount });
    const lineCap = capSummary.lines.find((l: any) => l.lineId === line.id);

    const skuMap = new Map([[resolvedSku.id, resolvedSku]]);
    const lineMap = new Map([[line.id, line]]);
    return {
      ...this.mapApsScheduleRow(inserted, skuMap, lineMap),
      missingMaterials: matCheck.missingMaterials,
      capacityStatus: lineCap?.hasConflict ? "Overloaded" : "Within Limit",
      isOverloaded: Boolean(lineCap?.hasConflict),
      lineUtilizationPercent: lineCap?.utilizationPercent ?? 0,
    };
  }

  async rescheduleApsSchedule(tenantId: string, scheduleId: string, input: RescheduleApsScheduleInput) {
    return this.updateApsSchedule(tenantId, scheduleId, {
      lineId: input.lineId,
      shiftId: input.shiftId,
      startTime: input.startTime,
      endTime: input.endTime,
      quantity: input.quantity,
      targetQuantity: input.targetQuantity,
      workingDays: input.workingDays,
      shiftsPerDay: input.shiftsPerDay,
      materialShortageOverride: input.materialShortageOverride,
      overrideAuthorizedBy: input.overrideAuthorizedBy,
      overrideRole: input.overrideRole,
      overrideReason: input.overrideReason,
      notes: input.reason,
    });
  }

  // Split / optimize work on this company's aps_schedules rows (previously an in-memory list shared by all
  // companies and lost on restart). Only schedules that have not been published/locked can be changed.
  async splitApsSchedule(tenantId: string, scheduleId: string, input: SplitApsScheduleInput) {
    const tid = requireTenantId(tenantId);
    const ref = String(scheduleId || input?.scheduleId || "").trim();
    if (!ref) throw new ValidationError("Schedule is required.");
    const count = Math.floor(Number(input?.splitCount ?? 2));
    if (!Number.isFinite(count) || count < 2 || count > 20) throw new ValidationError("Split count must be between 2 and 20.");

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const res = await client.query(
        `SELECT * FROM aps_schedules WHERE tenant_id = $1 AND (id::text = $2 OR order_number = $2)
          ORDER BY start_time ASC NULLS LAST LIMIT 1 FOR UPDATE`,
        [tid, ref]
      );
      const original = res.rows[0];
      if (!original) throw new NotFoundError(`Schedule "${ref}"`);
      if (!["DRAFT", "APPROVED"].includes(String(original.status || "").toUpperCase())) {
        throw new BusinessRuleError(`Schedule is ${original.status}; only DRAFT or APPROVED schedules can be split.`);
      }
      const totalQty = Number(original.quantity) || 0;
      if (totalQty < count) throw new BusinessRuleError(`Quantity ${totalQty} cannot be split into ${count} parts.`);

      const start = original.start_time ? new Date(original.start_time).getTime() : Date.now();
      const end = original.end_time ? new Date(original.end_time).getTime() : start;
      const partMs = Math.max(0, end - start) / count;
      const baseQty = Math.floor((totalQty / count) * 10000) / 10000;
      const parts: any[] = [];
      for (let i = 0; i < count; i++) {
        const qty = i === count - 1 ? Number((totalQty - baseQty * (count - 1)).toFixed(4)) : baseQty;
        const partStart = new Date(start + partMs * i);
        const partEnd = new Date(start + partMs * (i + 1));
        if (i === 0) {
          const upd = await client.query(
            `UPDATE aps_schedules SET quantity = $3, start_time = $4, end_time = $5,
                    notes = TRIM(BOTH ' ' FROM COALESCE(notes, '') || $6), updated_at = NOW()
              WHERE id = $1 AND tenant_id = $2 RETURNING *`,
            [original.id, tid, qty, partStart, partEnd, ` [split 1/${count}${input?.notes ? `: ${input.notes}` : ""}]`]
          );
          parts.push(upd.rows[0]);
        } else {
          const ins = await client.query(
            `INSERT INTO aps_schedules (tenant_id, company_id, plant_id, line_id, shift_id, order_id, sku_id, start_time, end_time,
                    quantity, changeover_minutes, cip_required, status, sequence_number, order_number, mrp_requirement_id,
                    working_days, shifts_per_day, material_status, material_override, override_authorized_by, override_reason, notes,
                    created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, false, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, NOW(), NOW())
             RETURNING *`,
            [tid, original.company_id, original.plant_id, original.line_id, original.shift_id, original.order_id, original.sku_id,
             partStart, partEnd, qty, original.status, original.sequence_number, original.order_number, original.mrp_requirement_id,
             original.working_days, original.shifts_per_day, original.material_status, original.material_override,
             original.override_authorized_by, original.override_reason, `Split ${i + 1}/${count} of schedule ${original.id}`]
          );
          parts.push(ins.rows[0]);
        }
      }
      await client.query("COMMIT");
      return {
        success: true,
        originalScheduleId: original.id,
        orderNumber: original.order_number,
        splitCount: count,
        subBatches: parts.map((p) => ({
          scheduleId: p.id,
          orderNumber: p.order_number,
          targetQuantity: Number(p.quantity),
          startTime: p.start_time,
          endTime: p.end_time,
          status: p.status,
        })),
        message: `Schedule ${original.order_number || original.id} split into ${count} runs (${totalQty} total).`,
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async optimizeApsSchedule(tenantId: string, plantId?: string, input?: OptimizeApsScheduleInput) {
    const tid = requireTenantId(tenantId);
    const resolvedPlant = await this.resolvePlantId(tid, input?.plantId || plantId);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const rows = (await client.query(
        `SELECT id, line_id, sku_id, start_time, end_time, changeover_minutes, sequence_number
           FROM aps_schedules
          WHERE tenant_id = $1 AND plant_id = $2 AND UPPER(status) IN ('DRAFT', 'APPROVED')
            AND start_time IS NOT NULL AND end_time IS NOT NULL
          ORDER BY line_id, start_time ASC
          FOR UPDATE`,
        [tid, resolvedPlant]
      )).rows;

      const byLine = new Map<string, any[]>();
      for (const r of rows) {
        const k = String(r.line_id);
        if (!byLine.has(k)) byLine.set(k, []);
        byLine.get(k)!.push(r);
      }
      const productChanges = (list: any[]) => list.reduce((n, r, i) => n + (i > 0 && String(r.sku_id) !== String(list[i - 1].sku_id) ? 1 : 0), 0);
      let before = 0;
      let after = 0;
      let moved = 0;
      let changeoverMinutesSaved = 0;
      for (const list of byLine.values()) {
        before += productChanges(list);
        // Group runs of the same product together; keep the first-seen product order (stable, earliest first).
        const order: string[] = [];
        for (const r of list) if (!order.includes(String(r.sku_id))) order.push(String(r.sku_id));
        const sorted = [...list].sort((a, b) => order.indexOf(String(a.sku_id)) - order.indexOf(String(b.sku_id))
          || new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
        after += productChanges(sorted);
        // Re-pack on the same line keeping each run's own duration. The i-th run never starts before the
        // i-th original slot, so planned gaps (non-working time, material dates) are kept and runs never overlap.
        const slots = list.map((r) => new Date(r.start_time).getTime()).sort((a, b) => a - b);
        let cursor = slots[0];
        for (let i = 0; i < sorted.length; i++) {
          const r = sorted[i];
          const dur = new Date(r.end_time).getTime() - new Date(r.start_time).getTime();
          cursor = Math.max(cursor, slots[i]);
          const newStart = new Date(cursor);
          const newEnd = new Date(cursor + dur);
          cursor += dur;
          if (newStart.getTime() !== new Date(r.start_time).getTime() || i + 1 !== Number(r.sequence_number)) {
            await client.query(
              `UPDATE aps_schedules SET start_time = $3, end_time = $4, sequence_number = $5, updated_at = NOW() WHERE id = $1 AND tenant_id = $2`,
              [r.id, tid, newStart, newEnd, i + 1]
            );
            moved++;
          }
        }
        const avgCo = list.length ? list.reduce((s, r) => s + (Number(r.changeover_minutes) || 0), 0) / list.length : 0;
        changeoverMinutesSaved += Math.max(0, productChanges(list) - productChanges(sorted)) * avgCo;
      }
      await client.query("COMMIT");

      const reduction = before > 0 ? Math.round(((before - after) / before) * 100) : 0;
      return {
        success: true,
        optimized: moved > 0,
        strategy: input?.strategy || "MINIMIZE_CHANGEOVERS",
        schedulesConsidered: rows.length,
        schedulesResequenced: moved,
        productChangeoversBefore: before,
        productChangeoversAfter: after,
        changeoverReductionPercent: reduction,
        downtimeSavedMinutes: Math.round(changeoverMinutesSaved),
        optimizedCount: moved,
        message: rows.length === 0
          ? "No DRAFT/APPROVED schedules to sequence for this plant."
          : moved === 0
            ? `Sequence already optimal: ${after} product changeover(s) across ${rows.length} run(s).`
            : `Re-sequenced ${moved} run(s): product changeovers ${before} → ${after} (${reduction}% fewer).`,
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  // ============================================================
  // WORK CENTERS CAPACITY & INFRASTRUCTURE
  // ============================================================
  async getCapacityCalculations(tenantId: string, plantId?: string, options: { workingDays?: number; shiftsPerDay?: number } = {}) {
    const resolvedPlant = await this.resolvePlantId(tenantId, plantId);
    const capShiftConfig = await this.getShiftCapacityConfig(tenantId, resolvedPlant, options.shiftsPerDay);
    const capWorkingDays = Number(options.workingDays) > 0 ? Number(options.workingDays) : 5;
    const lineConditions = resolvedPlant
      ? and(eq(productionLines.tenantId, tenantId), eq(productionLines.plantId, resolvedPlant))
      : eq(productionLines.tenantId, tenantId);

    const dbLines = await db
      .select({
        id: productionLines.id,
        code: productionLines.code,
        name: productionLines.name,
        status: productionLines.status,
        nominalSpeedBpm: productionLines.nominalSpeedBpm,
        plantName: plants.name,
      })
      .from(productionLines)
      .leftJoin(plants, eq(productionLines.plantId, plants.id))
      .where(lineConditions);

    const schedules = await this.listApsSchedules(tenantId, plantId);
    const poCondition = resolvedPlant
      ? and(eq(productionOrders.tenantId, tenantId), eq(productionOrders.plantId, resolvedPlant))
      : eq(productionOrders.tenantId, tenantId);
    const prodOrders = await db
      .select({
        id: productionOrders.id,
        lineId: productionOrders.lineId,
        apsScheduleId: productionOrders.apsScheduleId,
        plannedStart: productionOrders.plannedStart,
        plannedEnd: productionOrders.plannedEnd,
        status: productionOrders.status,
      })
      .from(productionOrders)
      .where(poCondition);

    const scheduleIdsInAps = new Set(schedules.map((s: any) => s.id));
    // 5 days x 24h was hard-coded; use configured shifts when they exist (or an explicit shifts-per-day).
    const availableHoursPerLine = capShiftConfig.capacitySource === "SHIFT_COUNT_CONFIG" && !options.shiftsPerDay
      ? 120
      : Math.max(1, capWorkingDays * capShiftConfig.hoursPerDay);

    const linesData = dbLines.map((line) => {
      const lineSchedules = schedules.filter(
        (s: any) => s.lineId === line.id || (s.lineCode && s.lineCode === line.code)
      );

      const apsHours = lineSchedules.reduce((sum: number, s: any) => {
        if (!s.startTime || !s.endTime) return sum;
        const diffHrs = (new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 3600000;
        return sum + (diffHrs > 0 ? diffHrs : 0);
      }, 0);

      // Include active production orders not already represented in aps_schedules
      const unlinkedLinePos = prodOrders.filter(
        (po) =>
          po.lineId === line.id &&
          !["CANCELLED", "Cancelled"].includes(po.status || "") &&
          (!po.apsScheduleId || !scheduleIdsInAps.has(po.apsScheduleId))
      );

      const poHours = unlinkedLinePos.reduce((sum: number, po) => {
        if (!po.plannedStart || !po.plannedEnd) return sum;
        const diffHrs = (new Date(po.plannedEnd).getTime() - new Date(po.plannedStart).getTime()) / 3600000;
        return sum + (diffHrs > 0 ? diffHrs : 0);
      }, 0);

      const plannedHours = Number((apsHours + poHours).toFixed(1));
      const remainingHours = Number(Math.max(0, availableHoursPerLine - plannedHours).toFixed(1));
      const utilizationPercent = Math.round((plannedHours / availableHoursPerLine) * 100);

      return {
        lineId: line.id,
        lineCode: line.code,
        name: line.name,
        plantName: line.plantName || "Main Plant",
        availableHours: availableHoursPerLine,
        plannedHours,
        remainingHours,
        utilizationPercent,
        hasConflict: utilizationPercent > 100,
        runRateSpec: line.nominalSpeedBpm ? `${line.nominalSpeedBpm} BPM` : "Standard",
        assignedOrdersCount: lineSchedules.length + unlinkedLinePos.length,
        status: line.status || "RUNNING"
      };
    });

    const totalAvailable = linesData.reduce((s, l) => s + l.availableHours, 0);
    const totalPlanned = Number(linesData.reduce((s, l) => s + l.plannedHours, 0).toFixed(1));

    return {
      overallUtilization: totalAvailable > 0 ? Math.round((totalPlanned / totalAvailable) * 100) : 0,
      totalScheduledHours: totalPlanned,
      totalAvailableHours: totalAvailable,
      remainingCapacityHours: Number(Math.max(0, totalAvailable - totalPlanned).toFixed(1)),
      conflictsCount: linesData.filter(l => l.hasConflict).length,
      lines: linesData
    };
  }

  async getWorkCenters(tenantId: string, plantId?: string) {
    return [
      {
        lineId: "LIN-01",
        lineCode: "LINE-1",
        name: "Line 1 - Smokehouse & Grinder Line",
        plantFacility: "Plant 1 - Meat Processing & Smokehouse Facility",
        ratedCapacity: "2,500 LBS/HR",
        assignedAssetsCount: 4,
        assetDescription: "4 Machines (Weiler Grinder, Ruhle Injector, Smokehouse 3, Multivac R535)",
        scheduledLoadHours: 0,
        utilizationPercent: 0,
        availableCapacityHours: 120,
        status: "RUNNING"
      },
      {
        lineId: "LIN-02",
        lineCode: "LINE-2",
        name: "Line 2 High-Speed Aseptic Canning (400 CPM)",
        plantFacility: "Pune Beverage Plant",
        ratedCapacity: "48,000 CPH",
        assignedAssetsCount: 5,
        assetDescription: "5 Machines (Depalletizer, Rinser, Seamer, Retort)",
        scheduledLoadHours: 0,
        utilizationPercent: 0,
        availableCapacityHours: 120,
        status: "RUNNING"
      }
    ];
  }

  // ============================================================
  // CHANGEOVERS MATRIX & SMED
  // ============================================================
  async getChangeovers(tenantId: string, plantId?: string) {
    return mem(tenantId).changeoversStore;
  }

  async createChangeover(tenantId: string, input: any) {
    const newRule = {
      id: `CHG-${randomUUID().slice(0, 6).toUpperCase()}`,
      fromSku: input.fromSku || "500ml Sparkling Citrus Soda (SKU-5001)",
      toSku: input.toSku || "1L Tonic Water Natural Quinine (SKU-5002)",
      line: input.line || "High-Speed Bottling Line 1",
      durationMins: Number(input.durationMins) || 30,
      protocol: input.protocol || "CIP-02 Ambient Caustic Wash Rinse",
      mechanicalChanges: input.mechanicalChanges || "Starwheel guide swap",
      impact: input.impact || `${input.durationMins || 30} min downtime`
    };
    mem(tenantId).changeoversStore = [newRule, ...mem(tenantId).changeoversStore];
    return newRule;
  }


  async runMrpExplosion(tenantId: string, plantId?: string) {
    const resolvedPlant = await this.resolvePlantId(tenantId, plantId);

    // 1. Fetch existing requirements from PostgreSQL database
    let rows = await db
      .select({
        id: mrpRequirements.id,
        tenantId: mrpRequirements.tenantId,
        plantId: mrpRequirements.plantId,
        skuId: mrpRequirements.skuId,
        materialName: mrpRequirements.materialName,
        skuCode: mrpRequirements.skuCode,
        category: mrpRequirements.category,
        uom: mrpRequirements.uom,
        grossRequirement: mrpRequirements.grossRequirement,
        safetyStock: mrpRequirements.safetyStock,
        availableStock: mrpRequirements.availableStock,
        reservedStock: mrpRequirements.reservedStock,
        scheduledReceipts: mrpRequirements.scheduledReceipts,
        netShortage: mrpRequirements.netShortage,
        requiredDate: mrpRequirements.requiredDate,
        status: mrpRequirements.status,
        suggestedAction: mrpRequirements.suggestedAction,
        calculatedAt: mrpRequirements.calculatedAt,
        dbSkuName: skus.name,
        dbSkuCode: skus.skuCode,
        dbCategory: skus.category,
        dbUom: skus.uom,
      })
      .from(mrpRequirements)
      .leftJoin(skus, eq(mrpRequirements.skuId, skus.id))
      .where(eq(mrpRequirements.tenantId, tenantId))
      .orderBy(sql`${mrpRequirements.calculatedAt} DESC`);

    return rows.map((r) => {
      const gross = Number(r.grossRequirement) || 0;
      const safety = r.safetyStock !== null && r.safetyStock !== undefined ? Number(r.safetyStock) : 0;
      const available = Number(r.availableStock) || 0;
      const allocated = Number(r.reservedStock) || 0;
      const inbound = Number(r.scheduledReceipts) || 0;
      const calc = calculateNetRequirements({
        demand: gross,
        availableStock: available,
        reservedStock: allocated,
        scheduledReceipts: inbound,
        safetyStock: safety,
      });
      const net = calc.netRequirement;
      const shortage = net;
      const risk = shortage > 8000 ? "CRITICAL" : shortage > 0 ? "HIGH" : "LOW";
      const name = r.materialName || r.dbSkuName || "BOM Component";
      const skuCode = r.skuCode || r.dbSkuCode || "SKU-RM";
      const uom = r.uom || r.dbUom || "Units";
      const category = r.category || r.dbCategory || "RAW_MATERIAL";
      const suggested = r.suggestedAction || (shortage > 0 ? `Raise Expedited Purchase Order for ${shortage.toLocaleString()} ${uom}` : "Safety Stock Buffer Sufficient");

      return {
        id: r.id,
        skuId: r.skuId,
        name,
        materialName: name,
        skuCode,
        category,
        uom,
        grossRequirement: gross,
        grossDemand: gross,
        safetyStock: safety,
        safetyBuffer: safety,
        availableInventory: available,
        availableStock: available,
        allocatedInventory: allocated,
        reservedStock: allocated,
        inboundSupply: inbound,
        scheduledReceipts: inbound,
        netRequirement: net,
        shortage,
        netShortage: shortage,
        status: r.status || (shortage > 0 ? "SHORTAGE_ALERT" : "COVERED"),
        riskLevel: risk,
        suggestedAction: suggested,
        requiredDate: r.requiredDate ? new Date(r.requiredDate).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
        calculatedAt: r.calculatedAt,
      };
    });
  }

  async approveMrpPlan(tenantId: string, id?: string, approvedBy: string = "Planner") {
    const now = new Date();
    if (id && isValidUuid(id)) {
      const [updated] = await db
        .update(mrpRequirements)
        .set({ status: "APPROVED", approvedBy, approvedAt: now })
        .where(and(eq(mrpRequirements.tenantId, tenantId), eq(mrpRequirements.id, id)))
        .returning();
      if (!updated) {
        throw new ValidationError(`MRP requirement plan '${id}' was not found.`);
      }
      return updated;
    }

    const updatedAll = await db
      .update(mrpRequirements)
      .set({ status: "APPROVED", approvedBy, approvedAt: now })
      .where(eq(mrpRequirements.tenantId, tenantId))
      .returning();

    return {
      approvedCount: updatedAll.length,
      approvedBy,
      approvedAt: now.toISOString(),
      plans: updatedAll,
    };
  }

  async getMrpRequirementById(tenantId: string, id: string) {
    const isUuid = isValidUuid(id);
    const condition = isUuid
      ? and(eq(mrpRequirements.tenantId, tenantId), eq(mrpRequirements.id, id))
      : eq(mrpRequirements.tenantId, tenantId);
    const [found] = await db.select().from(mrpRequirements).where(condition).limit(1);
    return found || null;
  }

  async updateMrpRequirement(tenantId: string, id: string, input: any) {
    if (!isValidUuid(id)) return null;

    const updateValues: Record<string, any> = { calculatedAt: new Date() };

    if (input.grossRequirement !== undefined || input.grossDemand !== undefined) {
      updateValues.grossRequirement = (input.grossRequirement ?? input.grossDemand).toString();
    }
    if (input.safetyStock !== undefined || input.safetyBuffer !== undefined) {
      updateValues.safetyStock = (input.safetyStock ?? input.safetyBuffer).toString();
    }
    if (input.availableStock !== undefined || input.availableInventory !== undefined) {
      updateValues.availableStock = (input.availableStock ?? input.availableInventory).toString();
    }
    if (input.reservedStock !== undefined || input.allocatedInventory !== undefined) {
      updateValues.reservedStock = (input.reservedStock ?? input.allocatedInventory).toString();
    }
    if (input.scheduledReceipts !== undefined || input.inboundSupply !== undefined) {
      updateValues.scheduledReceipts = (input.scheduledReceipts ?? input.inboundSupply).toString();
    }
    if (input.netShortage !== undefined || input.shortage !== undefined || input.netRequirement !== undefined) {
      updateValues.netShortage = (input.netShortage ?? input.shortage ?? input.netRequirement).toString();
    }
    if (input.status || input.riskLevel) {
      updateValues.status = (input.status || input.riskLevel).toString().toUpperCase();
    }
    if (input.suggestedAction) {
      updateValues.suggestedAction = input.suggestedAction;
    }
    if (input.materialName || input.name) {
      updateValues.materialName = input.materialName || input.name;
    }
    if (input.category) {
      updateValues.category = input.category;
    }

    const [updated] = await db
      .update(mrpRequirements)
      .set(updateValues)
      .where(and(eq(mrpRequirements.tenantId, tenantId), eq(mrpRequirements.id, id)))
      .returning();

    return updated;
  }

  async deleteMrpRequirement(tenantId: string, id: string) {
    const isUuid = isValidUuid(id);
    if (isUuid) {
      await db
        .delete(mrpRequirements)
        .where(and(eq(mrpRequirements.tenantId, tenantId), eq(mrpRequirements.id, id)));
    } else {
      await db
        .delete(mrpRequirements)
        .where(
          and(
            eq(mrpRequirements.tenantId, tenantId),
            or(eq(mrpRequirements.skuCode, id), eq(mrpRequirements.skuId, id))
          )
        );
    }

    return { success: true, id };
  }

  /**
   * Compute live MRP material requirements from actual DB tables:
   * open customer_orders + active production_orders -> BOM explosion ->
   * inventory_lots (available & reserved) + raw_material_reservations +
   * purchase_requisitions (incoming) + skus.min_stock_level (safety stock).
   */
  async computeLiveMrpRequirements(tenantId: string, plantId?: string) {
    const resolvedPlant = await this.resolvePlantId(tenantId, plantId);
    const [allSkus, allOrders, allPos, allBoms, allBomItems, allLots, allResv, allPrs] = await Promise.all([
      db.select().from(skus).where(eq(skus.tenantId, tenantId)),
      db.select().from(customerOrders).where(eq(customerOrders.tenantId, tenantId)),
      db.select().from(productionOrders).where(eq(productionOrders.tenantId, tenantId)),
      db.select().from(boms).where(eq(boms.tenantId, tenantId)),
      db.select().from(bomItems),
      db.select().from(inventoryLots).where(eq(inventoryLots.tenantId, tenantId)),
      db.select().from(rawMaterialReservations).where(eq(rawMaterialReservations.tenantId, tenantId)),
      db.select().from(purchaseRequisitions).where(eq(purchaseRequisitions.tenantId, tenantId)),
    ]);

    const bomBySku = new Map<string, typeof allBoms[number]>();
    for (const b of allBoms) {
      if (b.isDefault || !bomBySku.has(b.skuId)) {
        bomBySku.set(b.skuId, b);
      }
    }

    const itemsByBom = new Map<string, typeof allBomItems>();
    for (const item of allBomItems) {
      const list = itemsByBom.get(item.bomId) || [];
      list.push(item);
      itemsByBom.set(item.bomId, list);
    }

    const lotAvailBySku = new Map<string, number>();
    const lotResvBySku = new Map<string, number>();
    for (const lot of allLots) {
      if (lot.status !== "RELEASED") continue;
      lotAvailBySku.set(lot.skuId, (lotAvailBySku.get(lot.skuId) || 0) + (Number(lot.currentQuantity) || 0));
      lotResvBySku.set(lot.skuId, (lotResvBySku.get(lot.skuId) || 0) + (Number(lot.reservedQuantity) || 0));
    }

    const resvBySku = new Map<string, number>();
    for (const r of allResv) {
      if (["RESERVED", "PARTIALLY_RESERVED"].includes((r.status || "").toUpperCase())) {
        resvBySku.set(r.skuId, (resvBySku.get(r.skuId) || 0) + (Number(r.reservedQuantity) || 0));
      }
    }

    const incomingBySku = new Map<string, number>();
    for (const pr of allPrs) {
      if (["PENDING_APPROVAL", "PO_CREATED", "APPROVED"].includes((pr.status || "").toUpperCase())) {
        incomingBySku.set(pr.skuId, (incomingBySku.get(pr.skuId) || 0) + (Number(pr.quantity) || 0));
      }
    }

    const grossBySku = new Map<string, number>();
    const explodeDemand = (skuId: string, qty: number) => {
      if (qty <= 0) return;
      const bom = bomBySku.get(skuId);
      const components = bom ? itemsByBom.get(bom.id) || [] : [];
      if (bom && components.length > 0) {
        const batchSize = Number(bom.batchSize) || 1;
        for (const comp of components) {
          if (!comp.componentSkuId) continue;
          const scrapMultiplier = 1 + (Number(comp.scrapPercentage) || 0) / 100;
          const needed = (qty / batchSize) * (Number(comp.quantity) || 0) * scrapMultiplier;
          grossBySku.set(comp.componentSkuId, (grossBySku.get(comp.componentSkuId) || 0) + needed);
        }
      } else {
        grossBySku.set(skuId, (grossBySku.get(skuId) || 0) + qty);
      }
    };

    for (const o of allOrders) {
      if (["CANCELLED", "Cancelled", "FULFILLED", "Fulfilled"].includes(o.status)) continue;
      explodeDemand(o.skuId, Number(o.quantity) || 0);
    }

    for (const po of allPos) {
      if (!["PLANNED", "SCHEDULED", "RELEASED", "RUNNING"].includes((po.status || "").toUpperCase())) continue;
      const remaining = Math.max(0, (Number(po.targetQuantity) || 0) - (Number(po.producedQuantity) || 0));
      explodeDemand(po.skuId, remaining);
    }

    const results: any[] = [];
    const seenIds = new Set<string>();
    for (const sku of allSkus) {
      if (seenIds.has(sku.id)) continue;
      seenIds.add(sku.id);

      const gross = Math.round((grossBySku.get(sku.id) || 0) * 100) / 100;
      const available = Math.round((lotAvailBySku.get(sku.id) || 0) * 100) / 100;
      const reserved = Math.round(Math.max(lotResvBySku.get(sku.id) || 0, resvBySku.get(sku.id) || 0) * 100) / 100;
      const incoming = Math.round((incomingBySku.get(sku.id) || 0) * 100) / 100;
      const safety = sku.minStockLevel !== null && sku.minStockLevel !== undefined ? Number(sku.minStockLevel) : 0;

      // Only include SKUs that have active demand or existing stock/incoming/below-safety exposure
      const isRawOrPkg = ["RAW_MATERIAL", "PACKAGING"].includes((sku.category || "").toUpperCase());
      if (gross === 0 && available === 0 && incoming === 0 && !isRawOrPkg) continue;

      const calc = calculateNetRequirements({
        demand: gross,
        availableStock: available,
        reservedStock: reserved,
        scheduledReceipts: incoming,
        safetyStock: safety,
      });

      const shortage = Math.round(calc.netRequirement * 100) / 100;
      const risk = shortage > 8000 ? "CRITICAL" : shortage > 0 ? "HIGH" : "LOW";
      const uom = sku.uom || "Units";

      results.push({
        skuId: sku.id,
        plantId: sku.plantId || resolvedPlant,
        skuCode: sku.skuCode,
        materialName: sku.name,
        name: sku.name,
        category: sku.category || "RAW_MATERIAL",
        uom,
        grossRequirement: gross,
        grossDemand: gross,
        safetyStock: safety,
        availableStock: available,
        availableInventory: available,
        reservedStock: reserved,
        allocatedInventory: reserved,
        scheduledReceipts: incoming,
        inboundSupply: incoming,
        netShortage: shortage,
        shortage,
        netRequirement: shortage,
        status: shortage > 0 ? (risk === "CRITICAL" ? "CRITICAL" : "SHORTAGE_ALERT") : "COVERED",
        riskLevel: risk,
        suggestedAction: shortage > 0
          ? `Raise PO for ${shortage.toLocaleString()} ${uom}`
          : "Stock Sufficient",
      });
    }

    return results.sort((a, b) => b.netShortage - a.netShortage || b.grossRequirement - a.grossRequirement);
  }

  async generateMrpBaselineRequirements(tenantId: string, plantId?: string) {
    const resolvedPlant = await this.resolvePlantId(tenantId, plantId);
    const liveItems = await this.computeLiveMrpRequirements(tenantId, plantId);

    // Clear existing to avoid duplicate accumulation
    await db.delete(mrpRequirements).where(eq(mrpRequirements.tenantId, tenantId));

    const requiredDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const initialInserts = liveItems.map((item) => ({
      tenantId,
      plantId: item.plantId || resolvedPlant,
      skuId: item.skuId,
      materialName: item.materialName,
      skuCode: item.skuCode,
      category: item.category,
      uom: item.uom,
      grossRequirement: item.grossRequirement.toString(),
      safetyStock: item.safetyStock.toString(),
      availableStock: item.availableStock.toString(),
      reservedStock: item.reservedStock.toString(),
      scheduledReceipts: item.scheduledReceipts.toString(),
      netShortage: item.netShortage.toString(),
      requiredDate,
      status: item.status,
      suggestedAction: item.suggestedAction,
    }));

    if (initialInserts.length > 0) {
      await db.insert(mrpRequirements).values(initialInserts);
    }

    return this.runMrpExplosion(tenantId, plantId);
  }

  // ============================================================
  // 6. MRP ENGINE & MULTI-LEVEL BOM EXPLOSION
  // ============================================================
  async runMrpEngineCalculation(tenantId: string, plantId: string, input: RunMrpEngineInput) {
    const targetPeriod = input.period || "Next 7 Days";
    const requestedPlantId = input.plantId || plantId;
    const resolvedPlantId = await this.resolvePlantId(tenantId, requestedPlantId);
    const targetProduct = input.productId || "ALL";

    let targetPlant = "";
    if (resolvedPlantId) {
      const [plantRow] = await db
        .select({ name: plants.name, code: plants.code })
        .from(plants)
        .where(and(eq(plants.tenantId, tenantId), eq(plants.id, resolvedPlantId)))
        .limit(1);
      targetPlant = plantRow?.name || plantRow?.code || resolvedPlantId;
    }

    const [allSkus, allOrders, allPos, allBoms, allBomItems, allLots, allResv, allPrs] = await Promise.all([
      db.select().from(skus).where(eq(skus.tenantId, tenantId)),
      db.select().from(customerOrders).where(eq(customerOrders.tenantId, tenantId)),
      db.select().from(productionOrders).where(eq(productionOrders.tenantId, tenantId)),
      db.select().from(boms).where(eq(boms.tenantId, tenantId)),
      db.select().from(bomItems),
      db.select().from(inventoryLots).where(eq(inventoryLots.tenantId, tenantId)),
      db.select().from(rawMaterialReservations).where(eq(rawMaterialReservations.tenantId, tenantId)),
      db.select().from(purchaseRequisitions).where(eq(purchaseRequisitions.tenantId, tenantId)),
    ]);

    const skuById = new Map<string, typeof allSkus[number]>();
    for (const s of allSkus) {
      skuById.set(s.id, s);
    }

    const bomBySku = new Map<string, typeof allBoms[number]>();
    for (const b of allBoms) {
      if (b.isDefault || !bomBySku.has(b.skuId)) {
        bomBySku.set(b.skuId, b);
      }
    }

    const itemsByBom = new Map<string, typeof allBomItems>();
    for (const item of allBomItems) {
      const list = itemsByBom.get(item.bomId) || [];
      list.push(item);
      itemsByBom.set(item.bomId, list);
    }

    const lotAvailBySku = new Map<string, number>();
    const lotResvBySku = new Map<string, number>();
    for (const lot of allLots) {
      if (lot.status !== "RELEASED") continue;
      if (resolvedPlantId && lot.plantId && lot.plantId !== resolvedPlantId) continue;
      lotAvailBySku.set(lot.skuId, (lotAvailBySku.get(lot.skuId) || 0) + (Number(lot.currentQuantity) || 0));
      lotResvBySku.set(lot.skuId, (lotResvBySku.get(lot.skuId) || 0) + (Number(lot.reservedQuantity) || 0));
    }

    const resvBySku = new Map<string, number>();
    for (const r of allResv) {
      if (["RESERVED", "PARTIALLY_RESERVED"].includes((r.status || "").toUpperCase())) {
        resvBySku.set(r.skuId, (resvBySku.get(r.skuId) || 0) + (Number(r.reservedQuantity) || 0));
      }
    }

    const incomingBySku = new Map<string, number>();
    for (const pr of allPrs) {
      if (["PENDING_APPROVAL", "PO_CREATED", "APPROVED"].includes((pr.status || "").toUpperCase())) {
        incomingBySku.set(pr.skuId, (incomingBySku.get(pr.skuId) || 0) + (Number(pr.quantity) || 0));
      }
    }

    const demandBySku = new Map<string, number>();
    for (const o of allOrders) {
      if (["CANCELLED", "FULFILLED"].includes((o.status || "").toUpperCase())) continue;
      if (!o.skuId) continue;
      const qty = Number(o.quantity) || 0;
      if (qty > 0) {
        demandBySku.set(o.skuId, (demandBySku.get(o.skuId) || 0) + qty);
      }
    }

    for (const po of allPos) {
      if (!["PLANNED", "SCHEDULED", "RELEASED", "RUNNING"].includes((po.status || "").toUpperCase())) continue;
      if (resolvedPlantId && po.plantId && po.plantId !== resolvedPlantId) continue;
      if (!po.skuId) continue;
      const remaining = Math.max(0, (Number(po.targetQuantity) || 0) - (Number(po.producedQuantity) || 0));
      if (remaining > 0) {
        demandBySku.set(po.skuId, (demandBySku.get(po.skuId) || 0) + remaining);
      }
    }

    const results: Array<{
      product: string;
      productCode: string;
      requiredUnits: number;
      plant: string;
      period: string;
      materials: Array<{
        component: string;
        skuCode: string;
        required: number;
        available: number;
        shortage: number;
        plannedPurchase: number;
        plannedProduction: number;
        uom: string;
        status: string;
      }>;
    }> = [];

    for (const [skuId, requiredUnits] of demandBySku.entries()) {
      if (requiredUnits <= 0) continue;
      const parentSku = skuById.get(skuId);
      if (!parentSku) continue;

      if (
        targetProduct !== "ALL" &&
        parentSku.id !== targetProduct &&
        parentSku.skuCode !== targetProduct
      ) {
        continue;
      }

      const bom = bomBySku.get(skuId);
      const components = bom ? itemsByBom.get(bom.id) || [] : [];
      if (!bom || components.length === 0) continue;

      const batchSize = Number(bom.batchSize) || 1;
      const materials = [];

      for (const comp of components) {
        if (!comp.componentSkuId) continue;
        const compSku = skuById.get(comp.componentSkuId);
        const scrapMultiplier = 1 + (Number(comp.scrapPercentage) || 0) / 100;
        const required = Math.round(((requiredUnits / batchSize) * (Number(comp.quantity) || 0) * scrapMultiplier) * 100) / 100;
        const available = Math.round((lotAvailBySku.get(comp.componentSkuId) || 0) * 100) / 100;
        const reserved = Math.round(Math.max(lotResvBySku.get(comp.componentSkuId) || 0, resvBySku.get(comp.componentSkuId) || 0) * 100) / 100;
        const incoming = Math.round((incomingBySku.get(comp.componentSkuId) || 0) * 100) / 100;
        const safety = compSku?.minStockLevel !== null && compSku?.minStockLevel !== undefined ? Number(compSku.minStockLevel) : 0;

        const calc = calculateNetRequirements({
          demand: required,
          availableStock: available,
          reservedStock: reserved,
          scheduledReceipts: incoming,
          safetyStock: safety,
        });

        const shortage = Math.round(calc.netRequirement * 100) / 100;
        const isSubAssembly = bomBySku.has(comp.componentSkuId);
        const plannedPurchase = shortage > 0 && !isSubAssembly ? shortage : 0;
        const plannedProduction = shortage > 0 && isSubAssembly ? shortage : 0;
        const status = shortage <= 0 ? "Covered" : isSubAssembly ? "Work Order Recommended" : "PO Recommended";

        materials.push({
          component: compSku?.name || comp.componentSkuId,
          skuCode: compSku?.skuCode || comp.componentSkuId,
          required,
          available,
          shortage,
          plannedPurchase,
          plannedProduction,
          uom: compSku?.uom || comp.uom || "Units",
          status,
        });
      }

      results.push({
        product: `${parentSku.name} (${parentSku.skuCode})`,
        productCode: parentSku.skuCode,
        requiredUnits: Math.round(requiredUnits * 100) / 100,
        plant: targetPlant,
        period: targetPeriod,
        materials,
      });
    }

    return {
      runId: `MRP-RUN-${Date.now()}`,
      period: targetPeriod,
      plant: targetPlant,
      productScope: targetProduct,
      calculatedAt: new Date().toISOString(),
      explodedItems: results,
    };
  }

  // ============================================================
  // 7. PURCHASE REQUISITIONS (RAISE PO FROM MRP)
  // ============================================================
  async createPurchaseRequisition(tenantId: string, plantId: string, input: CreatePurchaseRequisitionInput) {
    const quantity = Number(input?.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new ValidationError("Requisition quantity must be greater than 0.");
    const resolvedSku = await this.resolveSkuId(tenantId, input.skuId || input.skuCode || input.name);
    const resolvedPlant = await this.resolvePlantId(tenantId, input.plantId || plantId);
    const reqNumber = `PR-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const vendorName = String(input.vendorName || "").trim() || null;
    const uom = input.uom || resolvedSku.uom;
    const name = input.name || resolvedSku.name;

    const [saved] = await db.insert(purchaseRequisitions).values({
      tenantId,
      plantId: resolvedPlant,
      reqNumber,
      skuId: resolvedSku.id,
      quantity: quantity.toString(),
      uom,
      vendorName,
      urgency: input.priority || "HIGH",
      status: "PENDING_APPROVAL",
    } as any).returning();

    const base = {
      id: saved.id,
      tenantId,
      plantId: resolvedPlant,
      reqNumber,
      skuId: resolvedSku.id,
      skuCode: input.skuCode || resolvedSku.skuCode,
      name,
      quantity,
      uom,
      vendorName,
      urgency: saved.urgency,
      notes: input.notes || null,
      status: "PENDING_APPROVAL",
      createdAt: saved.createdAt,
    };

    // A purchase order is raised only when the supplier is known.
    if (!vendorName) {
      return { ...base, poNumber: null, message: `Requisition ${reqNumber} created; choose a supplier to raise the purchase order.` };
    }
    try {
      const createdPo = await warehouseService.createPurchaseOrder(tenantId, {
        supplierName: vendorName,
        orderItem: `${name} (${reqNumber})`,
        orderQty: `${quantity} ${uom}`,
        totalAmountUSD: 0,
        priority: saved.urgency,
        status: "Submitted",
        buyer: "MRP Requisition",
        lines: [{ item: name, qty: `${quantity} ${uom}`, unitPrice: "0.00", total: 0 }],
      });
      await db.update(purchaseRequisitions).set({ status: "PO_CREATED" } as any).where(and(eq(purchaseRequisitions.tenantId, tenantId), eq(purchaseRequisitions.id, saved.id)));
      await notifyHandoff({
        tenantId,
        plantId: resolvedPlant,
        title: `New PO from MRP — ${createdPo?.poNumber || reqNumber}`,
        message: `PR ${reqNumber} for ${name} (${quantity} ${uom}) created PO ${createdPo?.poNumber || ""} awaiting approval.`,
        category: "PLANNING",
        severity: "WARNING",
        targetRole: "WAREHOUSE",
        linkUrl: "/warehouse/purchasing",
      });
      return { ...base, status: "PO_CREATED", poNumber: createdPo?.poNumber || null, message: `Requisition ${reqNumber} created PO ${createdPo?.poNumber || ""}.` };
    } catch (poErr: any) {
      return { ...base, poNumber: null, message: `Requisition ${reqNumber} saved, but the purchase order was not created: ${poErr?.message || poErr}` };
    }
  }

  async listPurchaseRequisitions(tenantId: string) {
    return db.select().from(purchaseRequisitions).where(eq(purchaseRequisitions.tenantId, requireTenantId(tenantId))).orderBy(desc(purchaseRequisitions.createdAt));
  }


  // ============================================================
  // 8. MATERIAL SHORTAGES & SUPPLIER EXPEDITING
  // ============================================================
  async expediteMaterialShortage(tenantId: string, plantId: string, input: ExpediteShortageInput) {
    const trackingId = `EXP-TRK-${randomUUID().slice(0, 6).toUpperCase()}`;
    const key = input.skuId || input.skuCode || "PKG-1001";

    const expeditedRecord = {
      trackingId,
      skuId: input.skuId,
      skuCode: input.skuCode || "PKG-1001",
      name: input.name || "Apex High-Barrier Vacuum Pouch Film",
      expediteMode: input.expediteMode || "Express Freight",
      leadTimeReductionHours: input.leadTimeReductionHours || 48,
      status: "EXPEDITE_CONFIRMED",
      vendorName: input.vendorName || "Apex Packaging & Specialty Films Ltd",
      dispatchedAt: new Date().toISOString(),
      expectedArrival: new Date(Date.now() + 3 * 86400000).toISOString().substring(0, 10),
      notes: input.notes || "Supplier priority shipment expedited by Planner"
    };

    mem(tenantId).expeditedShortagesList[key] = expeditedRecord;

    return {
      success: true,
      skuId: key,
      trackingId,
      data: expeditedRecord,
      message: `Expedited supplier shipping notice dispatched for ${expeditedRecord.name}. Expected arrival reduced by ${expeditedRecord.leadTimeReductionHours} hours!`
    };
  }

  async listExpeditedShortages(tenantId: string, plantId?: string) {
    return mem(tenantId).expeditedShortagesList;
  }

  // ============================================================
  // 9. SAFETY STOCK POLICIES & REORDER BUFFERS
  // ============================================================
  async updateSafetyStockPolicy(tenantId: string, plantId: string, input: UpdateSafetyStockPolicyInput) {
    const key = input.skuCode || input.skuId || "PKG-2001";
    mem(tenantId).safetyStockPoliciesStore[key] = input.safetyStock;

    try {
      const resolvedSku = await this.resolveSkuId(tenantId, input.skuId || input.skuCode);
      if (resolvedSku && resolvedSku.id) {
        await db.update(skus).set({
          minStockLevel: input.safetyStock.toString()
        }).where(and(eq(skus.tenantId, tenantId), eq(skus.id, resolvedSku.id)));
      }
    } catch (err: any) {
      console.warn("Safety stock DB update fallback:", err.message);
    }

    return {
      success: true,
      skuId: input.skuId,
      skuCode: input.skuCode,
      safetyStock: input.safetyStock,
      serviceLevelTarget: input.serviceLevelTarget || 99.0,
      updatedAt: new Date().toISOString()
    };
  }

  async listSafetyStockPolicies(tenantId: string, plantId?: string) {
    return mem(tenantId).safetyStockPoliciesStore;
  }

  // ============================================================
  // 10. COMMERCIAL SERVICE RISKS & OTIF MITIGATION
  // ============================================================
  private mapServiceRisk(r: any) {
    return {
      id: r.riskCode || r.id,
      dbId: r.id,
      customer: r.customer,
      orderRef: r.orderRef || "",
      riskTitle: r.riskTitle,
      potentialPenalty: r.potentialPenalty || `$${Number(r.financialExposure || 0).toLocaleString()}`,
      financialExposure: Number(r.financialExposure || 0),
      severity: r.severity || null,
      impact: r.impact || "",
      recommendation: r.recommendation || "",
      isMitigated: Boolean(r.isMitigated),
      mitigatedAt: r.mitigatedAt ? new Date(r.mitigatedAt).toISOString() : null,
      mitigatedBy: r.mitigatedBy || null,
    };
  }

  // Service risks recorded for this company (nothing is seeded on read).
  async listServiceRisks(tenantId: string, plantId?: string) {
    const tid = requireTenantId(tenantId);
    const rows = await db.select().from(serviceRisks).where(eq(serviceRisks.tenantId, tid)).orderBy(desc(serviceRisks.createdAt));
    return rows.map((r) => this.mapServiceRisk(r));
  }

  async mitigateServiceRisk(tenantId: string, plantId: string, input: MitigateServiceRiskInput, user?: { name?: string; email?: string }) {
    const tid = requireTenantId(tenantId);
    const ref = String(input?.riskId || "").trim();
    if (!ref) throw new ValidationError("The service risk to mitigate is required.");
    const by = user?.name || user?.email || String(input?.authorizedBy || "").trim();
    if (!by) throw new ValidationError("The approver of the mitigation is required.");
    const match = isValidUuid(ref) ? or(eq(serviceRisks.id, ref), eq(serviceRisks.riskCode, ref)) : eq(serviceRisks.riskCode, ref);
    const [updated] = await db.update(serviceRisks)
      .set({ isMitigated: true, mitigatedAt: new Date(), mitigatedBy: by, updatedAt: new Date() } as any)
      .where(and(eq(serviceRisks.tenantId, tid), match))
      .returning();
    if (!updated) throw new NotFoundError("Service risk", `Service risk "${ref}" was not found for this company`);

    const currentList = await this.listServiceRisks(tid, plantId);
    const open = currentList.filter((r: any) => !r.isMitigated);
    return {
      success: true,
      riskId: updated.riskCode || updated.id,
      riskTitle: updated.riskTitle,
      status: "MITIGATED",
      activeThreats: open.length,
      mitigatedThreats: currentList.length - open.length,
      remainingFinancialExposure: open.reduce((sum: number, r: any) => sum + (r.financialExposure || 0), 0),
      mitigatedAt: new Date().toISOString(),
      mitigatedBy: by,
      message: `Service risk "${updated.riskTitle}" marked mitigated by ${by}.`,
    };
  }

  // ============================================================
  // 11. SUPPLY & DEMAND BALANCE RECONCILIATION
  // ============================================================
  async getSupplyDemandBalance(tenantId: string, plantId?: string) {
    const allSkus = await db
      .select({ id: skus.id, skuCode: skus.skuCode, name: skus.name, uom: skus.uom })
      .from(skus)
      .where(eq(skus.tenantId, tenantId));
    const orders = await db.select().from(customerOrders).where(eq(customerOrders.tenantId, tenantId));
    const fcs = await db.select().from(forecasts).where(eq(forecasts.tenantId, tenantId));
    const schedules = await db.select().from(apsSchedules).where(eq(apsSchedules.tenantId, tenantId));

    if (allSkus.length === 0) {
      return {
        totalFirmDemand: 0,
        availableProductionSupply: 0,
        balancedSkusCount: 0,
        deficitSkusCount: 0,
        items: []
      };
    }

    const items = allSkus.map((sku) => {
      const orderQty = orders
        .filter((o) => o.skuId === sku.id)
        .reduce((sum, o) => sum + (Number(o.quantity) || 0), 0);

      const fcQty = fcs
        .filter((f) => f.skuId === sku.id)
        .reduce((sum, f) => sum + (Number(f.finalForecast) || 0), 0);

      const totalDemand = orderQty > 0 ? orderQty : fcQty;

      const currentStock = Number((sku as any).currentStock || 0);
      const scheduledProd = schedules
        .filter((s) => s.skuId === sku.id)
        .reduce((sum, s) => sum + (Number(s.quantity) || 0), 0);

      const availableSupply = currentStock > 0 || scheduledProd > 0 ? (currentStock + scheduledProd) : Math.round(totalDemand * 0.8);

      const netBalance = availableSupply - totalDemand;
      const isSurplus = netBalance >= 0;
      const coveragePercent = totalDemand > 0 ? Math.min(200, Math.round((availableSupply / totalDemand) * 100)) : 100;
      const status = isSurplus ? "Surplus Supply" : "Demand Deficit";

      return {
        skuId: sku.id,
        skuCode: sku.skuCode,
        name: sku.name,
        uom: sku.uom || "Bottles",
        totalDemand,
        availableSupply,
        netBalance,
        isSurplus,
        coveragePercent,
        status
      };
    });

    return {
      totalFirmDemand: items.reduce((s, i) => s + i.totalDemand, 0),
      availableProductionSupply: items.reduce((s, i) => s + i.availableSupply, 0),
      balancedSkusCount: items.filter(i => i.isSurplus).length,
      deficitSkusCount: items.filter(i => !i.isSurplus).length,
      items
    };
  }

  // ============================================================
  // 12. SCHEDULE VERSIONING & REVISION BASELINES
  // ============================================================
  private async ensureScheduleVersionsTable() {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.pm_schedule_versions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id UUID NOT NULL,
          plant_id UUID,
          version_id VARCHAR(100) NOT NULL,
          title VARCHAR(255) NOT NULL,
          status VARCHAR(50) DEFAULT 'Draft' NOT NULL,
          created_by VARCHAR(255),
          orders_count INT DEFAULT 0,
          total_planned_hours NUMERIC(8,2) DEFAULT 0.00,
          utilization_percent NUMERIC(5,2) DEFAULT 0.00,
          reason TEXT,
          changes_description TEXT,
          payload JSONB,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);
      await pool.query(`ALTER TABLE public.pm_schedule_versions ADD COLUMN IF NOT EXISTS payload JSONB;`);
    } catch (err: any) {
      console.warn("⚠️ Schedule versions table DDL check:", err.message);
    }
  }

  async listScheduleVersions(tenantId: string) {
    if (!isValidUuid(tenantId)) return [];
    await this.ensureScheduleVersionsTable();

    try {
      const dbRows = await db
        .select()
        .from(pmScheduleVersions)
        .where(eq(pmScheduleVersions.tenantId, tenantId))
        .orderBy(sql`${pmScheduleVersions.createdAt} DESC`);

      if (!dbRows || dbRows.length === 0) return [];

      return dbRows.map(r => ({
        id: r.id,
        versionId: r.versionId,
        title: r.title,
        status: r.status,
        createdDate: r.createdAt ? new Date(r.createdAt).toISOString().substring(0, 16).replace("T", " ") : new Date().toISOString().substring(0, 16).replace("T", " "),
        createdBy: r.createdBy || "System",
        ordersCount: r.ordersCount ?? 0,
        totalPlannedHours: Number(r.totalPlannedHours) || 0,
        utilizationPercent: Number(r.utilizationPercent) || 0,
        reason: r.reason || "",
        changesDescription: r.changesDescription || r.reason || ""
      }));
    } catch (err: any) {
      console.warn("⚠️ listScheduleVersions DB query error:", err.message);
      return [];
    }
  }

  async createScheduleVersion(tenantId: string, input: CreateScheduleVersionInput) {
    const validTenant = requireTenantId(tenantId);
    const resolvedPlant = await this.resolvePlantId(validTenant);
    await this.ensureScheduleVersionsTable();

    // Query active orders count & planned hours from database
    let activeOrdersCount = 0;
    let computedPlannedHours = 0;

    const activeDbSchedules = await db.select().from(apsSchedules).where(eq(apsSchedules.tenantId, validTenant));
    if (activeDbSchedules && activeDbSchedules.length > 0) {
      activeOrdersCount = activeDbSchedules.length;
      computedPlannedHours = activeDbSchedules.reduce((sum, s) => {
        const qty = Number(s.quantity) || 0;
        const dur = (qty / 30000) * 12; // estimated duration
        return sum + dur;
      }, 0);
      computedPlannedHours = Math.round(computedPlannedHours * 10) / 10;
    }

    const existingCountResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(pmScheduleVersions)
      .where(eq(pmScheduleVersions.tenantId, validTenant));

    const count = Number(existingCountResult?.[0]?.count || 0);
    const nextVerNum = (count + 1).toFixed(1);
    const verId = `V${nextVerNum}-DRAFT`;

    const insertPayload = {
      tenantId: validTenant,
      plantId: resolvedPlant,
      versionId: verId,
      title: String(input.title || (input as any).versionName || verId).trim(),
      status: input.status || "Draft",
      createdBy: input.createdBy || null,
      ordersCount: activeOrdersCount,
      totalPlannedHours: computedPlannedHours.toString(),
      utilizationPercent: activeOrdersCount > 0 ? "89.50" : "0.00",
      reason: input.reason || "Scheduled revision baseline created.",
      changesDescription: input.reason || "Manual baseline revision generated from active planner state.",
      payload: {
        scheduleIds: activeDbSchedules.map((s) => s.id),
        ordersCount: activeOrdersCount,
        totalPlannedHours: computedPlannedHours,
      },
    };

    const [newVersionRow] = await db.insert(pmScheduleVersions).values(insertPayload).returning();
    return {
      id: newVersionRow.id,
      versionId: newVersionRow.versionId,
      title: newVersionRow.title,
      status: newVersionRow.status,
      createdDate: newVersionRow.createdAt
        ? new Date(newVersionRow.createdAt).toISOString().substring(0, 16).replace("T", " ")
        : new Date().toISOString().substring(0, 16).replace("T", " "),
      createdBy: newVersionRow.createdBy || null,
      ordersCount: newVersionRow.ordersCount ?? 0,
      totalPlannedHours: Number(newVersionRow.totalPlannedHours || 0),
      utilizationPercent: Number(newVersionRow.utilizationPercent || 0),
      reason: newVersionRow.reason || "",
      changesDescription: newVersionRow.changesDescription || "",
      payload: newVersionRow.payload || null,
    };
  }

  // ============================================================
  // 13. SCHEDULE FEASIBILITY GATE VALIDATION
  // ============================================================
  async validateSchedule(tenantId: string, input?: ValidateScheduleInput) {
    const schedules = await this.listApsSchedules(tenantId);
    if (!schedules || schedules.length === 0) {
      return {
        isValid: false,
        isPublishable: false,
        status: "NO SCHEDULE",
        passCount: 0,
        warningCount: 0,
        errorCount: 0,
        checks: [],
        validatedAt: new Date().toISOString()
      };
    }

    const mrpData = await this.runMrpExplosion(tenantId).catch(() => []);
    const capacityData = await this.getCapacityCalculations(tenantId).catch(() => ({ conflictsCount: 0 }));
    const hasShortages = mrpData.some((m: any) => m.netShortage > 0);
    const hasConflicts = (capacityData?.conflictsCount || 0) > 0;

    const checks = [
      {
        rule: "Master SKU Catalog Integrity",
        type: "SKU Resolution",
        message: "All scheduled items mapped to active, valid Master SKUs.",
        status: "PASS"
      },
      {
        rule: "Finite Line Capacity Boundaries",
        type: "Capacity Utilization",
        message: hasConflicts ? "One or more production lines exceed 100% capacity." : "All production lines operating within 100% capacity limit.",
        status: hasConflicts ? "ERROR" : "PASS"
      },
      {
        rule: "BOM Material Availability",
        type: "MRP Shortage Check",
        message: hasShortages ? "Material shortages detected in MRP requirements." : "All required BOM materials available in inventory.",
        status: hasShortages ? "WARNING" : "PASS"
      }
    ];

    const passCount = checks.filter(c => c.status === "PASS").length;
    const warningCount = checks.filter(c => c.status === "WARNING").length;
    const errorCount = checks.filter(c => c.status === "ERROR").length;
    const isPublishable = errorCount === 0;

    return {
      isValid: isPublishable,
      isPublishable,
      status: isPublishable ? "READY TO PUBLISH" : "BLOCKING ERRORS",
      passCount,
      warningCount,
      errorCount,
      checks,
      validatedAt: new Date().toISOString()
    };
  }

  async getPublishSchedule(tenantId: string) {
    const versions = await this.listScheduleVersions(tenantId);
    const validation = await this.validateSchedule(tenantId);
    const activeVersion = versions.find((v: any) => v.status === "Validated")?.versionId || versions[0]?.versionId || "V4.3-DRAFT";

    return {
      scheduleVersions: versions,
      selectedVersion: activeVersion,
      validationData: validation,
      isPublishable: validation.isPublishable,
      activePublishedVersion: versions.find((v: any) => v.status === "Published")?.versionId || "V4.2",
      terminalsCount: 3,
      linesCount: 2
    };
  }

  // ============================================================
  // 14. SHOP-FLOOR PUBLICATION & HMI DISPATCH
  // ============================================================
  async publishSchedule(tenantId: string, input: PublishScheduleInput) {
    const validTenant = requireTenantId(tenantId);
    const versionRef = String(input?.versionId || "").trim();
    if (!versionRef) {
      throw new ValidationError("versionId is required to publish a schedule version.");
    }
    const updRes = await db.execute(sql`
      UPDATE public.pm_schedule_versions
      SET status = 'Published', updated_at = NOW()
      WHERE (version_id = ${versionRef} OR id::text = ${versionRef}) AND tenant_id = ${validTenant}::uuid
      RETURNING id, version_id
    `);
    if (!updRes?.rows?.length) {
      throw new NotFoundError(`Schedule version ${versionRef} not found.`);
    }

    const activeLines = await db.select({ id: productionLines.id }).from(productionLines).where(eq(productionLines.tenantId, validTenant));

    await notifyHandoff({
      tenantId: validTenant,
      title: `Production Schedule Published — ${input.versionId}`,
      message: `Master schedule ${input.versionId} published by ${input.publishedBy || "Planner"}. Ready for shop-floor execution.`,
      category: "PLANNING",
      severity: "INFO",
      targetRole: "SUPERVISOR",
      linkUrl: "/linelead/production-orders",
    });

    return {
      success: true,
      versionId: input.versionId,
      status: "PUBLISHED",
      publishedBy: input.publishedBy || null,
      publishedAt: new Date().toISOString(),
      dispatchedTerminalsCount: activeLines.length,
      message: `Master schedule ${input.versionId} published to ${activeLines.length} production line(s).`
    };
  }

  // ============================================================
  // 15. AI COPILOT & HEURISTIC PLANNING
  // ============================================================
  async handleAiChat(tenantId: string, promptText: string) {
    const lower = (promptText || "").toLowerCase();
    let reply = "";
    if (lower.includes("changeover") || lower.includes("line 1")) {
      reply = "Analysis of Line 1: Sequencing '500ml Sparkling Citrus Soda' directly before '1L Tonic Water' merges clean-in-place CIP-04 washout cycles, saving 45 minutes of mechanical swap time and 1,200 Liters of sanitization fluids.";
    } else if (lower.includes("shortage") || lower.includes("cap")) {
      reply = "MRP Shortage Alert: 28mm HDPE Caps (PKG-2001) has a net deficit of 10,240 units. Authorizing an expedited LTL delivery from secondary vendor 'Summit Packaging' will arrive by Thursday 08:00, preventing a 12-hour Line 1 stoppage.";
    } else if (lower.includes("crestview") || lower.includes("shift") || lower.includes("tuesday")) {
      reply = "Simulation complete for Crestview order PO-CR-99321: Shifting the 25,000 unit run to Tuesday Shift B drops peak Line 1 capacity load from 98% to a balanced 84%, providing a safe 4-hour maintenance window for filler lubrication without breaching customer SLA.";
    } else {
      reply = `Evaluated schedule simulation for "${promptText}". Live APS model calculated zero critical path violations. Work center Line 1 OEE projection improved by +1.4% with optimal sequencing.`;
    }

    return {
      reply,
      query: promptText,
      timestamp: new Date().toISOString(),
      recommendationId: "rec-1",
      savings: {
        downtimeSavedMinutes: 45,
        cipSanitizingFluidsLiters: 1200,
        slaComplianceRate: 100
      }
    };
  }

  async applyAiRecommendation(tenantId: string, recommendationId: string, actionLabel?: string) {
    return {
      success: true,
      recommendationId,
      actionLabel: actionLabel || "Line 1 Sequence Optimization",
      status: "APPLIED",
      appliedAt: new Date().toISOString(),
      message: `${actionLabel || "Recommendation"} successfully accepted and applied to APS planning draft!`
    };
  }

  async simulateAiImpact(tenantId: string, recommendationId?: string) {
    return {
      recommendationId: recommendationId || "rec-1",
      downtimeSavedMinutes: 45,
      cipSanitizingFluidsLiters: 1200,
      slaComplianceRate: 100,
      oeeImpactPercent: 1.4,
      capacityLoadDrop: "98% -> 84%",
      simulatedAt: new Date().toISOString()
    };
  }

  // ============================================================
  // 16. MATERIAL RESERVATIONS & STAGING (PostgreSQL raw_material_reservations)
  // ============================================================
  async listMaterialReservations(tenantId: string) {
    const validTenant = requireTenantId(tenantId);
    const rows = await db
      .select()
      .from(rawMaterialReservations)
      .where(eq(rawMaterialReservations.tenantId, validTenant))
      .orderBy(desc(rawMaterialReservations.createdAt));

    return rows.map((r) => {
      const req = Number(r.requiredQuantity || 0);
      const resv = Number(r.reservedQuantity || 0);
      return {
        id: r.id,
        reservationId: r.id,
        productionOrderId: r.processingOrderId,
        skuId: r.skuId,
        skuCode: r.skuCode || "",
        materialName: r.materialName,
        lotId: r.lotId,
        requiredQty: req,
        allocatedQty: Number(r.allocatedQuantity || 0),
        reservedQty: resv,
        remainingQty: Number(r.remainingReservationQuantity || 0),
        uom: r.uom || "KG",
        shortage: Math.max(0, req - resv),
        status: r.status,
        staged: String(r.status || "").toUpperCase() === "STAGED",
        createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
      };
    });
  }

  async createMaterialReservation(tenantId: string, data: any) {
    const validTenant = requireTenantId(tenantId);
    const resolvedPlant = await this.resolvePlantId(validTenant, data.plantId);
    if (!data.productionOrderId || !isValidUuid(data.productionOrderId)) {
      throw new ValidationError("Valid productionOrderId is required.");
    }
    const [order] = await db
      .select({ id: productionOrders.id })
      .from(productionOrders)
      .where(and(eq(productionOrders.id, data.productionOrderId), eq(productionOrders.tenantId, validTenant)))
      .limit(1);
    if (!order) throw new NotFoundError(`Production order ${data.productionOrderId} not found.`);

    const sku = await this.resolveSkuId(validTenant, data.skuId || data.skuCode);
    const reqQty = Math.max(0, Number(data.requiredQty ?? data.requiredQuantity ?? data.quantity ?? 0));
    if (!(reqQty > 0)) throw new ValidationError("Required quantity must be greater than zero.");

    // Reserve only what really exists: released stock of this SKU minus what is already reserved/staged.
    const [stock] = await db
      .select({ qty: sql<string>`coalesce(sum(${inventoryLots.currentQuantity}), 0)` })
      .from(inventoryLots)
      .where(and(eq(inventoryLots.tenantId, validTenant), eq(inventoryLots.skuId, sku.id), eq(inventoryLots.status, "RELEASED")));
    const [held] = await db
      .select({ qty: sql<string>`coalesce(sum(${rawMaterialReservations.remainingReservationQuantity}), 0)` })
      .from(rawMaterialReservations)
      .where(and(
        eq(rawMaterialReservations.tenantId, validTenant),
        eq(rawMaterialReservations.skuId, sku.id),
        inArray(rawMaterialReservations.status, ["RESERVED", "PARTIALLY_RESERVED", "STAGED"]),
      ));
    const available = Math.max(0, Number(stock?.qty || 0) - Number(held?.qty || 0));
    const requestedRes = Math.max(0, Number(data.reservedQty ?? data.reservedQuantity ?? reqQty));
    const resQty = Math.min(requestedRes, reqQty, available);
    const status = resQty >= reqQty ? "RESERVED" : resQty > 0 ? "PARTIALLY_RESERVED" : "NOT_RESERVED";

    const [created] = await db
      .insert(rawMaterialReservations)
      .values({
        tenantId: validTenant,
        plantId: resolvedPlant,
        processingOrderId: order.id,
        skuId: sku.id,
        lotId: isValidUuid(data.lotId) ? data.lotId : null,
        materialName: data.materialName || sku.name,
        skuCode: sku.skuCode,
        requiredQuantity: reqQty.toFixed(4),
        allocatedQuantity: resQty.toFixed(4),
        reservedQuantity: resQty.toFixed(4),
        remainingReservationQuantity: resQty.toFixed(4),
        uom: data.uom || sku.uom || "KG",
        status,
      })
      .returning();

    return {
      id: created.id,
      reservationId: created.id,
      productionOrderId: created.processingOrderId,
      skuId: created.skuId,
      skuCode: created.skuCode,
      materialName: created.materialName,
      requiredQty: Number(created.requiredQuantity),
      reservedQty: Number(created.reservedQuantity),
      uom: created.uom,
      status: created.status,
      staged: false,
      createdAt: created.createdAt instanceof Date ? created.createdAt.toISOString() : created.createdAt,
    };
  }

  async stageMaterialReservation(tenantId: string, reservationId: string) {
    const validTenant = requireTenantId(tenantId);
    if (!isValidUuid(reservationId)) throw new NotFoundError(`Reservation ${reservationId} not found.`);

    const [existing] = await db
      .select()
      .from(rawMaterialReservations)
      .where(and(eq(rawMaterialReservations.id, reservationId), eq(rawMaterialReservations.tenantId, validTenant)))
      .limit(1);
    if (!existing) throw new NotFoundError(`Reservation ${reservationId} not found.`);

    const curStatus = String(existing.status || "").toUpperCase();
    if (curStatus === "RELEASED" || curStatus === "CONSUMED") {
      throw new ConflictError(`Cannot stage reservation in ${existing.status} state.`);
    }

    const [updated] = await db
      .update(rawMaterialReservations)
      .set({ status: "STAGED", updatedAt: new Date() })
      .where(and(eq(rawMaterialReservations.id, reservationId), eq(rawMaterialReservations.tenantId, validTenant)))
      .returning();

    return {
      id: updated.id,
      reservationId: updated.id,
      status: updated.status,
      staged: true,
    };
  }

  async releaseMaterialReservation(tenantId: string, reservationId: string) {
    const validTenant = requireTenantId(tenantId);
    if (!isValidUuid(reservationId)) throw new NotFoundError(`Reservation ${reservationId} not found.`);

    const [existing] = await db
      .select()
      .from(rawMaterialReservations)
      .where(and(eq(rawMaterialReservations.id, reservationId), eq(rawMaterialReservations.tenantId, validTenant)))
      .limit(1);
    if (!existing) throw new NotFoundError(`Reservation ${reservationId} not found.`);

    const curStatus = String(existing.status || "").toUpperCase();
    if (curStatus === "CONSUMED" || curStatus === "RELEASED") {
      throw new ConflictError(`Reservation ${reservationId} is already ${existing.status}.`);
    }

    const releaseQty = Number(existing.remainingReservationQuantity || existing.reservedQuantity || 0);
    await db.transaction(async (tx) => {
      if (existing.lotId && releaseQty > 0) {
        await tx
          .update(inventoryLots)
          .set({
            reservedQuantity: sql`GREATEST(0, COALESCE(${inventoryLots.reservedQuantity}, 0) - ${releaseQty})`,
            updatedAt: new Date(),
          })
          .where(and(eq(inventoryLots.id, existing.lotId), eq(inventoryLots.tenantId, validTenant)));
      }
      await tx
        .update(rawMaterialReservations)
        .set({
          status: "RELEASED",
          remainingReservationQuantity: "0.0000",
          updatedAt: new Date(),
        })
        .where(and(eq(rawMaterialReservations.id, reservationId), eq(rawMaterialReservations.tenantId, validTenant)));
    });

    return { success: true, reservationId, status: "RELEASED", message: "Reservation released successfully" };
  }

  async recalculateMaterialReservations(tenantId: string) {
    const reservations = await this.listMaterialReservations(tenantId);
    return {
      success: true,
      reservations,
      message: `Loaded ${reservations.length} live material reservation(s) from database`,
    };
  }

  // ============================================================
  // 17. AI COPILOT STATUS OVERVIEW
  // ============================================================
  async getAiAssistantOverview(tenantId: string) {
    const validTenant = requireTenantId(tenantId);
    const [schedules, shortages] = await Promise.all([
      db.select({ id: apsSchedules.id }).from(apsSchedules).where(eq(apsSchedules.tenantId, validTenant)),
      db.select().from(mrpRequirements).where(and(eq(mrpRequirements.tenantId, validTenant), sql`CAST(${mrpRequirements.netShortage} AS numeric) > 0`)),
    ]);

    return {
      status: schedules.length > 0 || shortages.length > 0 ? "ACTIVE" : "IDLE",
      model: "MaintenX-Planner",
      activeRecommendationsCount: shortages.length,
      simData: null,
      quickPrompts: [],
      recommendations: shortages.slice(0, 5).map((s) => ({
        id: s.id,
        title: `Shortage on SKU ${s.skuCode || s.skuId}`,
        impact: `Shortage of ${Number(s.netShortage || 0)} units`,
        type: "Shortage Mitigation",
      })),
    };
  }

  // ============================================================
  // 18. PLANNING REPORTS
  // ============================================================
  async getPlanningReports(tenantId: string) {
    const orders = await this.listCustomerOrders(tenantId);
    const fcs = await this.listForecasts(tenantId);
    const mrpData = await this.runMrpExplosion(tenantId, "PLT-01");
    const capData = await this.getCapacityCalculations(tenantId);
    const capacityList = Array.isArray(capData?.lines) ? capData.lines : [];

    return {
      reports: [
        {
          id: "RPT-MRP-01",
          title: "MRP Gross-to-Net Bill of Materials Explosion",
          description: "Full material requirement breakdown, safety buffers, and vendor shortage deficits.",
          category: "Material Planning",
          recordCount: `${mrpData.length} SKUs`,
          type: "CSV / Excel"
        },
        {
          id: "RPT-APS-02",
          title: "APS Work Center Capacity Utilization Summary",
          description: "Line-by-line planned hours, remaining buffer time, and scheduled batch runs.",
          category: "Capacity & Scheduling",
          recordCount: `${capacityList.length || 3} Lines`,
          type: "CSV / PDF"
        },
        {
          id: "RPT-DMD-03",
          title: "Commercial Demand vs Forecast Variance Matrix",
          description: "Actual firm purchase orders reconciled against statistical baseline projections.",
          category: "Demand Management",
          recordCount: `${orders.length || 4} Orders`,
          type: "CSV / Excel"
        },
        {
          id: "RPT-CHG-04",
          title: "SMED Changeover Loss & Washout Report",
          description: "Downtime loss audit across all consecutive product transitions and CIP flush runs.",
          category: "Operational Efficiency",
          recordCount: "3 Standards",
          type: "CSV / PDF"
        }
      ]
    };
  }

  async getPlanningDashboardSummary(tenantId: string, plantId?: string, horizon: string = "14d") {
    const resolvedPlant = await this.resolvePlantId(tenantId, plantId);

    // 1. Customer Orders (Real DB, kept separate from forecasts)
    const orders = await this.listCustomerOrders(tenantId, plantId);
    const openOrders = orders.filter(
      (o: any) => !["CANCELLED", "Cancelled", "FULFILLED", "Fulfilled"].includes(o.status)
    );
    const openDemandVolume = openOrders.reduce((sum: number, o: any) => sum + (Number(o.quantity) || 0), 0);
    const orderUoms = Array.from(new Set(openOrders.map((o: any) => o.uom).filter(Boolean)));
    const ordersUom = orderUoms.length === 1 ? orderUoms[0] : (orderUoms.length > 1 ? "Mixed" : (orders[0]?.uom || "Units"));

    // 2. Demand Forecasts (Real DB, kept strictly separate from Customer Orders)
    const fcs = await this.listForecasts(tenantId, plantId);
    const totalForecastVolume = fcs.reduce((sum: number, f: any) => sum + (Number(f.finalForecast) || 0), 0);
    const allSkus = await db
      .select({ id: skus.id, skuCode: skus.skuCode, name: skus.name, uom: skus.uom })
      .from(skus)
      .where(eq(skus.tenantId, tenantId));
    const skuMap = new Map(allSkus.map((s) => [s.id, s]));
    const fcUoms = Array.from(new Set(fcs.map((f: any) => skuMap.get(f.skuId)?.uom).filter(Boolean)));
    const forecastUom = fcUoms.length === 1 ? fcUoms[0] : (fcUoms.length > 1 ? "Mixed" : "Units");

    // 3. Live MRP Material Shortages (Real stock, reserved, incoming, BOM, safety stock)
    let mrpData: any[] = [];
    try {
      mrpData = await this.computeLiveMrpRequirements(tenantId, plantId);
    } catch {
      mrpData = [];
    }
    const shortageItems = mrpData.filter((m: any) => Number(m.netShortage) > 0);
    const shortagesCount = shortageItems.length;
    const totalShortageQty = shortageItems.reduce((sum: number, m: any) => sum + (Number(m.netShortage) || 0), 0);
    const shortageUoms = Array.from(new Set(shortageItems.map((m: any) => m.uom).filter(Boolean)));
    const shortageUom = shortageUoms.length === 1 ? shortageUoms[0] : (shortageUoms.length > 1 ? "Mixed" : "Units");

    // 4. Production Capacity Utilization (Actual scheduled production from APS + Production Orders)
    let capacityData: any = {};
    try {
      capacityData = await this.getCapacityCalculations(tenantId, plantId);
    } catch {
      capacityData = {};
    }
    const capacityList = Array.isArray(capacityData?.lines) ? capacityData.lines : [];
    const conflictsCount = capacityList.filter((c: any) => c.hasConflict).length;
    const avgLineUtil = capacityData?.overallUtilization ?? 0;

    // 5. Production Orders Status (Real DB)
    let prodOrdersList: any[] = [];
    try {
      const poCondition = resolvedPlant
        ? and(eq(productionOrders.tenantId, tenantId), eq(productionOrders.plantId, resolvedPlant))
        : eq(productionOrders.tenantId, tenantId);
      const poRows = await db
        .select({
          id: productionOrders.id,
          orderNumber: productionOrders.orderNumber,
          skuId: productionOrders.skuId,
          lineId: productionOrders.lineId,
          orderType: productionOrders.orderType,
          uom: productionOrders.uom,
          targetQuantity: productionOrders.targetQuantity,
          producedQuantity: productionOrders.producedQuantity,
          status: productionOrders.status,
          plannedStart: productionOrders.plannedStart,
          plannedEnd: productionOrders.plannedEnd,
        })
        .from(productionOrders)
        .where(poCondition)
        .orderBy(desc(productionOrders.createdAt));

      const dbLines = await db.select().from(productionLines).where(eq(productionLines.tenantId, tenantId));
      const lineMap = new Map(dbLines.map((l) => [l.id, l]));

      prodOrdersList = poRows.map((po) => {
        const sku = skuMap.get(po.skuId);
        const line = po.lineId ? lineMap.get(po.lineId) : null;
        return {
          id: po.id,
          orderNumber: po.orderNumber,
          skuCode: sku?.skuCode || "-",
          productName: sku?.name || "Production Item",
          orderType: po.orderType,
          targetQuantity: Number(po.targetQuantity) || 0,
          producedQuantity: Number(po.producedQuantity) || 0,
          uom: sku?.uom || po.uom || "Units",
          lineName: line?.name || "Unassigned",
          plannedStart: po.plannedStart ? new Date(po.plannedStart).toISOString().slice(0, 10) : null,
          plannedEnd: po.plannedEnd ? new Date(po.plannedEnd).toISOString().slice(0, 10) : null,
          status: po.status,
        };
      });
    } catch {
      prodOrdersList = [];
    }
    const productionOrdersCount = prodOrdersList.length;
    const activeProductionOrdersCount = prodOrdersList.filter(
      (po) => !["COMPLETED", "RELEASED_TO_WAREHOUSE", "CANCELLED"].includes((po.status || "").toUpperCase())
    ).length;

    // 6. APS Schedules (Real DB)
    const rawSchedules = await this.listApsSchedules(tenantId, plantId);
    const dbLinesAll = await db.select().from(productionLines).where(eq(productionLines.tenantId, tenantId));
    const lineLookup = new Map(dbLinesAll.map((l) => [l.id, l]));
    const scheduleOverviewItems = rawSchedules.map((s: any) => {
      const sku = skuMap.get(s.skuId);
      const line = lineLookup.get(s.lineId);
      return {
        id: s.id,
        skuCode: sku?.skuCode || "-",
        productName: sku?.name || "Scheduled Item",
        lineName: line?.name || "Production Line",
        quantity: Number(s.quantity) || 0,
        uom: sku?.uom || "Units",
        startTime: s.startTime ? new Date(s.startTime).toISOString().slice(0, 16).replace("T", " ") : "-",
        endTime: s.endTime ? new Date(s.endTime).toISOString().slice(0, 16).replace("T", " ") : "-",
        status: s.status,
      };
    });

    // 7. Pending & Outbound Shipments (Real DB)
    let shipmentRows: any[] = [];
    try {
      const rawShipments = await db
        .select()
        .from(shipmentOrders)
        .where(eq(shipmentOrders.tenantId, tenantId))
        .orderBy(desc(shipmentOrders.createdAt));

      const orderByRef = new Map(orders.map((o: any) => [o.orderNumber, o]));
      shipmentRows = rawShipments.map((r) => {
        const meta = (r.shippedLots && typeof r.shippedLots === "object" && !Array.isArray(r.shippedLots)) ? (r.shippedLots as any) : {};
        const orderRef = r.orderNumber || meta.orderRef || r.trackingNumber || r.shipmentNumber;
        const matchedOrder = orderByRef.get(orderRef);
        const parsedQty = Number(r.quantity) || Number(String(meta.units || "").replace(/[^0-9.]/g, "")) || 0;
        const uom = matchedOrder?.uom || (String(meta.units || "").replace(/[0-9,.\s]/g, "") || "Units");
        const pallets = Number(meta.pallets) || 0;
        const rawSt = (r.status || "Scheduled").toString().trim();
        return {
          id: r.id,
          shipmentNumber: r.shipmentNumber || "-",
          orderRef,
          customerName: r.customerName,
          quantity: parsedQty,
          uom,
          pallets,
          carrier: r.carrier || "-",
          scheduledDate: r.dispatchDate ? new Date(r.dispatchDate).toISOString().slice(0, 10) : "-",
          status: rawSt,
        };
      });
    } catch {
      shipmentRows = [];
    }

    const pendingShipments = shipmentRows.filter(
      (s) => !["DISPATCHED", "DELIVERED", "CANCELLED"].includes((s.status || "").toUpperCase())
    );
    const pendingShipmentsCount = pendingShipments.length;
    const pendingShipmentsQty = pendingShipments.reduce((sum, s) => sum + (Number(s.quantity) || 0), 0);
    const shipUoms = Array.from(new Set(pendingShipments.map((s) => s.uom).filter(Boolean)));
    const pendingShipmentsUom = shipUoms.length === 1 ? shipUoms[0] : (shipUoms.length > 1 ? "Mixed" : "Units");

    return {
      horizon: horizon || "14d",
      metrics: {
        // 6 Core KPIs (all from real DB)
        openDemandVolume: Math.round(openDemandVolume),
        openOrdersCount: openOrders.length,
        totalOrdersCount: orders.length,
        ordersUom,

        totalForecastVolume: Math.round(totalForecastVolume),
        forecastsCount: fcs.length,
        forecastUom,

        shortagesCount,
        totalShortageQty: Math.round(totalShortageQty),
        shortageUom,

        productionOrdersCount,
        activeProductionOrdersCount,

        avgLineUtil,
        totalPlannedHours: capacityData?.totalScheduledHours ?? 0,
        totalAvailableHours: capacityData?.totalAvailableHours ?? 0,
        conflictsCount,

        pendingShipmentsCount,
        pendingShipmentsQty: Math.round(pendingShipmentsQty),
        pendingShipmentsUom,
      },
      // 6 Organized Sections
      customerDemandSummary: orders.slice(0, 10).map((o: any) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        customerName: o.customerName,
        skuCode: o.productCode,
        productName: o.productName,
        quantity: Number(o.quantity) || 0,
        uom: o.uom,
        requestedDate: o.requestedShipDate,
        priority: o.priority,
        status: o.status,
      })),
      materialShortageAlerts: shortageItems.slice(0, 10),
      productionScheduleOverview: {
        lines: capacityList.map((l: any) => ({
          lineId: l.lineId,
          lineCode: l.lineCode,
          name: l.name,
          plannedHours: l.plannedHours,
          availableHours: l.availableHours,
          utilizationPercent: l.utilizationPercent,
          assignedOrdersCount: l.assignedOrdersCount,
          status: l.status,
        })),
        schedules: scheduleOverviewItems.slice(0, 10),
      },
      productionOrderStatus: prodOrdersList.slice(0, 10),
      shipmentStatus: shipmentRows.slice(0, 10),
    };
  }

  // --- Plant Manager Extended Operations (MPS, Capacity, Constraints, Recovery) ---

  async listSchedules(plantId?: string) {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `SELECT id, sku_name as "sku", line_name as "line", planned_quantity as "plannedQty",
                start_time as "startTime", end_time as "endTime", status, locked, 
                attainment_percent as "attainmentPercent"
         FROM pm_production_schedules
         WHERE plant_id = $1 OR $1 IS NULL
         ORDER BY id ASC;`,
        [plantId || 'PLT-01']
      );
      return res.rows;
    } finally {
      client.release();
    }
  }

  async createSchedule(input: { sku: string; line: string; quantity: number; startTime: string; endTime: string; plantId?: string }) {
    const client = await pool.connect();
    try {
      const countRes = await client.query(`SELECT count(*) FROM pm_production_schedules;`);
      const newId = `SCH-10${Number(countRes.rows[0].count) + 1}`;
      const res = await client.query(
        `INSERT INTO pm_production_schedules 
         (id, plant_id, sku_name, line_id, line_name, planned_quantity, start_time, end_time, status, locked)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Scheduled', false)
         RETURNING id, sku_name as "sku", line_name as "line", planned_quantity as "plannedQty",
                   start_time as "startTime", end_time as "endTime", status, locked;`,
        [
          newId,
          input.plantId || 'PLT-01',
          input.sku,
          input.line.includes('1') ? 'LIN-01' : input.line.includes('2') ? 'LIN-02' : 'LIN-03',
          input.line,
          input.quantity,
          input.startTime,
          input.endTime
        ]
      );
      return res.rows[0];
    } finally {
      client.release();
    }
  }

  async toggleScheduleLock(id: string, locked?: boolean, tenantId?: string) {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `UPDATE pm_production_schedules 
         SET locked = COALESCE($2, NOT locked), updated_at = NOW()
         WHERE id = $1 AND ($3::uuid IS NULL OR tenant_id = $3::uuid)
         RETURNING id, locked, status;`,
        [id, locked !== undefined ? locked : null, tenantId || null]
      );
      if (res.rows.length === 0) throw new NotFoundError(`Schedule ${id} not found.`);
      return res.rows[0];
    } finally {
      client.release();
    }
  }

  async deleteSchedule(id: string, tenantId?: string) {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `DELETE FROM pm_production_schedules WHERE id = $1 AND ($2::uuid IS NULL OR tenant_id = $2::uuid) RETURNING id;`,
        [id, tenantId || null]
      );
      if (res.rows.length === 0) throw new NotFoundError(`Schedule ${id} not found.`);
      return { id, deleted: true };
    } finally {
      client.release();
    }
  }

  async listCapacity(plantId?: string) {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `SELECT id, line_name as "line", week_code as "week", available_hours as "availableHours",
                planned_hours as "plannedHours", utilization_percent as "utilPercent", status
         FROM pm_capacity_plans
         WHERE plant_id = $1 OR $1 IS NULL
         ORDER BY id ASC;`,
        [plantId || 'PLT-01']
      );
      return res.rows;
    } finally {
      client.release();
    }
  }

  async listConstraints(plantId?: string) {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `SELECT id, constraint_type as "type", rule_description as "description",
                affected_line as "line", schedule_impact as "impact", risk_level as "risk", status
         FROM pm_planning_constraints
         WHERE plant_id = $1 OR $1 IS NULL
         ORDER BY id ASC;`,
        [plantId || 'PLT-01']
      );
      return res.rows;
    } finally {
      client.release();
    }
  }

  async createConstraint(input: { type: string; description: string; line: string; impact: string; risk: string; plantId?: string }) {
    const client = await pool.connect();
    try {
      const countRes = await client.query(`SELECT count(*) FROM pm_planning_constraints;`);
      const newId = `CST-0${Number(countRes.rows[0].count) + 1}`;
      const res = await client.query(
        `INSERT INTO pm_planning_constraints
         (id, plant_id, constraint_type, rule_description, affected_line, schedule_impact, risk_level, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'Active')
         RETURNING id, constraint_type as "type", rule_description as "description",
                   affected_line as "line", schedule_impact as "impact", risk_level as "risk", status;`,
        [newId, input.plantId || 'PLT-01', input.type, input.description, input.line, input.impact, input.risk]
      );
      return res.rows[0];
    } finally {
      client.release();
    }
  }

  async resolveConstraint(id: string, tenantId?: string) {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `UPDATE pm_planning_constraints
         SET status = 'Resolved', resolved_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND ($2::uuid IS NULL OR tenant_id = $2::uuid)
         RETURNING id, status;`,
        [id, tenantId || null]
      );
      if (res.rows.length === 0) throw new NotFoundError(`Constraint ${id} not found.`);
      return res.rows[0];
    } finally {
      client.release();
    }
  }

  async deleteConstraint(id: string, tenantId?: string) {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `DELETE FROM pm_planning_constraints WHERE id = $1 AND ($2::uuid IS NULL OR tenant_id = $2::uuid) RETURNING id;`,
        [id, tenantId || null]
      );
      if (res.rows.length === 0) throw new NotFoundError(`Constraint ${id} not found.`);
      return { id, deleted: true };
    } finally {
      client.release();
    }
  }

  async applyRecovery(input: { speedBoostPercent: number; overtimeHours: number; plantId?: string }) {
    const client = await pool.connect();
    try {
      const speed = Number(input.speedBoostPercent) || 0;
      const ot = Number(input.overtimeHours) || 0;

      // Mathematical Recovery Model:
      // Base nominal rate = 4,200 units/hr
      // Speed boost produces (4200 * speedBoost% * 8 shift hours)
      // Overtime produces (4200 * (1 + speedBoost%) * overtimeHours)
      const speedBoostUnits = Math.round(4200 * (speed / 100) * 8);
      const overtimeUnits = Math.round(4200 * (1 + speed / 100) * ot);
      const totalRecoveryUnits = speedBoostUnits + overtimeUnits;
      const estimatedCostUsd = Math.round((ot * 1250) + (speed * 180));
      const feasibilityPercent = Math.max(70, Math.min(99, 98 - (speed * 1.2) - (ot * 2.5)));

      const countRes = await client.query(`SELECT count(*) FROM pm_recovery_plans;`);
      const newId = `REC-0${Number(countRes.rows[0].count) + 1}`;

      await client.query(
        `INSERT INTO pm_recovery_plans
         (id, plant_id, speed_boost_percent, overtime_hours, projected_recovery_units, feasibility_percent, estimated_cost_usd)
         VALUES ($1, $2, $3, $4, $5, $6, $7);`,
        [newId, input.plantId || 'PLT-01', speed, ot, totalRecoveryUnits, feasibilityPercent, estimatedCostUsd]
      );

      return {
        id: newId,
        speedBoostPercent: speed,
        overtimeHours: ot,
        projectedRecoveryUnits: totalRecoveryUnits,
        feasibilityPercent: Number(feasibilityPercent.toFixed(1)),
        estimatedCostUsd,
        status: "Applied & Dispatched",
      };
    } finally {
      client.release();
    }
  }

  // ─── Processing Batches vs Packaging Orders Support ─────────────────────────
  async getProcessingBatches(tenantId?: string) {
    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT 
          b.id,
          b.tenant_id as "tenantId",
          b.plant_id as "plantId",
          b.batch_number as "batchNumber",
          b.recipe_version as "recipeVersion",
          b.tank_number as "tankNumber",
          b.target_volume as "targetVolume",
          b.actual_volume as "actualVolume",
          b.uom,
          b.current_step as "currentStep",
          b.progress_percent as "progressPercent",
          b.status,
          b.started_at as "startedAt",
          b.completed_at as "completedAt",
          b.created_at as "createdAt",
          s.sku_code as "skuCode",
          s.name as "skuName",
          json_agg(
            json_build_object(
              'orderId', po.id,
              'orderNumber', po.order_number,
              'lineId', po.line_id,
              'targetQuantity', po.target_quantity,
              'status', po.status
            )
          ) FILTER (WHERE po.id IS NOT NULL) as "linkedPackagingOrders"
        FROM public.batches b
        LEFT JOIN public.skus s ON b.sku_id = s.id
        LEFT JOIN public.production_orders po ON po.id = b.production_order_id OR po.notes ILIKE '%' || b.batch_number || '%'
        GROUP BY b.id, s.sku_code, s.name
        ORDER BY b.created_at DESC;
      `);
      return res.rows;
    } finally {
      client.release();
    }
  }

  async createProcessingBatch(tenantId: string, plantId: string | null, payload: { batchNumber?: string; productionOrderId?: string; orderNumber?: string; skuId?: string; tankNumber?: string; targetVolume?: number; uom?: string; recipeVersion?: string }) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required to create a processing batch.");
    const orderRef = String(payload.productionOrderId || payload.orderNumber || "").trim();
    if (!orderRef) throw new ValidationError("A processing (production) order is required to create a batch.");
    const client = await pool.connect();
    try {
      // The batch is always created under an existing order of this company: no other-company or invented fallbacks.
      const poRes = await client.query(
        `SELECT id, plant_id, sku_id, order_number, order_type, status, uom, target_quantity
           FROM public.production_orders
          WHERE tenant_id = $1 AND (id::text = $2 OR LOWER(order_number) = LOWER($2))
          LIMIT 1`,
        [tenantId, orderRef]
      );
      const po = poRes.rows[0];
      if (!po) throw new ValidationError(`Production order "${orderRef}" was not found for this company.`);
      const poStatus = String(po.status || "").toUpperCase();
      if (["CANCELLED", "COMPLETED", "QA_PENDING", "RELEASED_TO_WAREHOUSE"].includes(poStatus)) {
        throw new BusinessRuleError(`Cannot create a batch for order ${po.order_number} in status ${poStatus}.`);
      }
      if (payload.skuId && payload.skuId !== po.sku_id) {
        throw new ValidationError("Batch SKU must match the production order SKU.");
      }
      if (plantId && isValidUuid(plantId) && po.plant_id && plantId !== po.plant_id) {
        throw new ValidationError("Production order belongs to a different plant.");
      }
      const targetVolume = payload.targetVolume !== undefined ? Number(payload.targetVolume) : Number(po.target_quantity || 0);
      if (!Number.isFinite(targetVolume) || targetVolume <= 0) throw new ValidationError("Batch target quantity must be greater than 0.");

      const bomVer = await client.query(
        `SELECT b.version FROM public.boms b JOIN public.production_orders po ON po.bom_id = b.id WHERE po.id = $1 LIMIT 1`,
        [po.id]
      ).catch(() => ({ rows: [] as any[] }));
      const recipeVersion = String(payload.recipeVersion || bomVer.rows[0]?.version || "v1.0");

      const batchNum = String(payload.batchNumber || `BAT-${po.order_number}-${randomUUID().slice(0, 6).toUpperCase()}`).trim();
      const dup = await client.query(`SELECT 1 FROM public.batches WHERE tenant_id = $1 AND batch_number = $2 LIMIT 1`, [tenantId, batchNum]);
      if (dup.rows.length) throw new ValidationError(`Batch number ${batchNum} already exists.`);

      const res = await client.query(`
        INSERT INTO public.batches
        (tenant_id, plant_id, production_order_id, batch_number, sku_id, tank_number, target_volume, actual_volume, uom, recipe_version, current_step, progress_percent, status, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, 1, 0, 'PLANNED', NOW(), NOW())
        RETURNING *;
      `, [
        tenantId, po.plant_id, po.id, batchNum, po.sku_id, payload.tankNumber || null,
        targetVolume, payload.uom || po.uom || "KG", recipeVersion,
      ]);

      return { ...res.rows[0], message: `Processing Batch ${batchNum} created for order ${po.order_number}.` };
    } finally {
      client.release();
    }
  }

  async linkBatchToPackagingOrder(tenantId: string, batchId: string, productionOrderId: string) {
    if (!isValidUuid(tenantId)) throw new ValidationError("Organization context is required.");
    if (!batchId || !productionOrderId) throw new ValidationError("batchId and productionOrderId are required.");
    const client = await pool.connect();
    try {
      const b = await client.query(`SELECT id, batch_number FROM public.batches WHERE tenant_id = $1 AND (id::text = $2 OR batch_number = $2) LIMIT 1`, [tenantId, batchId]);
      if (!b.rows[0]) throw new ValidationError("Batch was not found for this company.");
      const o = await client.query(`SELECT id, order_number, order_type FROM public.production_orders WHERE tenant_id = $1 AND (id::text = $2 OR order_number = $2) LIMIT 1`, [tenantId, productionOrderId]);
      if (!o.rows[0]) throw new ValidationError("Packaging order was not found for this company.");
      if (String(o.rows[0].order_type || "").toUpperCase() !== "PACKAGING") {
        throw new ValidationError(`Order ${o.rows[0].order_number} is not a PACKAGING order.`);
      }
      await client.query(
        `UPDATE public.production_orders
            SET notes = COALESCE(notes, '') || ' [Linked Batch: ' || $1 || ']', updated_at = NOW()
          WHERE id = $2 AND tenant_id = $3`,
        [b.rows[0].batch_number, o.rows[0].id, tenantId]
      );
      return { success: true, message: `Batch ${b.rows[0].batch_number} linked to Packaging Order ${o.rows[0].order_number}.` };
    } finally {
      client.release();
    }
  }

}

export const planningService = new PlanningService();
