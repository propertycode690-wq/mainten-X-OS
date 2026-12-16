import { FastifyReply, FastifyRequest } from "fastify";
import { productionService } from "./production.service.js";
import { formatSuccess } from "../../shared/utils/responseFormatter.js";
import { resolvePlantId } from "../../shared/utils/tenantContext.js";
import { recordRawMaterialConsumptionSchema, deductInventorySchema, evaluateCcpCheckSchema, recordBatchCcpCheckSchema } from "./production.schema.js";

export class ProductionController {
  async getOrders(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const plantId = (request.query as any)?.plantId || await resolvePlantId(tenantId, (request as any).user?.plantId);
    const data = await productionService.listOrders(tenantId, plantId);
    return reply.send(formatSuccess(data));
  }

  async getOrderById(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.getOrderById(tenantId, request.params.id);
    return reply.send(formatSuccess(data));
  }

  async createOrder(request: FastifyRequest, reply: FastifyReply) {
    const body = request.body as any;
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const plantId = body.plantId || await resolvePlantId(tenantId, (request as any).user?.plantId);
    const userId = (request as any).user?.userId || (request as any).user?.id;
    const data = await productionService.createOrder(tenantId, plantId, body, userId);
    return reply.status(201).send(formatSuccess(data, "Production Order created successfully"));
  }

  async createProcessingOrder(request: FastifyRequest, reply: FastifyReply) {
    const body = request.body as any;
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const userId = (request as any).user?.userId || (request as any).user?.id;
    const data = await productionService.createProcessingOrder(tenantId, body, userId);
    return reply.status(201).send(formatSuccess(data, "Processing Order created successfully"));
  }

  async updateOrder(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const body = request.body as any;
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.updateOrder(tenantId, request.params.id, body);
    return reply.send(formatSuccess(data, "Production Order updated successfully"));
  }

  async updateOrderStatus(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const { status } = request.body as any;
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.updateOrderStatus(tenantId, request.params.id, status);
    return reply.send(formatSuccess(data, `Order status advanced to ${status}`));
  }

  async generateOrderFromSchedule(request: FastifyRequest, reply: FastifyReply) {
    const body = (request.body as any) || {};
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const userId = (request as any).user?.userId || (request as any).user?.id;
    const data = await productionService.generateOrderFromSchedule(tenantId, body.apsScheduleId || body.scheduleId, body, userId);
    return reply.status(201).send(formatSuccess(data, "Production Order generated from approved schedule"));
  }

  async recordOrderProductionOutput(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const body = (request.body as any) || {};
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.recordOrderProductionOutput(tenantId, request.params.id, body);
    return reply.send(formatSuccess(data, "Production output recorded"));
  }

  async deleteOrder(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.deleteOrder(tenantId, request.params.id);
    return reply.send(formatSuccess(data, "Order deleted successfully"));
  }

  async getOrderWorkflow(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.getOrderWorkflow(tenantId, request.params.id);
    return reply.send(formatSuccess(data));
  }

  async getRawMaterialAvailability(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const companyId = (request as any).user?.companyId || (request.headers["x-company-id"] as string);
    const plantId = (request.query as any)?.plantId || (request.headers["x-plant-id"] as string);
    const data = await productionService.checkRawMaterialAvailability(tenantId, request.params.id, companyId, plantId);
    return reply.send(formatSuccess(data));
  }

  async allocateRawMaterials(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const companyId = (request as any).user?.companyId || (request.headers["x-company-id"] as string);
    const plantId = (request.query as any)?.plantId || (request.headers["x-plant-id"] as string);
    const data = await productionService.allocateRawMaterials(tenantId, request.params.id, companyId, plantId);
    return reply.send(formatSuccess(data, "Raw material allocation processed successfully"));
  }

  async getRawMaterialAllocations(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.getRawMaterialAllocations(tenantId, request.params.id);
    return reply.send(formatSuccess(data));
  }

  async reserveRawMaterials(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const companyId = (request as any).user?.companyId || (request.headers["x-company-id"] as string);
    const plantId = (request.query as any)?.plantId || (request.headers["x-plant-id"] as string);
    const data = await productionService.reserveRawMaterials(tenantId, request.params.id, companyId, plantId);
    return reply.send(formatSuccess(data, "Raw material reservation processed successfully"));
  }

  async getRawMaterialReservations(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.getRawMaterialReservations(tenantId, request.params.id);
    return reply.send(formatSuccess(data));
  }

  async getBOMIngredients(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.getBOMIngredients(tenantId, request.params.id);
    return reply.send(formatSuccess(data));
  }

  async selectBOMIngredients(request: FastifyRequest<{ Params: { id: string }; Body?: { ingredients?: any[] } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const companyId = (request as any).user?.companyId || (request.headers["x-company-id"] as string);
    const plantId = (request.query as any)?.plantId || (request.headers["x-plant-id"] as string);
    const selectedItems = request.body?.ingredients;
    const data = await productionService.selectBOMIngredients(tenantId, request.params.id, selectedItems, companyId, plantId);
    return reply.send(formatSuccess(data, "BOM/Recipe ingredients selected successfully"));
  }

  async recordRawMaterialConsumption(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const companyId = (request as any).user?.companyId || (request.headers["x-company-id"] as string);
    const plantId = (request.query as any)?.plantId || (request.headers["x-plant-id"] as string);
    const userId = (request as any).user?.userId || (request as any).user?.id || null;

    // Validate body using Zod
    const rawBody = request.body as any;
    let validatedBody: any;
    if (Array.isArray(rawBody)) {
      validatedBody = rawBody.map(item => recordRawMaterialConsumptionSchema.parse(item));
    } else if (rawBody && Array.isArray(rawBody.items)) {
      validatedBody = {
        ...rawBody,
        items: rawBody.items.map((item: any) => recordRawMaterialConsumptionSchema.parse(item))
      };
    } else {
      validatedBody = recordRawMaterialConsumptionSchema.parse(rawBody);
    }

    const data = await productionService.recordRawMaterialConsumption(tenantId, request.params.id, validatedBody, userId, companyId, plantId);
    return reply.status(201).send(formatSuccess(data, "Raw material consumption recorded successfully"));
  }

  async getRawMaterialConsumption(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const companyId = (request as any).user?.companyId || (request.headers["x-company-id"] as string);
    const plantId = (request.query as any)?.plantId || (request.headers["x-plant-id"] as string);
    const data = await productionService.getRawMaterialConsumption(tenantId, request.params.id, companyId, plantId);
    return reply.send(formatSuccess(data));
  }

  async getRawMaterialConsumptionSummary(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const companyId = (request as any).user?.companyId || (request.headers["x-company-id"] as string);
    const plantId = (request.query as any)?.plantId || (request.headers["x-plant-id"] as string);
    const data = await productionService.getRawMaterialConsumption(tenantId, request.params.id, companyId, plantId);
    return reply.send(formatSuccess(data.summary));
  }

  async getRawMaterialLots(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const rawMaterialId = (request.query as any)?.rawMaterialId || (request.query as any)?.skuId;
    const data = await productionService.getAvailableLotsForRawMaterial(tenantId, request.params.id, rawMaterialId);
    return reply.send(formatSuccess(data));
  }

  async deductInventoryForConsumption(
    request: FastifyRequest<{ Params: { id: string; consumptionId: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const user = (request as any).user;
    const body = deductInventorySchema.parse(request.body || {});
    const companyId = body.companyId || user?.companyId || (request.headers["x-company-id"] as string);
    const plantId = body.plantId || (request.query as any)?.plantId || (request.headers["x-plant-id"] as string) || user?.plantId;

    const data = await productionService.deductInventoryForConsumption(
      tenantId,
      request.params.id,
      request.params.consumptionId,
      { companyId, plantId, user }
    );
    return reply.send(formatSuccess(data, data.message || "Inventory quantity deducted successfully"));
  }

  async deductAllInventory(
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const user = (request as any).user;
    const body = deductInventorySchema.parse(request.body || {});
    const companyId = body.companyId || user?.companyId || (request.headers["x-company-id"] as string);
    const plantId = body.plantId || (request.query as any)?.plantId || (request.headers["x-plant-id"] as string) || user?.plantId;

    const data = await productionService.deductAllInventoryForOrder(
      tenantId,
      request.params.id,
      { companyId, plantId, user }
    );
    return reply.send(formatSuccess(data, "Inventory quantities deducted successfully for all pending consumptions"));
  }

  async getInventoryTransactionsForOrder(
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.getInventoryTransactionsForOrder(tenantId, request.params.id);
    return reply.send(formatSuccess(data));
  }

  async getRawMaterialLotSelectionPriority(
    request: FastifyRequest<{ Params: { id: string }; Querystring: { materialId?: string; rawMaterialId?: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const user = (request as any).user;
    const materialId = request.query?.materialId || request.query?.rawMaterialId || null;
    const companyId = (request.query as any)?.companyId || (request.headers["x-company-id"] as string) || user?.companyId || null;
    const plantId = (request.query as any)?.plantId || (request.headers["x-plant-id"] as string) || user?.plantId || null;

    const data = await productionService.getRawMaterialLotSelectionPriority(tenantId, request.params.id, materialId, {
      companyId,
      plantId
    });
    return reply.send(formatSuccess(data));
  }

  async executeProcessingWorkflow(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.executeProcessingWorkflow(tenantId, request.params.id);
    return reply.send(formatSuccess(data, data.message));
  }

  async executePackagingWorkflow(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.executePackagingWorkflow(tenantId, request.params.id);
    return reply.send(formatSuccess(data, data.message));
  }

  async getChildOrders(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.getChildOrders(tenantId, request.params.id);
    return reply.send(formatSuccess(data));
  }

  async getBatches(request: FastifyRequest, reply: FastifyReply) {
    const data = await productionService.listBatches(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async advanceBatchStep(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const body = request.body as any;
    const data = await productionService.advanceBatchStep(request.user.tenantId, request.params.id, body, request.user.userId);
    return reply.send(formatSuccess(data, "Batch step completed successfully"));
  }

  async verifyLot(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const { lotNo } = request.body as any;
    const data = await productionService.verifyLot(request.params.id, lotNo || "LOT-2026-9901");
    return reply.send(formatSuccess(data));
  }

  async completeBatch(request: FastifyRequest<{ Params: { id?: string; batchId?: string } }>, reply: FastifyReply) {
    const batchId = request.params.id || request.params.batchId;
    const body = request.body as any;
    const user = (request as any).user;
    const tenantId = user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const data = await productionService.completeProcessingBatch(tenantId, batchId, body, {
      userId: user?.userId || user?.id,
      userName: user?.name,
      role: user?.role,
      companyId: user?.companyId,
      plantId: user?.plantId
    });
    return reply.send(formatSuccess(data, data.message || "Batch marked as completed"));
  }

  async qaReleaseBatch(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await productionService.qaRelease(request.params.id);
    return reply.send(formatSuccess(data, "Batch released for QA"));
  }

  async recordOperatorEntry(request: FastifyRequest, reply: FastifyReply) {
    const body = request.body as any;
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await productionService.recordOperatorEntry(request.user.tenantId, plantId, body, request.user.userId);
    return reply.send(formatSuccess(data, "Operator production log recorded & order counter incremented"));
  }

  async logDowntime(request: FastifyRequest, reply: FastifyReply) {
    const body = request.body as any;
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await productionService.logDowntime(request.user.tenantId, plantId, body, request.user.userId);
    return reply.send(formatSuccess(data, "Downtime stoppage recorded"));
  }

  async getDowntime(request: FastifyRequest, reply: FastifyReply) {
    const data = await productionService.listDowntime((request.query as any)?.plantId || request.user.plantId);
    return reply.send(formatSuccess(data));
  }

  // --- Plant Manager Handlers ---

  async getHbLogs(request: FastifyRequest, reply: FastifyReply) {
    const data = await productionService.listHbLogs((request.query as any)?.plantId || request.user.plantId);
    return reply.send(formatSuccess(data));
  }

  async createHbLog(request: FastifyRequest, reply: FastifyReply) {
    const body = request.body as any;
    const data = await productionService.createHbLog(body);
    return reply.status(201).send(formatSuccess(data, "Pitch hour registered"));
  }

  async getOEE(request: FastifyRequest, reply: FastifyReply) {
    const { period, plantId } = request.query as any;
    const user = (request as any).user;
    const data = await productionService.getOEEAnalytics(plantId || user?.plantId, period || "daily", user?.tenantId);
    return reply.send(formatSuccess(data));
  }

  async getPerformance(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as any).user;
    const data = await productionService.getProductionPerformance((request.query as any)?.plantId || user?.plantId);
    return reply.send(formatSuccess(data));
  }

  async getMachines(request: FastifyRequest, reply: FastifyReply) {
    const data = await productionService.listMachines((request.query as any)?.plantId || request.user.plantId);
    return reply.send(formatSuccess(data));
  }

  async updateMachineStatus(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const { status } = request.body as any;
    const data = await productionService.updateMachineStatus(request.params.id, status);
    return reply.send(formatSuccess(data, `Machine status updated to ${status}`));
  }

  async getShiftHandoffs(request: FastifyRequest, reply: FastifyReply) {
    const plantId = (request.query as any)?.plantId || request.user?.plantId;
    const tenantId = request.user?.tenantId;
    const data = await productionService.listShiftHandoffs(plantId, tenantId);
    return reply.send(formatSuccess(data));
  }

  async createShiftHandoff(request: FastifyRequest, reply: FastifyReply) {
    const body = request.body as any;
    const plantId = body.plantId || request.user?.plantId;
    const tenantId = request.user?.tenantId;
    const data = await productionService.createShiftHandoff(body, tenantId, plantId);
    return reply.status(201).send(formatSuccess(data, "Shift handoff recorded"));
  }

  async getShiftPerformance(request: FastifyRequest, reply: FastifyReply) {
    const data = await productionService.getShiftPerformance((request.query as any)?.plantId || request.user.plantId);
    return reply.send(formatSuccess(data));
  }

  async generateProcessingBatchSteps(request: FastifyRequest<{ Params: { batchId: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const body = (request.body as any) || {};
    const companyId = body.companyId || (request.query as any)?.companyId || (request as any).user?.companyId;
    const plantId = body.plantId || (request.query as any)?.plantId || (request as any).user?.plantId;
    const data = await productionService.generateProcessingBatchSteps(tenantId, batchId, { companyId, plantId });
    return reply.status(201).send(formatSuccess(data, "Processing Batch Steps generated successfully"));
  }

  async getProcessingBatchSteps(request: FastifyRequest<{ Params: { batchId: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const companyId = (request.query as any)?.companyId || (request as any).user?.companyId;
    const plantId = (request.query as any)?.plantId || (request as any).user?.plantId;
    const data = await productionService.getProcessingBatchSteps(tenantId, batchId, { companyId, plantId });
    return reply.send(formatSuccess(data));
  }

  async startRecipeExecution(request: FastifyRequest<{ Params: { batchId: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const body = (request.body as any) || {};
    const companyId = body.companyId || (request.query as any)?.companyId || (request as any).user?.companyId;
    const plantId = body.plantId || (request.query as any)?.plantId || (request as any).user?.plantId;
    const data = await productionService.startRecipeExecution(tenantId, batchId, { companyId, plantId });
    return reply.status(201).send(formatSuccess(data, data.message || "Recipe execution started successfully"));
  }

  async getRecipeExecution(request: FastifyRequest<{ Params: { batchId: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const companyId = (request.query as any)?.companyId || (request as any).user?.companyId;
    const plantId = (request.query as any)?.plantId || (request as any).user?.plantId;
    const data = await productionService.getRecipeExecution(tenantId, batchId, { companyId, plantId });
    return reply.send(formatSuccess(data));
  }

  async recordBatchWeighing(request: FastifyRequest<{ Params: { batchId: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const body = (request.body as any) || {};
    const user = (request as any).user;
    const companyId = body.companyId || (request.query as any)?.companyId || user?.companyId;
    const plantId = body.plantId || (request.query as any)?.plantId || user?.plantId;
    const data = await productionService.recordBatchWeighing(
      tenantId,
      batchId,
      body,
      {
        userId: user?.userId || user?.id,
        userName: user?.name || user?.email,
        companyId,
        plantId
      }
    );
    return reply.status(201).send(formatSuccess(data, data.message || "Weighing recorded successfully"));
  }

  async getBatchWeighings(request: FastifyRequest<{ Params: { batchId: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;
    const data = await productionService.getBatchWeighings(tenantId, batchId, { companyId, plantId });
    return reply.send(formatSuccess(data));
  }

  async recordBatchProcessParameters(
    request: FastifyRequest<{ Params: { batchId: string; stepId: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const stepId = request.params.stepId;
    const body = (request.body as any) || {};
    const user = (request as any).user;
    const companyId = body.companyId || (request.query as any)?.companyId || user?.companyId;
    const plantId = body.plantId || (request.query as any)?.plantId || user?.plantId;
    const data = await productionService.recordBatchProcessParameters(
      tenantId,
      batchId,
      stepId,
      body,
      {
        userId: user?.userId || user?.id,
        userName: user?.name,
        email: user?.email,
        companyId,
        plantId
      }
    );
    return reply.status(201).send(formatSuccess(data, data.message || "Process parameter recorded successfully"));
  }

  async getBatchProcessParameters(
    request: FastifyRequest<{ Params: { batchId: string; stepId?: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const stepId = request.params.stepId || (request.query as any)?.stepId;
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;
    const data = await productionService.getBatchProcessParameters(tenantId, batchId, {
      stepId,
      companyId,
      plantId
    });
    return reply.send(formatSuccess(data));
  }

  async startBatchStepProcessingTime(
    request: FastifyRequest<{ Params: { batchId: string; stepId: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const stepId = request.params.stepId;
    const body = (request.body as any) || {};
    const user = (request as any).user;
    const companyId = body.companyId || (request.query as any)?.companyId || user?.companyId;
    const plantId = body.plantId || (request.query as any)?.plantId || user?.plantId;
    const data = await productionService.startBatchStepProcessingTime(
      tenantId,
      batchId,
      stepId,
      body,
      {
        userId: user?.userId || user?.id,
        userName: user?.name,
        email: user?.email,
        role: user?.role,
        companyId,
        plantId
      }
    );
    return reply.status(201).send(formatSuccess(data, data.message || "Processing time started successfully"));
  }

  async stopBatchStepProcessingTime(
    request: FastifyRequest<{ Params: { batchId: string; stepId: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const stepId = request.params.stepId;
    const body = (request.body as any) || {};
    const user = (request as any).user;
    const companyId = body.companyId || (request.query as any)?.companyId || user?.companyId;
    const plantId = body.plantId || (request.query as any)?.plantId || user?.plantId;
    const data = await productionService.stopBatchStepProcessingTime(
      tenantId,
      batchId,
      stepId,
      body,
      {
        userId: user?.userId || user?.id,
        userName: user?.name,
        email: user?.email,
        role: user?.role,
        companyId,
        plantId
      }
    );
    return reply.send(formatSuccess(data, data.message || "Processing time stopped successfully"));
  }

  async getBatchProcessingTimes(
    request: FastifyRequest<{ Params: { batchId: string; stepId?: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const stepId = request.params.stepId || (request.query as any)?.stepId;
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;
    const data = await productionService.getBatchProcessingTimes(tenantId, batchId, {
      stepId,
      companyId,
      plantId
    });
    return reply.send(formatSuccess(data));
  }

  // Task 28 — Yield Recording
  async recordBatchYield(
    request: FastifyRequest<{
      Params: { batchId: string };
      Body: {
        actualInputQuantity?: number;
        actualGoodOutputQuantity?: number;
        goodOutputQuantity?: number;
        inputQuantity?: number;
        inputUom?: string;
        outputUom?: string;
        expectedYieldPercent?: number;
        notes?: string;
      };
    }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const body = request.body || {};
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const data = await productionService.recordBatchYield(
      tenantId,
      batchId,
      body,
      {
        userId: user?.userId || user?.id,
        userName: user?.name,
        email: user?.email,
        role: user?.role,
        companyId,
        plantId
      }
    );
    return reply.status(201).send(formatSuccess(data, data.message || "Yield recorded successfully"));
  }

  async getBatchYield(
    request: FastifyRequest<{ Params: { batchId: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const data = await productionService.getBatchYield(tenantId, batchId, {
      companyId,
      plantId
    });
    return reply.send(formatSuccess(data));
  }

  // Task 29 — Scrap / Loss Recording
  async recordBatchScrapLoss(
    request: FastifyRequest<{
      Params: { batchId: string };
      Body: {
        processingBatchStepId?: string | null;
        lossCategory?: string;
        quantity?: number;
        uom?: string;
        reason?: string;
        notes?: string | null;
        recordedAt?: string | null;
        companyId?: string | null;
        plantId?: string | null;
      };
    }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const body = request.body || {};
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const data = await productionService.recordBatchScrapLoss(
      tenantId,
      batchId,
      body,
      {
        userId: user?.userId || user?.id,
        userName: user?.name,
        email: user?.email,
        role: user?.role,
        companyId,
        plantId
      }
    );
    const statusCode = (data as any).duplicatePrevented ? 200 : 201;
    return reply.status(statusCode).send(formatSuccess(data, data.message || "Scrap / loss recorded successfully"));
  }

  async getBatchScrapLoss(
    request: FastifyRequest<{ Params: { batchId: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const data = await productionService.getBatchScrapLoss(tenantId, batchId, {
      companyId,
      plantId
    });
    return reply.send(formatSuccess(data));
  }

  // Task 30 — Equipment Usage Recording
  async recordBatchEquipmentUsage(
    request: FastifyRequest<{
      Params: { batchId: string };
      Body: {
        processingBatchStepId?: string | null;
        equipmentId?: string;
        equipment_id?: string;
        startedAt?: string;
        started_at?: string;
        startTime?: string;
        endedAt?: string;
        ended_at?: string;
        endTime?: string;
        status?: "IN_PROGRESS" | "COMPLETED";
        notes?: string | null;
        companyId?: string | null;
        plantId?: string | null;
      };
    }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const body = request.body || {};
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const data = await productionService.recordBatchEquipmentUsage(
      tenantId,
      batchId,
      body,
      {
        userId: user?.userId || user?.id,
        userName: user?.name,
        email: user?.email,
        role: user?.role,
        companyId,
        plantId
      }
    );
    const statusCode = (data as any).duplicatePrevented ? 200 : 201;
    return reply.status(statusCode).send(formatSuccess(data, data.message || "Equipment usage recorded successfully"));
  }

  async getBatchEquipmentUsage(
    request: FastifyRequest<{ Params: { batchId: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const data = await productionService.getBatchEquipmentUsage(tenantId, batchId, {
      companyId,
      plantId
    });
    return reply.send(formatSuccess(data));
  }

  // Task 31 — Labour Recording
  async recordBatchLabour(
    request: FastifyRequest<{
      Params: { batchId: string };
      Body: {
        processingBatchStepId?: string | null;
        employeeId?: string;
        employee_id?: string;
        startedAt?: string;
        started_at?: string;
        startTime?: string;
        endedAt?: string;
        ended_at?: string;
        endTime?: string;
        activityRole?: string | null;
        activity_role?: string | null;
        status?: "IN_PROGRESS" | "COMPLETED";
        notes?: string | null;
        companyId?: string | null;
        plantId?: string | null;
      };
    }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const body = request.body || {};
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const data = await productionService.recordBatchLabour(
      tenantId,
      batchId,
      body,
      {
        userId: user?.userId || user?.id,
        userName: user?.name,
        email: user?.email,
        role: user?.role,
        companyId,
        plantId
      }
    );
    const statusCode = (data as any).duplicatePrevented ? 200 : 201;
    return reply.status(statusCode).send(formatSuccess(data, data.message || "Labour recorded successfully"));
  }

  async getBatchLabour(
    request: FastifyRequest<{ Params: { batchId: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || (request.params as any).id;
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const data = await productionService.getBatchLabour(tenantId, batchId, {
      companyId,
      plantId
    });
    return reply.send(formatSuccess(data));
  }

  // TASK 32: Batch Completion
  async getBatchCompletionReadiness(
    request: FastifyRequest<{ Params: { batchId?: string; id?: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || request.params.id;
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const data = await productionService.getBatchCompletionReadiness(tenantId, batchId, {
      companyId,
      plantId
    });
    return reply.send(formatSuccess(data, data.message));
  }

  async completeProcessingBatch(
    request: FastifyRequest<{ Params: { batchId?: string; id?: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || request.params.id;
    const body = (request.body as any) || {};
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const data = await productionService.completeProcessingBatch(
      tenantId,
      batchId,
      body,
      {
        userId: user?.userId || user?.id,
        userName: user?.name,
        role: user?.role,
        companyId,
        plantId
      }
    );
    return reply.send(formatSuccess(data, data.message || "Batch completed successfully"));
  }

  // ==========================================
  // TASK 34 — CCP CHECKS & EVALUATION
  // ==========================================
  async getBatchCcpChecks(
    request: FastifyRequest<{ Params: { batchId?: string; id?: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || request.params.id;
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const data = await productionService.getBatchCcpChecks(tenantId, batchId!, {
      userId: user?.userId || user?.id,
      name: user?.name,
      role: user?.role,
      companyId,
      plantId
    });
    return reply.send(formatSuccess(data));
  }

  async evaluateCcpCheck(
    request: FastifyRequest<{ Params: { batchId?: string; id?: string; checkId: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || request.params.id;
    const { checkId } = request.params;
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const input = evaluateCcpCheckSchema.parse(request.body);

    const data = await productionService.evaluateCcpCheck(
      tenantId,
      batchId!,
      checkId,
      input,
      {
        userId: user?.userId || user?.id,
        name: user?.name || user?.email,
        email: user?.email,
        role: user?.role,
        companyId,
        plantId
      }
    );
    return reply.send(formatSuccess(data, data.message));
  }

  async recordBatchCcpCheck(
    request: FastifyRequest<{ Params: { batchId?: string; id?: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request as any).user?.tenantId || (request.headers["x-tenant-id"] as string) || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
    const batchId = request.params.batchId || request.params.id;
    const user = (request as any).user;
    const companyId = (request.query as any)?.companyId || user?.companyId;
    const plantId = (request.query as any)?.plantId || user?.plantId;

    const input = recordBatchCcpCheckSchema.parse(request.body);

    const data = await productionService.recordBatchCcpCheck(
      tenantId,
      batchId!,
      input,
      {
        userId: user?.userId || user?.id,
        name: user?.name || user?.email,
        email: user?.email,
        role: user?.role,
        companyId,
        plantId
      }
    );
    return reply.status(201).send(formatSuccess(data, data.message));
  }
}

export const productionController = new ProductionController();

