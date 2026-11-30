"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.productionController = exports.ProductionController = void 0;
const production_service_js_1 = require("./production.service.js");
const responseFormatter_js_1 = require("../../shared/utils/responseFormatter.js");
const tenantContext_js_1 = require("../../shared/utils/tenantContext.js");
const production_schema_js_1 = require("./production.schema.js");
class ProductionController {
    async getOrders(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const plantId = request.query?.plantId || await (0, tenantContext_js_1.resolvePlantId)(tenantId, request.user?.plantId);
        const data = await production_service_js_1.productionService.listOrders(tenantId, plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async getOrderById(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.getOrderById(tenantId, request.params.id);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async createOrder(request, reply) {
        const body = request.body;
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const plantId = body.plantId || await (0, tenantContext_js_1.resolvePlantId)(tenantId, request.user?.plantId);
        const userId = request.user?.userId || request.user?.id;
        const data = await production_service_js_1.productionService.createOrder(tenantId, plantId, body, userId);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Production Order created successfully"));
    }
    async createProcessingOrder(request, reply) {
        const body = request.body;
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const userId = request.user?.userId || request.user?.id;
        const data = await production_service_js_1.productionService.createProcessingOrder(tenantId, body, userId);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Processing Order created successfully"));
    }
    async updateOrder(request, reply) {
        const body = request.body;
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.updateOrder(tenantId, request.params.id, body);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Production Order updated successfully"));
    }
    async updateOrderStatus(request, reply) {
        const { status } = request.body;
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.updateOrderStatus(tenantId, request.params.id, status);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, `Order status advanced to ${status}`));
    }
    async deleteOrder(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.deleteOrder(tenantId, request.params.id);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Order deleted successfully"));
    }
    async getOrderWorkflow(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.getOrderWorkflow(tenantId, request.params.id);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async getRawMaterialAvailability(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const companyId = request.user?.companyId || request.headers["x-company-id"];
        const plantId = request.query?.plantId || request.headers["x-plant-id"];
        const data = await production_service_js_1.productionService.checkRawMaterialAvailability(tenantId, request.params.id, companyId, plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async allocateRawMaterials(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const companyId = request.user?.companyId || request.headers["x-company-id"];
        const plantId = request.query?.plantId || request.headers["x-plant-id"];
        const data = await production_service_js_1.productionService.allocateRawMaterials(tenantId, request.params.id, companyId, plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Raw material allocation processed successfully"));
    }
    async getRawMaterialAllocations(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.getRawMaterialAllocations(tenantId, request.params.id);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async reserveRawMaterials(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const companyId = request.user?.companyId || request.headers["x-company-id"];
        const plantId = request.query?.plantId || request.headers["x-plant-id"];
        const data = await production_service_js_1.productionService.reserveRawMaterials(tenantId, request.params.id, companyId, plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Raw material reservation processed successfully"));
    }
    async getRawMaterialReservations(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.getRawMaterialReservations(tenantId, request.params.id);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async getBOMIngredients(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.getBOMIngredients(tenantId, request.params.id);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async selectBOMIngredients(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const companyId = request.user?.companyId || request.headers["x-company-id"];
        const plantId = request.query?.plantId || request.headers["x-plant-id"];
        const selectedItems = request.body?.ingredients;
        const data = await production_service_js_1.productionService.selectBOMIngredients(tenantId, request.params.id, selectedItems, companyId, plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "BOM/Recipe ingredients selected successfully"));
    }
    async recordRawMaterialConsumption(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const companyId = request.user?.companyId || request.headers["x-company-id"];
        const plantId = request.query?.plantId || request.headers["x-plant-id"];
        const userId = request.user?.userId || request.user?.id || null;
        // Validate body using Zod
        const rawBody = request.body;
        let validatedBody;
        if (Array.isArray(rawBody)) {
            validatedBody = rawBody.map(item => production_schema_js_1.recordRawMaterialConsumptionSchema.parse(item));
        }
        else if (rawBody && Array.isArray(rawBody.items)) {
            validatedBody = {
                ...rawBody,
                items: rawBody.items.map((item) => production_schema_js_1.recordRawMaterialConsumptionSchema.parse(item))
            };
        }
        else {
            validatedBody = production_schema_js_1.recordRawMaterialConsumptionSchema.parse(rawBody);
        }
        const data = await production_service_js_1.productionService.recordRawMaterialConsumption(tenantId, request.params.id, validatedBody, userId, companyId, plantId);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Raw material consumption recorded successfully"));
    }
    async getRawMaterialConsumption(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const companyId = request.user?.companyId || request.headers["x-company-id"];
        const plantId = request.query?.plantId || request.headers["x-plant-id"];
        const data = await production_service_js_1.productionService.getRawMaterialConsumption(tenantId, request.params.id, companyId, plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async getRawMaterialConsumptionSummary(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const companyId = request.user?.companyId || request.headers["x-company-id"];
        const plantId = request.query?.plantId || request.headers["x-plant-id"];
        const data = await production_service_js_1.productionService.getRawMaterialConsumption(tenantId, request.params.id, companyId, plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data.summary));
    }
    async getRawMaterialLots(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const rawMaterialId = request.query?.rawMaterialId || request.query?.skuId;
        const data = await production_service_js_1.productionService.getAvailableLotsForRawMaterial(tenantId, request.params.id, rawMaterialId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async deductInventoryForConsumption(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const user = request.user;
        const body = production_schema_js_1.deductInventorySchema.parse(request.body || {});
        const companyId = body.companyId || user?.companyId || request.headers["x-company-id"];
        const plantId = body.plantId || request.query?.plantId || request.headers["x-plant-id"] || user?.plantId;
        const data = await production_service_js_1.productionService.deductInventoryForConsumption(tenantId, request.params.id, request.params.consumptionId, { companyId, plantId, user });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Inventory quantity deducted successfully"));
    }
    async deductAllInventory(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const user = request.user;
        const body = production_schema_js_1.deductInventorySchema.parse(request.body || {});
        const companyId = body.companyId || user?.companyId || request.headers["x-company-id"];
        const plantId = body.plantId || request.query?.plantId || request.headers["x-plant-id"] || user?.plantId;
        const data = await production_service_js_1.productionService.deductAllInventoryForOrder(tenantId, request.params.id, { companyId, plantId, user });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Inventory quantities deducted successfully for all pending consumptions"));
    }
    async getInventoryTransactionsForOrder(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.getInventoryTransactionsForOrder(tenantId, request.params.id);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async getRawMaterialLotSelectionPriority(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const user = request.user;
        const materialId = request.query?.materialId || request.query?.rawMaterialId || null;
        const companyId = request.query?.companyId || request.headers["x-company-id"] || user?.companyId || null;
        const plantId = request.query?.plantId || request.headers["x-plant-id"] || user?.plantId || null;
        const data = await production_service_js_1.productionService.getRawMaterialLotSelectionPriority(tenantId, request.params.id, materialId, {
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async executeProcessingWorkflow(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.executeProcessingWorkflow(tenantId, request.params.id);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, data.message));
    }
    async executePackagingWorkflow(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.executePackagingWorkflow(tenantId, request.params.id);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, data.message));
    }
    async getChildOrders(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.getChildOrders(tenantId, request.params.id);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async getBatches(request, reply) {
        const data = await production_service_js_1.productionService.listBatches(request.user.tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async advanceBatchStep(request, reply) {
        const body = request.body;
        const data = await production_service_js_1.productionService.advanceBatchStep(request.user.tenantId, request.params.id, body, request.user.userId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Batch step completed successfully"));
    }
    async verifyLot(request, reply) {
        const { lotNo } = request.body;
        const data = await production_service_js_1.productionService.verifyLot(request.params.id, lotNo || "LOT-2026-9901");
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async completeBatch(request, reply) {
        const batchId = request.params.id || request.params.batchId || "";
        const body = request.body;
        const user = request.user;
        const tenantId = user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const data = await production_service_js_1.productionService.completeProcessingBatch(tenantId, batchId, body, {
            userId: user?.userId || user?.id,
            userName: user?.name,
            role: user?.role,
            companyId: user?.companyId,
            plantId: user?.plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Batch marked as completed"));
    }
    async qaReleaseBatch(request, reply) {
        const data = await production_service_js_1.productionService.qaRelease(request.params.id);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Batch released for QA"));
    }
    async recordOperatorEntry(request, reply) {
        const body = request.body;
        const plantId = await (0, tenantContext_js_1.resolvePlantId)(request.user.tenantId, request.user.plantId);
        const data = await production_service_js_1.productionService.recordOperatorEntry(request.user.tenantId, plantId, body, request.user.userId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Operator production log recorded & order counter incremented"));
    }
    async logDowntime(request, reply) {
        const body = request.body;
        const plantId = await (0, tenantContext_js_1.resolvePlantId)(request.user.tenantId, request.user.plantId);
        const data = await production_service_js_1.productionService.logDowntime(request.user.tenantId, plantId, body, request.user.userId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Downtime stoppage recorded"));
    }
    async getDowntime(request, reply) {
        const data = await production_service_js_1.productionService.listDowntime(request.query?.plantId || request.user.plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    // --- Plant Manager Handlers ---
    async getHbLogs(request, reply) {
        const data = await production_service_js_1.productionService.listHbLogs(request.query?.plantId || request.user.plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async createHbLog(request, reply) {
        const body = request.body;
        const data = await production_service_js_1.productionService.createHbLog(body);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Pitch hour registered"));
    }
    async getOEE(request, reply) {
        const { period, plantId } = request.query;
        const user = request.user;
        const data = await production_service_js_1.productionService.getOEEAnalytics(plantId || user?.plantId, period || "daily", user?.tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async getPerformance(request, reply) {
        const user = request.user;
        const data = await production_service_js_1.productionService.getProductionPerformance(request.query?.plantId || user?.plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async getMachines(request, reply) {
        const data = await production_service_js_1.productionService.listMachines(request.query?.plantId || request.user.plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async updateMachineStatus(request, reply) {
        const { status } = request.body;
        const data = await production_service_js_1.productionService.updateMachineStatus(request.params.id, status);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, `Machine status updated to ${status}`));
    }
    async getShiftHandoffs(request, reply) {
        const plantId = request.query?.plantId || request.user?.plantId;
        const tenantId = request.user?.tenantId;
        const data = await production_service_js_1.productionService.listShiftHandoffs(plantId, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async createShiftHandoff(request, reply) {
        const body = request.body;
        const plantId = body.plantId || request.user?.plantId;
        const tenantId = request.user?.tenantId;
        const data = await production_service_js_1.productionService.createShiftHandoff(body, tenantId, plantId);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Shift handoff recorded"));
    }
    async getShiftPerformance(request, reply) {
        const data = await production_service_js_1.productionService.getShiftPerformance(request.query?.plantId || request.user.plantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async generateProcessingBatchSteps(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const body = request.body || {};
        const companyId = body.companyId || request.query?.companyId || request.user?.companyId;
        const plantId = body.plantId || request.query?.plantId || request.user?.plantId;
        const data = await production_service_js_1.productionService.generateProcessingBatchSteps(tenantId, batchId, { companyId, plantId });
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Processing Batch Steps generated successfully"));
    }
    async getProcessingBatchSteps(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const companyId = request.query?.companyId || request.user?.companyId;
        const plantId = request.query?.plantId || request.user?.plantId;
        const data = await production_service_js_1.productionService.getProcessingBatchSteps(tenantId, batchId, { companyId, plantId });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async startRecipeExecution(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const body = request.body || {};
        const companyId = body.companyId || request.query?.companyId || request.user?.companyId;
        const plantId = body.plantId || request.query?.plantId || request.user?.plantId;
        const data = await production_service_js_1.productionService.startRecipeExecution(tenantId, batchId, { companyId, plantId });
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Recipe execution started successfully"));
    }
    async getRecipeExecution(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const companyId = request.query?.companyId || request.user?.companyId;
        const plantId = request.query?.plantId || request.user?.plantId;
        const data = await production_service_js_1.productionService.getRecipeExecution(tenantId, batchId, { companyId, plantId });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async recordBatchWeighing(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const body = request.body || {};
        const user = request.user;
        const companyId = body.companyId || request.query?.companyId || user?.companyId;
        const plantId = body.plantId || request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.recordBatchWeighing(tenantId, batchId, body, {
            userId: user?.userId || user?.id,
            userName: user?.name || user?.email,
            companyId,
            plantId
        });
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Weighing recorded successfully"));
    }
    async getBatchWeighings(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.getBatchWeighings(tenantId, batchId, { companyId, plantId });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async recordBatchProcessParameters(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const stepId = request.params.stepId;
        const body = request.body || {};
        const user = request.user;
        const companyId = body.companyId || request.query?.companyId || user?.companyId;
        const plantId = body.plantId || request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.recordBatchProcessParameters(tenantId, batchId, stepId, body, {
            userId: user?.userId || user?.id,
            userName: user?.name,
            email: user?.email,
            companyId,
            plantId
        });
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Process parameter recorded successfully"));
    }
    async getBatchProcessParameters(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const stepId = request.params.stepId || request.query?.stepId;
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.getBatchProcessParameters(tenantId, batchId, {
            stepId,
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async startBatchStepProcessingTime(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const stepId = request.params.stepId;
        const body = request.body || {};
        const user = request.user;
        const companyId = body.companyId || request.query?.companyId || user?.companyId;
        const plantId = body.plantId || request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.startBatchStepProcessingTime(tenantId, batchId, stepId, body, {
            userId: user?.userId || user?.id,
            userName: user?.name,
            email: user?.email,
            role: user?.role,
            companyId,
            plantId
        });
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Processing time started successfully"));
    }
    async stopBatchStepProcessingTime(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const stepId = request.params.stepId;
        const body = request.body || {};
        const user = request.user;
        const companyId = body.companyId || request.query?.companyId || user?.companyId;
        const plantId = body.plantId || request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.stopBatchStepProcessingTime(tenantId, batchId, stepId, body, {
            userId: user?.userId || user?.id,
            userName: user?.name,
            email: user?.email,
            role: user?.role,
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Processing time stopped successfully"));
    }
    async getBatchProcessingTimes(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const stepId = request.params.stepId || request.query?.stepId;
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.getBatchProcessingTimes(tenantId, batchId, {
            stepId,
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    // Task 28 — Yield Recording
    async recordBatchYield(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const body = request.body || {};
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.recordBatchYield(tenantId, batchId, body, {
            userId: user?.userId || user?.id,
            userName: user?.name,
            email: user?.email,
            role: user?.role,
            companyId,
            plantId
        });
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Yield recorded successfully"));
    }
    async getBatchYield(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.getBatchYield(tenantId, batchId, {
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    // Task 29 — Scrap / Loss Recording
    async recordBatchScrapLoss(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const body = request.body || {};
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.recordBatchScrapLoss(tenantId, batchId, body, {
            userId: user?.userId || user?.id,
            userName: user?.name,
            email: user?.email,
            role: user?.role,
            companyId,
            plantId
        });
        const statusCode = data.duplicatePrevented ? 200 : 201;
        return reply.status(statusCode).send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Scrap / loss recorded successfully"));
    }
    async getBatchScrapLoss(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.getBatchScrapLoss(tenantId, batchId, {
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    // Task 30 — Equipment Usage Recording
    async recordBatchEquipmentUsage(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const body = request.body || {};
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.recordBatchEquipmentUsage(tenantId, batchId, body, {
            userId: user?.userId || user?.id,
            userName: user?.name,
            email: user?.email,
            role: user?.role,
            companyId,
            plantId
        });
        const statusCode = data.duplicatePrevented ? 200 : 201;
        return reply.status(statusCode).send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Equipment usage recorded successfully"));
    }
    async getBatchEquipmentUsage(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.getBatchEquipmentUsage(tenantId, batchId, {
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    // Task 31 — Labour Recording
    async recordBatchLabour(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const body = request.body || {};
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.recordBatchLabour(tenantId, batchId, body, {
            userId: user?.userId || user?.id,
            userName: user?.name,
            email: user?.email,
            role: user?.role,
            companyId,
            plantId
        });
        const statusCode = data.duplicatePrevented ? 200 : 201;
        return reply.status(statusCode).send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Labour recorded successfully"));
    }
    async getBatchLabour(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.getBatchLabour(tenantId, batchId, {
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    // TASK 32: Batch Completion
    async getBatchCompletionReadiness(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id || "";
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.getBatchCompletionReadiness(tenantId, batchId, {
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, data.message));
    }
    async completeProcessingBatch(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id || "";
        const body = request.body || {};
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.completeProcessingBatch(tenantId, batchId, body, {
            userId: user?.userId || user?.id,
            userName: user?.name,
            role: user?.role,
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, data.message || "Batch completed successfully"));
    }
    // ==========================================
    // TASK 34 — CCP CHECKS & EVALUATION
    // ==========================================
    async getBatchCcpChecks(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const data = await production_service_js_1.productionService.getBatchCcpChecks(tenantId, batchId, {
            userId: user?.userId || user?.id,
            name: user?.name,
            role: user?.role,
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async evaluateCcpCheck(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const { checkId } = request.params;
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const input = production_schema_js_1.evaluateCcpCheckSchema.parse(request.body);
        const data = await production_service_js_1.productionService.evaluateCcpCheck(tenantId, batchId, checkId, input, {
            userId: user?.userId || user?.id,
            name: user?.name || user?.email,
            email: user?.email,
            role: user?.role,
            companyId,
            plantId
        });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, data.message));
    }
    async recordBatchCcpCheck(request, reply) {
        const tenantId = request.user?.tenantId || request.headers["x-tenant-id"] || "0f63be8b-52aa-4e6b-ab83-1d5477328262";
        const batchId = request.params.batchId || request.params.id;
        const user = request.user;
        const companyId = request.query?.companyId || user?.companyId;
        const plantId = request.query?.plantId || user?.plantId;
        const input = production_schema_js_1.recordBatchCcpCheckSchema.parse(request.body);
        const data = await production_service_js_1.productionService.recordBatchCcpCheck(tenantId, batchId, input, {
            userId: user?.userId || user?.id,
            name: user?.name || user?.email,
            email: user?.email,
            role: user?.role,
            companyId,
            plantId
        });
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, data.message));
    }
}
exports.ProductionController = ProductionController;
exports.productionController = new ProductionController();
