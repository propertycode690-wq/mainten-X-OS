import { FastifyReply, FastifyRequest } from "fastify";
import { warehouseService } from "./warehouse.service.js";
import { createLotSchema, createTransactionSchema } from "./warehouse.schema.js";
import { formatSuccess } from "../../shared/utils/responseFormatter.js";

import { resolvePlantId, isValidUuid, requireTenantId } from "../../shared/utils/tenantContext.js";

export class WarehouseController {
  async getLots(request: FastifyRequest, reply: FastifyReply) {
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await warehouseService.listLots(request.user.tenantId, plantId);
    return reply.send(formatSuccess(data));
  }


  async createLot(request: FastifyRequest, reply: FastifyReply) {
    const input = createLotSchema.parse(request.body);
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await warehouseService.createLot(request.user.tenantId, plantId, input);
    return reply.status(201).send(formatSuccess(data, "Inventory lot registered & initial receipt transaction logged"));
  }

  async deleteLot(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.deleteLot(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, data.message));
  }

  async recordTransaction(request: FastifyRequest, reply: FastifyReply) {
    const raw = (request.body as any) || {};
    const effectiveType = raw.type || raw.transactionType || "RECEIPT";
    const input = createTransactionSchema.parse({
      ...raw,
      type: effectiveType,
    });
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await warehouseService.recordTransaction(request.user.tenantId, plantId, { ...input, type: effectiveType }, request.user.userId);
    return reply.status(201).send(formatSuccess(data, `Inventory transaction [${effectiveType}] recorded cleanly`));
  }

  async getTransactions(request: FastifyRequest, reply: FastifyReply) {
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await warehouseService.listTransactions(request.user.tenantId, plantId);
    return reply.send(formatSuccess(data));
  }

  async getWarehouses(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.listWarehouses(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async getBins(request: FastifyRequest<{ Querystring: { warehouseId?: string } }>, reply: FastifyReply) {
    const data = await warehouseService.listBins(request.user.tenantId, request.query.warehouseId);
    return reply.send(formatSuccess(data));
  }

  async getDashboardStats(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = requireTenantId((request.user as any)?.tenantId);
    const data = await warehouseService.getDashboardStats(tenantId, request.user?.plantId);
    return reply.send(formatSuccess(data));
  }

  async listIncomingDeliveries(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.listIncomingDeliveries(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async toggleDeliveryStatus(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.toggleDeliveryStatus(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, `Shipment marked as ${data.status}`));
  }

  async getScannerStats(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getScannerStats(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async quickReceive(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = requireTenantId((request.user as any)?.tenantId);
    const data = await warehouseService.quickReceive(tenantId, request.user?.plantId || "default-plant", request.body || {});
    return reply.send(formatSuccess(data, data.message));
  }

  async scanBarcode(request: FastifyRequest, reply: FastifyReply) {
    const body = (request.body as any) || {};
    const barcode = body.barcode || "";
    const data = await warehouseService.scanBarcode(request.user.tenantId, barcode, body, {
      userId: request.user.userId,
      name: (request.user as any).name,
      email: request.user.email,
    });
    return reply.send(formatSuccess(data, "Barcode scanned & validated"));
  }

  async getInventoryStatus(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getInventoryStatus(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async toggleInventoryStatus(request: FastifyRequest<{ Params?: { id?: string }; Body?: any }>, reply: FastifyReply) {
    const targetId = request.params?.id || (request.body as any)?.id || (request.body as any)?.sku || "";
    const data = await warehouseService.toggleInventoryStatus(request.user.tenantId, targetId, request.body || {}, {
      userId: request.user.userId,
      name: (request.user as any).name,
      email: request.user.email,
    });
    return reply.send(formatSuccess(data, data.message));
  }

  async replenishInventoryBuffer(request: FastifyRequest<{ Params?: { id?: string }; Body?: any }>, reply: FastifyReply) {
    const targetId = request.params?.id || (request.body as any)?.id || (request.body as any)?.sku || "";
    const data = await warehouseService.replenishBuffer(request.user.tenantId, targetId, request.body || {});
    return reply.send(formatSuccess(data, data.message));
  }

  async getDispatchSummary(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getDispatchSummary(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  // ==========================================
  // PURCHASE ORDERS (PROCUREMENT & PO REGISTER)
  // ==========================================

  async listPurchaseOrders(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.listPurchaseOrders(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async createPurchaseOrder(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.createPurchaseOrder(request.user.tenantId, request.body || {});
    return reply.status(201).send(formatSuccess(data, `Purchase Order ${data.poNumber} created & issued`));
  }

  async updatePurchaseOrder(request: FastifyRequest<{ Params: { poNumber: string } }>, reply: FastifyReply) {
    const data = await warehouseService.updatePurchaseOrder(request.user.tenantId, request.params.poNumber, request.body || {});
    return reply.send(formatSuccess(data, `Purchase Order ${request.params.poNumber} updated successfully`));
  }

  async approvePurchaseOrder(request: FastifyRequest<{ Params: { poNumber: string } }>, reply: FastifyReply) {
    const data = await warehouseService.approvePurchaseOrder(request.user.tenantId, request.params.poNumber);
    return reply.send(formatSuccess(data, `Purchase Order ${request.params.poNumber} confirmed & approved`));
  }

  async receivePurchaseOrder(request: FastifyRequest<{ Params: { poNumber: string } }>, reply: FastifyReply) {
    const data = await warehouseService.receivePurchaseOrder(request.user.tenantId, request.params.poNumber);
    return reply.send(formatSuccess(data, `Purchase Order ${request.params.poNumber} marked as received at Dock`));
  }

  async cancelPurchaseOrder(request: FastifyRequest<{ Params: { poNumber: string } }>, reply: FastifyReply) {
    const data = await warehouseService.cancelPurchaseOrder(request.user.tenantId, request.params.poNumber);
    return reply.send(formatSuccess(data, `Purchase Order ${request.params.poNumber} cancelled`));
  }

  async printPurchaseOrder(request: FastifyRequest<{ Params: { poNumber: string } }>, reply: FastifyReply) {
    const data = await warehouseService.printPurchaseOrder(request.user.tenantId, request.params.poNumber);
    return reply.send(formatSuccess(data, data.message));
  }

  // ==========================================
  // SUPPLIERS & VENDOR SLA SCORECARDS
  // ==========================================

  async listSuppliers(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.listSuppliers(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async createSupplier(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.createSupplier(request.user.tenantId, request.body || {});
    return reply.status(201).send(formatSuccess(data, `Approved Supplier ${data.name} (${data.supplierCode}) registered`));
  }

  async updateSupplier(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.updateSupplier(request.user.tenantId, request.params.id, request.body || {});
    return reply.send(formatSuccess(data, `Supplier ${data.name} profile updated`));
  }

  async toggleSupplierStatus(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.toggleSupplierStatus(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, `Supplier ${data.name} is now ${data.status}`));
  }

  async deleteSupplier(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.deleteSupplier(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, data.message));
  }

  async getSupplierScorecard(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.getSupplierScorecard(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, data.message));
  }


  // ==========================================
  // WMS OPERATIONS CONTROLLER
  // ==========================================

  async getWmsOperations(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getWmsOperations(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async dockCheckIn(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.dockCheckIn(request.user.tenantId, request.body || {});
    return reply.status(201).send(formatSuccess(data, `Inbound shipment ${data.id} checked in to ${data.dock}`));
  }

  async updateWmsReceiving(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.updateWmsReceiving(request.user.tenantId, request.params.id, request.body || {});
    return reply.send(formatSuccess(data, `Inbound shipment ${request.params.id} updated`));
  }

  async deleteWmsReceiving(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.deleteWmsReceiving(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, data.message));
  }

  async inspectAndAccept(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.inspectAndAccept(request.user.tenantId, request.body || {}, { role: request.user.role, userId: request.user.userId, name: request.user.email });
    return reply.send(formatSuccess(data, data.message));
  }

  async completePutAway(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.completePutAway(request.user.tenantId, request.body || {});
    return reply.send(formatSuccess(data, data.message));
  }

  async recordStockMovementTask(request: FastifyRequest, reply: FastifyReply) {
    const data: any = await warehouseService.recordStockMovementTask(request.user.tenantId, request.body || {}, {
      userId: request.user.userId,
      name: (request.user as any).name,
      email: request.user.email,
    });
    return reply.status(201).send(formatSuccess(data, `Stock movement ${data.id || data.transactionId || "MOV"} logged cleanly`));
  }

  async createTransfer(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.createTransfer(request.user.tenantId, request.body || {}, {
      userId: request.user.userId,
      name: (request.user as any).name,
      email: request.user.email,
    });
    return reply.status(201).send(formatSuccess(data, `Inter-facility transfer ${data.id} initiated`));
  }

  async confirmPick(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.confirmPick(request.user.tenantId, request.body || {}, {
      userId: request.user.userId,
      name: (request.user as any).name,
      email: request.user.email,
    });
    return reply.send(formatSuccess(data, `Pick order completed`));
  }

  async releaseStaging(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.releaseStaging(request.user.tenantId, request.body || {}, {
      userId: request.user.userId,
      name: (request.user as any).name,
      email: request.user.email,
    });
    return reply.send(formatSuccess(data, `Staged materials released to line`));
  }

  async dispatchShipment(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.dispatchShipment(request.user.tenantId, request.body || {});
    return reply.send(formatSuccess(data, `Trailer dispatched & seal logged`));
  }

  // ==========================================
  // LOCATION & PHYSICAL STORAGE CONTROLLERS
  // ==========================================

  async listLocationsHierarchy(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.listLocationsHierarchy(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async listLocations(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.listLocations(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async createLocation(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.createLocation(request.user.tenantId, request.body || {});
    return reply.status(201).send(formatSuccess(data, `Storage bin location ${data.location} created`));
  }

  async updateLocation(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.updateLocation(request.user.tenantId, request.params.id, request.body || {});
    return reply.send(formatSuccess(data, `Storage bin location ${data.location} updated`));
  }

  async deleteLocation(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.deleteLocation(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, data.message));
  }

  async getBinsLocations(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getBinsLocations(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async getPutAwayLogs(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getPutAwayLogs(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async getStagingLocations(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getStagingLocations(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async getLocationTransfers(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getLocationTransfers(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async createLocationTransfer(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.createLocationTransfer(request.user.tenantId, request.body || {});
    return reply.status(201).send(formatSuccess(data, data.message));
  }

  async relocateLocationStock(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.relocateLocationStock(request.user.tenantId, request.body || {});
    return reply.send(formatSuccess(data, data.message));
  }

  // ==========================================
  // INVENTORY OPERATIONS CONTROLLERS
  // ==========================================

  async getOpsMovements(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getOpsMovements(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async getOpsTransfers(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getOpsTransfers(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async toggleOpsTransferStatus(request: FastifyRequest<{ Params?: { id?: string }; Body?: any }>, reply: FastifyReply) {
    const targetId = request.params?.id || (request.body as any)?.id || "";
    const data = await warehouseService.toggleOpsTransferStatus(
      request.user.tenantId,
      targetId,
      (request.body as any)?.status,
      {
        userId: request.user.userId,
        name: (request.user as any).name,
        email: request.user.email,
      }
    );
    return reply.send(formatSuccess(data, data.message));
  }

  async getOpsCycleCounts(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getOpsCycleCounts(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async recordOpsCycleCount(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.recordOpsCycleCount(request.user.tenantId, request.body || {}, request.user.userId);
    return reply.status(201).send(formatSuccess(data, data.message));
  }

  async getOpsAdjustments(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getOpsAdjustments(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async recordOpsAdjustment(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.recordOpsAdjustment(request.user.tenantId, request.body || {}, request.user.userId);
    return reply.status(201).send(formatSuccess(data, data.message));
  }

  // ==========================================
  // TRACEABILITY & FDA 21 CFR CONTROLLER
  // ==========================================

  async getTraceability(request: FastifyRequest<{ Querystring: { lot?: string }; Params: { lotNumber?: string } }>, reply: FastifyReply) {
    const lotNumber = request.params?.lotNumber || (request.query as any)?.lot || (request.query as any)?.lotNumber || "";
    if (!lotNumber) {
      return reply.send(formatSuccess(null));
    }
    const data = await warehouseService.getTraceability(request.user.tenantId, lotNumber);
    return reply.send(formatSuccess(data));
  }

  async createTraceabilityBatch(request: FastifyRequest<{ Body: any }>, reply: FastifyReply) {
    const data = await warehouseService.createTraceabilityBatch(request.user.tenantId, request.body || {});
    return reply.status(201).send(formatSuccess(data, `Batch ${data.batchNumber} created in database`));
  }

  async updateTraceabilityBatch(request: FastifyRequest<{ Params: { id: string }; Body: any }>, reply: FastifyReply) {
    const data = await warehouseService.updateTraceabilityBatch(request.user.tenantId, request.params.id, request.body || {});
    return reply.send(formatSuccess(data, `Batch updated in database`));
  }

  async deleteTraceabilityBatch(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.deleteTraceabilityBatch(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, `Batch deleted from database`));
  }

  async simulateRecall(request: FastifyRequest, reply: FastifyReply) {
    const userId = request.user.userId;
    const data = await warehouseService.simulateRecall(request.user.tenantId, request.body || {}, userId, request.user.role);
    return reply.send(formatSuccess(data, data.message));
  }

  // ==========================================
  // INVENTORY CONTROLLER (RAW, PACKAGING, FINISHED GOODS)
  // ==========================================

  async getRawMaterials(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getRawMaterials(request.user.tenantId, request.query || {});
    return reply.send(formatSuccess(data));
  }

  async toggleRawMaterialStatus(request: FastifyRequest<{ Params?: { id?: string }; Body?: any }>, reply: FastifyReply) {
    const targetId = request.params?.id || (request.body as any)?.id || (request.body as any)?.lotNumber || "";
    const data = await warehouseService.toggleRawMaterialStatus(request.user.tenantId, targetId, request.body || {});
    return reply.send(formatSuccess(data, data.message || "Status updated"));
  }

  async getPackagingMaterials(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getPackagingMaterials(request.user.tenantId, request.query || {});
    return reply.send(formatSuccess(data));
  }

  async togglePackagingStatus(request: FastifyRequest<{ Params?: { id?: string }; Body?: any }>, reply: FastifyReply) {
    const targetId = request.params?.id || (request.body as any)?.id || "";
    const data = await warehouseService.togglePackagingStatus(request.user.tenantId, targetId, request.body || {});
    return reply.send(formatSuccess(data, data.message || "Packaging status updated"));
  }

  async getFinishedGoods(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getFinishedGoods(request.user?.tenantId, request.query || {});
    return reply.send(formatSuccess(data));
  }

  async createFinishedGood(request: FastifyRequest<{ Body: any }>, reply: FastifyReply) {
    const data = await warehouseService.createFinishedGood(request.user?.tenantId, request.body || {}, request.user?.userId, (request.user as any)?.plantId || null);
    return reply.status(201).send(formatSuccess(data, `Finished Good ${data.sku} created in database`));
  }

  async updateFinishedGood(request: FastifyRequest<{ Params: { id: string }; Body: any }>, reply: FastifyReply) {
    const data = await warehouseService.updateFinishedGood(request.user?.tenantId, request.params.id, request.body || {});
    return reply.send(formatSuccess(data, `Finished Good updated successfully`));
  }

  async deleteFinishedGood(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.deleteFinishedGood(request.user?.tenantId, request.params.id);
    return reply.send(formatSuccess(data, `Finished Good deleted from database`));
  }

  // ==========================================
  // OUTBOUND SHIPPING & LOGISTICS CONTROLLER
  // ==========================================

  async listShipmentOrders(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.listShipmentOrders(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async createShipmentOrder(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.createShipmentOrder(request.user.tenantId, { ...((request.body as any) || {}), userPlantId: (request.user as any).plantId || null });
    return reply.status(201).send(formatSuccess(data, `Shipment ${data.id} created successfully`));
  }

  async updateShipmentOrder(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.updateShipmentOrder(request.user.tenantId, request.params.id, request.body || {});
    return reply.send(formatSuccess(data, `Shipment ${request.params.id} updated successfully`));
  }

  async dispatchShipmentOrder(request: FastifyRequest<{ Params?: { id?: string }; Body?: any }>, reply: FastifyReply) {
    const id = request.params?.id || (request.body as any)?.id || (request.body as any)?.shipmentId;
    const data = await warehouseService.dispatchShipmentOrder(request.user.tenantId, id, request.body);
    return reply.send(formatSuccess(data, `Shipment ${id} dispatched successfully`));
  }

  async getShipmentOrder(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.getShipmentOrder(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data));
  }

  async linkShipmentToCustomerOrder(request: FastifyRequest<{ Params: { id: string }; Body: any }>, reply: FastifyReply) {
    const data = await warehouseService.linkShipmentToCustomerOrder(request.user.tenantId, request.params.id, request.body || {});
    return reply.send(formatSuccess(data, `Shipment ${request.params.id} successfully linked to Customer Order ${(request.body as any)?.orderNumber}`));
  }

  async getShipmentTraceability(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.getShipmentTraceability(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data));
  }

  async deleteShipmentOrder(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.deleteShipmentOrder(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, `Shipment ${request.params.id} deleted successfully`));
  }

  // ==========================================
  // SHIPPING: PICK / PACK / SHIP EXECUTION CONTROLLER
  // ==========================================

  async getShipmentExecution(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await warehouseService.getShipmentExecutionDetails(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data));
  }

  async executeShipmentPick(request: FastifyRequest<{ Body: any }>, reply: FastifyReply) {
    const userId = request.user.userId;
    const data = await warehouseService.executeShipmentPick(request.user.tenantId, (request.body as any) || {}, userId);
    return reply.send(formatSuccess(data, data.message || "Pick execution confirmed successfully"));
  }

  async executeShipmentPack(request: FastifyRequest<{ Body: any }>, reply: FastifyReply) {
    const userId = request.user.userId;
    const data = await warehouseService.executeShipmentPack(request.user.tenantId, (request.body as any) || {}, userId);
    return reply.send(formatSuccess(data, data.message || "Pack execution confirmed successfully"));
  }

  async executeShipmentReady(request: FastifyRequest<{ Body: any; Params?: { id?: string } }>, reply: FastifyReply) {
    const shipmentId = (request.body as any)?.shipmentId || (request.params as any)?.id;
    const data = await warehouseService.executeShipmentReadyForDispatch(request.user.tenantId, shipmentId, (request.body as any) || {});
    return reply.send(formatSuccess(data, data.message || "Shipment marked Ready for Dispatch"));
  }

  // ==========================================
  // FEFO PICKING & PALLETS CONTROLLERS
  // ==========================================

  async calculateFefoPicking(request: FastifyRequest<{ Body: any }>, reply: FastifyReply) {
    const data = await warehouseService.calculateFefoPicking(request.user.tenantId, (request.body as any) || {});
    return reply.send(formatSuccess(data, "Deterministic FEFO picking plan generated"));
  }

  async allocateLots(request: FastifyRequest<{ Body: any }>, reply: FastifyReply) {
    const userId = request.user.userId;
    const data = await warehouseService.allocateLotsForOutbound(request.user.tenantId, (request.body as any) || {}, userId);
    return reply.status(201).send(formatSuccess(data, data.message || "Finished Goods lots allocated successfully"));
  }

  async listActiveAllocations(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.listActiveAllocations(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async getPickingLists(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getPickingLists(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async startPickingList(request: FastifyRequest<{ Params?: { id?: string }; Body?: any }>, reply: FastifyReply) {
    const id = request.params?.id || (request.body as any)?.id || (request.body as any)?.order || "PL-101";
    const data = await warehouseService.startPickingList(request.user.tenantId, id);
    return reply.send(formatSuccess(data, data.message));
  }

  async getPickingExecution(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getPickingExecution(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async confirmPickingExecution(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.confirmPickingExecution(request.user.tenantId, request.body || {}, request.user.userId);
    return reply.send(formatSuccess(data, data.message));
  }

  async getPalletsContainers(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getPalletsContainers(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async createPalletContainer(request: FastifyRequest<{ Body?: any }>, reply: FastifyReply) {
    const data = await warehouseService.createPalletContainer(request.user.tenantId, request.body || {}, request.user.userId);
    return reply.code(201).send(formatSuccess(data, data.message));
  }

  async loadPalletContainer(request: FastifyRequest<{ Params?: { id?: string }; Body?: any }>, reply: FastifyReply) {
    const id = request.params?.id || (request.body as any)?.id || "";
    const body = { ...(request.body || {}), id: id || (request.body as any)?.id };
    const data = await warehouseService.loadPalletContainer(request.user.tenantId, body, request.user.userId);
    return reply.send(formatSuccess(data, data.message));
  }

  // ==========================================
  // SHIPMENT TRACKING CONTROLLERS
  // ==========================================

  async getShipmentTracking(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getShipmentTracking(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async toggleShipmentTrackingStatus(request: FastifyRequest<{ Params?: { id?: string }; Body?: any }>, reply: FastifyReply) {
    const id = request.params?.id || (request.body as any)?.id || "TRK-9011";
    const status = (request.body as any)?.status;
    const data = await warehouseService.toggleShipmentTrackingStatus(request.user.tenantId, id, status);
    return reply.send(formatSuccess(data, data.message));
  }

  // ==========================================
  // WAREHOUSE INVENTORY REPORTS CONTROLLERS
  // ==========================================

  async getWarehouseReports(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getWarehouseReports(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async generateWarehouseReport(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.generateWarehouseReport(request.user.tenantId, request.body || {}, request.user.userId);
    return reply.status(201).send(formatSuccess(data, data.message));
  }

  // ==========================================
  // WAREHOUSE NOTIFICATIONS & ALERTS CONTROLLERS
  // ==========================================

  async getWarehouseNotifications(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getWarehouseNotifications(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async markWarehouseNotificationRead(request: FastifyRequest<{ Params?: { id?: string } }>, reply: FastifyReply) {
    const id = request.params?.id || (request.body as any)?.id || 1;
    const data = await warehouseService.markWarehouseNotificationRead(request.user.tenantId, id);
    return reply.send(formatSuccess(data, data.message));
  }

  async markAllWarehouseNotificationsRead(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.markAllWarehouseNotificationsRead(request.user.tenantId);
    return reply.send(formatSuccess(data, data.message));
  }

  async deleteWarehouseNotification(request: FastifyRequest<{ Params?: { id?: string } }>, reply: FastifyReply) {
    const id = request.params?.id || (request.body as any)?.id || 1;
    const data = await warehouseService.deleteWarehouseNotification(request.user.tenantId, id);
    return reply.send(formatSuccess(data, data.message));
  }

  async clearAllWarehouseNotifications(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.clearAllWarehouseNotifications(request.user.tenantId);
    return reply.send(formatSuccess(data, data.message));
  }

  // ==========================================
  // WAREHOUSE OPERATOR PROFILE CONTROLLERS
  // ==========================================

  async getWarehouseProfile(request: FastifyRequest, reply: FastifyReply) {
    const userId = request.user.userId;
    const data = await warehouseService.getWarehouseProfile(request.user.tenantId, userId);
    return reply.send(formatSuccess(data));
  }

  async toggleWarehouseCertification(request: FastifyRequest<{ Params?: { id?: string }; Body?: any }>, reply: FastifyReply) {
    const certId = request.params?.id || (request.body as any)?.id || (request.body as any)?.certId || 1;
    const status = (request.body as any)?.status;
    const data = await warehouseService.toggleWarehouseCertification(request.user.tenantId, certId, status, request.user.userId);
    return reply.send(formatSuccess(data, data.message));
  }

  // =========================================================================
  // MATERIAL PROCESSING & PACKAGING EXECUTION FLOW CONTROLLERS
  // =========================================================================

  async issueRawMaterialForProcessing(request: FastifyRequest<{ Body: any }>, reply: FastifyReply) {
    const data = await warehouseService.issueRawMaterialToProcessing(
      request.user.tenantId,
      request.user.plantId,
      request.user.userId,
      request.body || {}
    );
    return reply.send(formatSuccess(data, data.message));
  }

  async getWipLots(request: FastifyRequest, reply: FastifyReply) {
    const data = await warehouseService.getWipLots(request.user.tenantId, request.user.plantId);
    return reply.send(formatSuccess(data));
  }

  async createWipLot(request: FastifyRequest<{ Body: any }>, reply: FastifyReply) {
    const data = await warehouseService.createWipLot(
      request.user.tenantId,
      request.user.plantId,
      request.user.userId,
      request.body || {}
    );
    return reply.send(formatSuccess(data, data.message));
  }

  async stagePackagingMaterial(request: FastifyRequest<{ Body: any }>, reply: FastifyReply) {
    const data = await warehouseService.stagePackagingMaterial(
      request.user.tenantId,
      request.user.plantId,
      request.user.userId,
      request.body || {}
    );
    return reply.send(formatSuccess(data, data.message));
  }

  async getSeparatedMovements(request: FastifyRequest<{ Querystring: { category?: string } }>, reply: FastifyReply) {
    const data = await warehouseService.getSeparatedMovements(
      request.user.tenantId,
      request.user.plantId,
      request.query?.category
    );
    return reply.send(formatSuccess(data));
  }

  async createPackagingFinishedGoods(request: FastifyRequest<{ Body: any }>, reply: FastifyReply) {
    const data = await warehouseService.createPackagingFinishedGoods(
      request.user.tenantId,
      request.user.plantId,
      request.user.userId,
      request.body || {}
    );
    return reply.send(formatSuccess(data, data.message));
  }

  async getFlowSummary(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = requireTenantId((request.user as any)?.tenantId);
    const data = await warehouseService.getFlowSummary(tenantId, request.user?.plantId);
    return reply.send(formatSuccess(data));
  }
}

export const warehouseController = new WarehouseController();

