import { FastifyInstance } from "fastify";
import { productionController } from "./production.controller.js";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { requireModule } from "../../middleware/requireModule.js";
import { ForbiddenError } from "../../shared/errors/AppError.js";

export async function productionRoutes(fastify: FastifyInstance) {
  fastify.addHook("preHandler", authenticate);
  fastify.addHook("preHandler", requireModule("produce"));

  // Dynamic PostgreSQL RBAC Permission Enforcement Hook
  fastify.addHook("preHandler", async (request, reply) => {
    const user = (request as any).user;
    if (!user || user.isMasterAdmin || user.role === "admin" || user.role === "company_admin" || user.role === "master_admin" || user.role === "super_admin" || user.role === "system_admin") {
      return;
    }

    const url = request.url.split("?")[0];
    const method = request.method.toUpperCase();

    // Creating production orders is a planning decision. Floor roles (operator, line lead, QA, warehouse,
    // maintenance) hold production.create for execution endpoints, so guard order creation by role.
    if (method === "POST" && /\/production\/orders(\/processing|\/from-schedule)?\/?$/.test(url)) {
      const orderCreators = ["planner", "supervisor", "plant_manager"];
      if (!orderCreators.includes(String(user.role || "").toLowerCase())) {
        throw new ForbiddenError(`Access denied for role [${user.role}]: production orders are created by Planning.`);
      }
    }

    let requiredPerm: string | string[] | null = null;

    if (url.includes("/orders")) {
      if (method === "POST") requiredPerm = "production.create";
      else if (method === "PATCH" || method === "PUT") requiredPerm = "production.edit";
      else if (method === "DELETE") requiredPerm = "production.delete";
      else if (method === "GET") requiredPerm = "production.view";
    } else if (url.includes("/qa-release")) {
      requiredPerm = "production.approve";
    } else if (url.includes("/time/start") || url.includes("/time/stop")) {
      requiredPerm = "production.edit";
    } else if (url.includes("/processing-time")) {
      requiredPerm = "production.view";
    } else if (url.includes("/yield")) {
      if (method === "POST") requiredPerm = "production.edit";
      else requiredPerm = "production.view";
    } else if (url.includes("/scrap-loss")) {
      if (method === "POST") requiredPerm = "production.edit";
      else requiredPerm = "production.view";
    } else if (url.includes("/equipment-usage")) {
      if (method === "POST") requiredPerm = "production.edit";
      else requiredPerm = "production.view";
    } else if (url.includes("/labour") || url.includes("/labor")) {
      if (method === "POST") requiredPerm = "production.edit";
      else requiredPerm = "production.view";
    } else if (url.includes("/completion-readiness")) {
      requiredPerm = "production.view";
    } else if (url.includes("/complete")) {
      requiredPerm = "production.edit";
    }

    if (requiredPerm) {
      await authorize(requiredPerm)(request, reply);
    }
  });

  // Orders & Workflow Boundaries
  fastify.get("/orders", { schema: { tags: ["Production & MES"], summary: "List Production Orders" } }, productionController.getOrders.bind(productionController));
  fastify.get("/orders/:id", { schema: { tags: ["Production & MES"], summary: "Get Production Order Details" } }, productionController.getOrderById.bind(productionController));
  fastify.get("/orders/:id/children", { schema: { tags: ["Production & MES"], summary: "List Child Production Orders" } }, productionController.getChildOrders.bind(productionController));
  fastify.get("/orders/:id/workflow", { schema: { tags: ["Production & MES"], summary: "Identify Order Workflow & Material Flow" } }, productionController.getOrderWorkflow.bind(productionController));
  fastify.get("/orders/:id/raw-material-availability", { schema: { tags: ["Production & MES"], summary: "Check Processing Order Raw Material Availability" } }, productionController.getRawMaterialAvailability.bind(productionController));
  fastify.get("/processing-orders/:id/raw-material-availability", { schema: { tags: ["Production & MES"], summary: "Check Processing Order Raw Material Availability Alias" } }, productionController.getRawMaterialAvailability.bind(productionController));
  fastify.post("/orders/:id/raw-material-allocation", { schema: { tags: ["Production & MES"], summary: "Allocate Raw Material for Processing Order" } }, productionController.allocateRawMaterials.bind(productionController));
  fastify.post("/processing-orders/:id/raw-material-allocation", { schema: { tags: ["Production & MES"], summary: "Allocate Raw Material for Processing Order Alias" } }, productionController.allocateRawMaterials.bind(productionController));
  fastify.get("/orders/:id/raw-material-allocation", { schema: { tags: ["Production & MES"], summary: "Get Raw Material Allocations for Processing Order" } }, productionController.getRawMaterialAllocations.bind(productionController));
  fastify.get("/processing-orders/:id/raw-material-allocation", { schema: { tags: ["Production & MES"], summary: "Get Raw Material Allocations for Processing Order Alias" } }, productionController.getRawMaterialAllocations.bind(productionController));
  fastify.post("/orders/:id/raw-material-reservation", { schema: { tags: ["Production & MES"], summary: "Reserve Raw Material for Processing Order" } }, productionController.reserveRawMaterials.bind(productionController));
  fastify.post("/processing-orders/:id/raw-material-reservation", { schema: { tags: ["Production & MES"], summary: "Reserve Raw Material for Processing Order Alias" } }, productionController.reserveRawMaterials.bind(productionController));
  fastify.get("/orders/:id/raw-material-reservation", { schema: { tags: ["Production & MES"], summary: "Get Raw Material Reservations for Processing Order" } }, productionController.getRawMaterialReservations.bind(productionController));
  fastify.get("/processing-orders/:id/raw-material-reservation", { schema: { tags: ["Production & MES"], summary: "Get Raw Material Reservations for Processing Order Alias" } }, productionController.getRawMaterialReservations.bind(productionController));
  fastify.get("/orders/:id/ingredients", { schema: { tags: ["Production & MES"], summary: "Get BOM/Recipe Ingredients for Processing Order" } }, productionController.getBOMIngredients.bind(productionController));
  fastify.get("/processing-orders/:id/ingredients", { schema: { tags: ["Production & MES"], summary: "Get BOM/Recipe Ingredients for Processing Order Alias" } }, productionController.getBOMIngredients.bind(productionController));
  fastify.post("/orders/:id/ingredients/select", { schema: { tags: ["Production & MES"], summary: "Select BOM/Recipe Ingredients for Processing Order" } }, productionController.selectBOMIngredients.bind(productionController));
  fastify.post("/processing-orders/:id/ingredients/select", { schema: { tags: ["Production & MES"], summary: "Select BOM/Recipe Ingredients for Processing Order Alias" } }, productionController.selectBOMIngredients.bind(productionController));
  fastify.post("/orders/:id/raw-material-consumption", { schema: { tags: ["Production & MES"], summary: "Record Actual Raw-Material Consumption for Processing Order" } }, productionController.recordRawMaterialConsumption.bind(productionController));
  fastify.post("/processing-orders/:id/raw-material-consumption", { schema: { tags: ["Production & MES"], summary: "Record Actual Raw-Material Consumption for Processing Order Alias" } }, productionController.recordRawMaterialConsumption.bind(productionController));
  fastify.get("/orders/:id/raw-material-consumption", { schema: { tags: ["Production & MES"], summary: "Get Actual Raw-Material Consumption for Processing Order" } }, productionController.getRawMaterialConsumption.bind(productionController));
  fastify.get("/processing-orders/:id/raw-material-consumption", { schema: { tags: ["Production & MES"], summary: "Get Actual Raw-Material Consumption for Processing Order Alias" } }, productionController.getRawMaterialConsumption.bind(productionController));
  fastify.get("/orders/:id/raw-material-consumption/summary", { schema: { tags: ["Production & MES"], summary: "Get Actual Raw-Material Consumption Summary for Processing Order" } }, productionController.getRawMaterialConsumptionSummary.bind(productionController));
  fastify.get("/processing-orders/:id/raw-material-consumption/summary", { schema: { tags: ["Production & MES"], summary: "Get Actual Raw-Material Consumption Summary for Processing Order Alias" } }, productionController.getRawMaterialConsumptionSummary.bind(productionController));
  fastify.get("/orders/:id/raw-material-lots", { schema: { tags: ["Production & MES"], summary: "Get Available Lots for Raw Material Selection" } }, productionController.getRawMaterialLots.bind(productionController));
  fastify.get("/processing-orders/:id/raw-material-lots", { schema: { tags: ["Production & MES"], summary: "Get Available Lots for Raw Material Selection Alias" } }, productionController.getRawMaterialLots.bind(productionController));
  fastify.post("/orders/:id/raw-material-consumption/:consumptionId/deduct-inventory", { schema: { tags: ["Production & MES"], summary: "Deduct Inventory Quantity for Actual Raw-Material Consumption" } }, productionController.deductInventoryForConsumption.bind(productionController));
  fastify.post("/processing-orders/:id/raw-material-consumption/:consumptionId/deduct-inventory", { schema: { tags: ["Production & MES"], summary: "Deduct Inventory Quantity for Actual Raw-Material Consumption Alias" } }, productionController.deductInventoryForConsumption.bind(productionController));
  fastify.post("/orders/:id/deduct-inventory", { schema: { tags: ["Production & MES"], summary: "Deduct Inventory Quantity for All Pending Consumptions" } }, productionController.deductAllInventory.bind(productionController));
  fastify.post("/processing-orders/:id/deduct-inventory", { schema: { tags: ["Production & MES"], summary: "Deduct Inventory Quantity for All Pending Consumptions Alias" } }, productionController.deductAllInventory.bind(productionController));
  fastify.get("/orders/:id/inventory-transactions", { schema: { tags: ["Production & MES"], summary: "Get Inventory Transactions for Processing Order" } }, productionController.getInventoryTransactionsForOrder.bind(productionController));
  fastify.get("/processing-orders/:id/inventory-transactions", { schema: { tags: ["Production & MES"], summary: "Get Inventory Transactions for Processing Order Alias" } }, productionController.getInventoryTransactionsForOrder.bind(productionController));
  fastify.get("/orders/:id/raw-material-lots/selection-priority", { schema: { tags: ["Production & MES"], summary: "Get FIFO / FEFO Raw-Material Lot Selection Priority" } }, productionController.getRawMaterialLotSelectionPriority.bind(productionController));
  fastify.get("/processing-orders/:id/raw-material-lots/selection-priority", { schema: { tags: ["Production & MES"], summary: "Get FIFO / FEFO Raw-Material Lot Selection Priority Alias" } }, productionController.getRawMaterialLotSelectionPriority.bind(productionController));
  fastify.post("/orders/:id/execute-processing", { schema: { tags: ["Production & MES"], summary: "Execute Processing Order Workflow" } }, productionController.executeProcessingWorkflow.bind(productionController));
  fastify.post("/orders/:id/execute-packaging", { schema: { tags: ["Production & MES"], summary: "Execute Packaging Order Workflow (Boundary check)" } }, productionController.executePackagingWorkflow.bind(productionController));
  fastify.post("/orders/from-schedule", { schema: { tags: ["Production & MES"], summary: "Generate Production Order from Approved APS Schedule" } }, productionController.generateOrderFromSchedule.bind(productionController));
  fastify.post("/orders/:id/output", { schema: { tags: ["Production & MES"], summary: "Record Actual & Partial Production Output Quantity" } }, productionController.recordOrderProductionOutput.bind(productionController));
  fastify.patch("/orders/:id/production", { schema: { tags: ["Production & MES"], summary: "Record Actual & Partial Production Output Alias" } }, productionController.recordOrderProductionOutput.bind(productionController));
  fastify.post("/orders/processing", { schema: { tags: ["Production & MES"], summary: "Create Processing Order" } }, productionController.createProcessingOrder.bind(productionController));
  fastify.post("/orders", { schema: { tags: ["Production & MES"], summary: "Create Production Order" } }, productionController.createOrder.bind(productionController));
  fastify.put("/orders/:id", { schema: { tags: ["Production & MES"], summary: "Update Production Order" } }, productionController.updateOrder.bind(productionController));
  fastify.patch("/orders/:id/status", { schema: { tags: ["Production & MES"], summary: "Advance Production Order Status" } }, productionController.updateOrderStatus.bind(productionController));
  fastify.delete("/orders/:id", { schema: { tags: ["Production & MES"], summary: "Delete Production Order" } }, productionController.deleteOrder.bind(productionController));

  // Batches / eBR
  fastify.get("/batches", { schema: { tags: ["Production & MES"], summary: "List 6-Step eBR Batches" } }, productionController.getBatches.bind(productionController));
  fastify.post("/batches/:id/steps", { schema: { tags: ["Production & MES"], summary: "Complete eBR Batch Step" } }, productionController.advanceBatchStep.bind(productionController));
  fastify.post("/batches/:id/verify-lot", { schema: { tags: ["Production & MES"], summary: "Verify Lot Barcode" } }, productionController.verifyLot.bind(productionController));
  fastify.patch("/batches/:id/complete", { schema: { tags: ["Production & MES"], summary: "Complete eBR Batch" } }, productionController.completeBatch.bind(productionController));
  fastify.post("/batches/:id/qa-release", { schema: { tags: ["Production & MES"], summary: "Release Batch to QA" } }, productionController.qaReleaseBatch.bind(productionController));

  // Processing Batch Steps (Task 22)
  fastify.post("/processing-batches/:batchId/steps/generate", { schema: { tags: ["Production & MES"], summary: "Generate Processing Batch Steps from Routing" } }, productionController.generateProcessingBatchSteps.bind(productionController));
  fastify.get("/processing-batches/:batchId/steps", { schema: { tags: ["Production & MES"], summary: "Get Processing Batch Steps" } }, productionController.getProcessingBatchSteps.bind(productionController));
  fastify.post("/batches/:batchId/steps/generate", { schema: { tags: ["Production & MES"], summary: "Generate Batch Steps from Routing Alias" } }, productionController.generateProcessingBatchSteps.bind(productionController));
  fastify.get("/batches/:batchId/steps", { schema: { tags: ["Production & MES"], summary: "Get Batch Steps Alias" } }, productionController.getProcessingBatchSteps.bind(productionController));

  // Recipe Execution (Task 23)
  fastify.post("/processing-batches/:batchId/recipe-execution/start", { schema: { tags: ["Production & MES"], summary: "Start Recipe Execution for Processing Batch" } }, productionController.startRecipeExecution.bind(productionController));
  fastify.get("/processing-batches/:batchId/recipe-execution", { schema: { tags: ["Production & MES"], summary: "Get Recipe Execution for Processing Batch" } }, productionController.getRecipeExecution.bind(productionController));
  fastify.post("/batches/:batchId/recipe-execution/start", { schema: { tags: ["Production & MES"], summary: "Start Recipe Execution Alias" } }, productionController.startRecipeExecution.bind(productionController));
  fastify.get("/batches/:batchId/recipe-execution", { schema: { tags: ["Production & MES"], summary: "Get Recipe Execution Alias" } }, productionController.getRecipeExecution.bind(productionController));

  // Weighing (Task 24)
  fastify.post("/processing-batches/:batchId/weighing", { schema: { tags: ["Production & MES"], summary: "Record Actual Weighed Quantity for Recipe Components" } }, productionController.recordBatchWeighing.bind(productionController));
  fastify.get("/processing-batches/:batchId/weighing", { schema: { tags: ["Production & MES"], summary: "Get Actual Weighed Records for Processing Batch" } }, productionController.getBatchWeighings.bind(productionController));
  fastify.post("/batches/:batchId/weighing", { schema: { tags: ["Production & MES"], summary: "Record Actual Weighed Quantity Alias" } }, productionController.recordBatchWeighing.bind(productionController));
  fastify.get("/batches/:batchId/weighing", { schema: { tags: ["Production & MES"], summary: "Get Actual Weighed Records Alias" } }, productionController.getBatchWeighings.bind(productionController));

  // Process Parameters (Task 25)
  fastify.get("/processing-batches/:batchId/process-parameters", { schema: { tags: ["Production & MES"], summary: "Get Process Parameters for Processing Batch" } }, productionController.getBatchProcessParameters.bind(productionController));
  fastify.get("/processing-batches/:batchId/steps/:stepId/process-parameters", { schema: { tags: ["Production & MES"], summary: "Get Process Parameters for Batch Step" } }, productionController.getBatchProcessParameters.bind(productionController));
  fastify.post("/processing-batches/:batchId/steps/:stepId/process-parameters", { schema: { tags: ["Production & MES"], summary: "Record Process Parameters for Batch Step" } }, productionController.recordBatchProcessParameters.bind(productionController));
  fastify.get("/batches/:batchId/process-parameters", { schema: { tags: ["Production & MES"], summary: "Get Process Parameters Alias" } }, productionController.getBatchProcessParameters.bind(productionController));
  fastify.get("/batches/:batchId/steps/:stepId/process-parameters", { schema: { tags: ["Production & MES"], summary: "Get Process Parameters for Step Alias" } }, productionController.getBatchProcessParameters.bind(productionController));
  fastify.post("/batches/:batchId/steps/:stepId/process-parameters", { schema: { tags: ["Production & MES"], summary: "Record Process Parameters Alias" } }, productionController.recordBatchProcessParameters.bind(productionController));

  // Processing Time Recording (Task 27)
  fastify.post("/processing-batches/:batchId/steps/:stepId/time/start", { schema: { tags: ["Production & MES"], summary: "Start Processing Time for Batch Step" } }, productionController.startBatchStepProcessingTime.bind(productionController));
  fastify.post("/processing-batches/:batchId/steps/:stepId/time/stop", { schema: { tags: ["Production & MES"], summary: "Stop Processing Time for Batch Step" } }, productionController.stopBatchStepProcessingTime.bind(productionController));
  fastify.get("/processing-batches/:batchId/processing-time", { schema: { tags: ["Production & MES"], summary: "Get Processing Time Records for Batch" } }, productionController.getBatchProcessingTimes.bind(productionController));
  fastify.get("/processing-batches/:batchId/steps/:stepId/processing-time", { schema: { tags: ["Production & MES"], summary: "Get Processing Time Records for Batch Step" } }, productionController.getBatchProcessingTimes.bind(productionController));
  fastify.post("/batches/:batchId/steps/:stepId/time/start", { schema: { tags: ["Production & MES"], summary: "Start Batch Step Time Alias" } }, productionController.startBatchStepProcessingTime.bind(productionController));
  fastify.post("/batches/:batchId/steps/:stepId/time/stop", { schema: { tags: ["Production & MES"], summary: "Stop Batch Step Time Alias" } }, productionController.stopBatchStepProcessingTime.bind(productionController));
  fastify.get("/batches/:batchId/processing-time", { schema: { tags: ["Production & MES"], summary: "Get Processing Time Records Alias" } }, productionController.getBatchProcessingTimes.bind(productionController));
  fastify.get("/batches/:batchId/steps/:stepId/processing-time", { schema: { tags: ["Production & MES"], summary: "Get Step Processing Time Records Alias" } }, productionController.getBatchProcessingTimes.bind(productionController));

  // Yield Recording (Task 28)
  fastify.post("/processing-batches/:batchId/yield", { schema: { tags: ["Production & MES"], summary: "Record Actual Yield for Processing Batch" } }, productionController.recordBatchYield.bind(productionController));
  fastify.get("/processing-batches/:batchId/yield", { schema: { tags: ["Production & MES"], summary: "Get Actual Yield Records and Calculations for Processing Batch" } }, productionController.getBatchYield.bind(productionController));
  fastify.post("/batches/:batchId/yield", { schema: { tags: ["Production & MES"], summary: "Record Actual Yield Alias" } }, productionController.recordBatchYield.bind(productionController));
  fastify.get("/batches/:batchId/yield", { schema: { tags: ["Production & MES"], summary: "Get Actual Yield Records Alias" } }, productionController.getBatchYield.bind(productionController));

  // Scrap / Loss Recording (Task 29)
  fastify.post("/processing-batches/:batchId/scrap-loss", { schema: { tags: ["Production & MES"], summary: "Record Scrap / Loss for Processing Batch" } }, productionController.recordBatchScrapLoss.bind(productionController));
  fastify.get("/processing-batches/:batchId/scrap-loss", { schema: { tags: ["Production & MES"], summary: "Get Scrap / Loss Records and Summary for Processing Batch" } }, productionController.getBatchScrapLoss.bind(productionController));
  fastify.post("/batches/:batchId/scrap-loss", { schema: { tags: ["Production & MES"], summary: "Record Scrap / Loss Alias" } }, productionController.recordBatchScrapLoss.bind(productionController));
  fastify.get("/batches/:batchId/scrap-loss", { schema: { tags: ["Production & MES"], summary: "Get Scrap / Loss Records Alias" } }, productionController.getBatchScrapLoss.bind(productionController));

  // Equipment Usage Recording (Task 30)
  fastify.post("/processing-batches/:batchId/equipment-usage", { schema: { tags: ["Production & MES"], summary: "Record Equipment Usage for Processing Batch" } }, productionController.recordBatchEquipmentUsage.bind(productionController));
  fastify.get("/processing-batches/:batchId/equipment-usage", { schema: { tags: ["Production & MES"], summary: "Get Equipment Usage Records and Available Equipment for Processing Batch" } }, productionController.getBatchEquipmentUsage.bind(productionController));
  fastify.post("/batches/:batchId/equipment-usage", { schema: { tags: ["Production & MES"], summary: "Record Equipment Usage Alias" } }, productionController.recordBatchEquipmentUsage.bind(productionController));
  fastify.get("/batches/:batchId/equipment-usage", { schema: { tags: ["Production & MES"], summary: "Get Equipment Usage Records Alias" } }, productionController.getBatchEquipmentUsage.bind(productionController));

  // Labour Recording (Task 31)
  fastify.post("/processing-batches/:batchId/labour", { schema: { tags: ["Production & MES"], summary: "Record Labour for Processing Batch" } }, productionController.recordBatchLabour.bind(productionController));
  fastify.get("/processing-batches/:batchId/labour", { schema: { tags: ["Production & MES"], summary: "Get Labour Records and Available Employees for Processing Batch" } }, productionController.getBatchLabour.bind(productionController));
  fastify.post("/batches/:batchId/labour", { schema: { tags: ["Production & MES"], summary: "Record Labour Alias" } }, productionController.recordBatchLabour.bind(productionController));
  fastify.get("/batches/:batchId/labour", { schema: { tags: ["Production & MES"], summary: "Get Labour Records Alias" } }, productionController.getBatchLabour.bind(productionController));

  // Batch Completion (Task 32)
  fastify.get("/processing-batches/:batchId/completion-readiness", { schema: { tags: ["Production & MES"], summary: "Get Processing Batch Completion Readiness & Checklist" } }, productionController.getBatchCompletionReadiness.bind(productionController));
  fastify.post("/processing-batches/:batchId/complete", { schema: { tags: ["Production & MES"], summary: "Complete Processing Batch" } }, productionController.completeProcessingBatch.bind(productionController));
  fastify.get("/batches/:batchId/completion-readiness", { schema: { tags: ["Production & MES"], summary: "Get Batch Completion Readiness Alias" } }, productionController.getBatchCompletionReadiness.bind(productionController));
  fastify.post("/batches/:batchId/complete", { schema: { tags: ["Production & MES"], summary: "Complete Batch Alias" } }, productionController.completeProcessingBatch.bind(productionController));

  // CCP Checks & Pass / Fail Evaluation (Task 34)
  fastify.get("/processing-batches/:batchId/ccp-checks", { schema: { tags: ["Production & MES"], summary: "Get Processing Batch CCP Checks" } }, productionController.getBatchCcpChecks.bind(productionController));
  fastify.post("/processing-batches/:batchId/ccp-checks", { schema: { tags: ["Production & MES"], summary: "Record Processing Batch CCP Check" } }, productionController.recordBatchCcpCheck.bind(productionController));
  fastify.post("/processing-batches/:batchId/ccp-checks/:checkId/evaluate", { schema: { tags: ["Production & MES"], summary: "Evaluate CCP Check Pass / Fail" } }, productionController.evaluateCcpCheck.bind(productionController));
  fastify.post("/processing-batches/:batchId/ccp-checks/:checkId/correct", { schema: { tags: ["Production & MES"], summary: "Correct CCP Check Result" } }, productionController.evaluateCcpCheck.bind(productionController));
  fastify.get("/batches/:batchId/ccp-checks", { schema: { tags: ["Production & MES"], summary: "Get Batch CCP Checks Alias" } }, productionController.getBatchCcpChecks.bind(productionController));
  fastify.post("/batches/:batchId/ccp-checks", { schema: { tags: ["Production & MES"], summary: "Record Batch CCP Check Alias" } }, productionController.recordBatchCcpCheck.bind(productionController));
  fastify.post("/batches/:batchId/ccp-checks/:checkId/evaluate", { schema: { tags: ["Production & MES"], summary: "Evaluate Batch CCP Check Alias" } }, productionController.evaluateCcpCheck.bind(productionController));
  fastify.post("/batches/:batchId/ccp-checks/:checkId/correct", { schema: { tags: ["Production & MES"], summary: "Correct Batch CCP Check Alias" } }, productionController.evaluateCcpCheck.bind(productionController));

  // HMI & Downtime
  fastify.post("/hmi/entry", { schema: { tags: ["Production & MES"], summary: "Record Operator HMI Good/Scrap Units" } }, productionController.recordOperatorEntry.bind(productionController));
  fastify.get("/downtime", { schema: { tags: ["Production & MES"], summary: "List Downtime Events" } }, productionController.getDowntime.bind(productionController));
  fastify.post("/downtime", { schema: { tags: ["Production & MES"], summary: "Log Downtime / Stoppage Event" } }, productionController.logDowntime.bind(productionController));

  // Plant Manager Extended Endpoints
  fastify.get("/hb-logs", { schema: { tags: ["Production & MES"], summary: "List Pitch Hour Logs" } }, productionController.getHbLogs.bind(productionController));
  fastify.post("/hb-logs", { schema: { tags: ["Production & MES"], summary: "Create Pitch Hour Log" } }, productionController.createHbLog.bind(productionController));
  fastify.get("/oee", { schema: { tags: ["Production & MES"], summary: "Get Plant & Line OEE Breakdown" } }, productionController.getOEE.bind(productionController));
  fastify.get("/performance", { schema: { tags: ["Production & MES"], summary: "Get SMED & Micro-Stops Performance" } }, productionController.getPerformance.bind(productionController));
  fastify.get("/machines", { schema: { tags: ["Production & MES"], summary: "List Floor Machines Telemetry" } }, productionController.getMachines.bind(productionController));
  fastify.patch("/machines/:id/status", { schema: { tags: ["Production & MES"], summary: "Toggle Machine Status" } }, productionController.updateMachineStatus.bind(productionController));
  fastify.get("/shift-handoffs", { schema: { tags: ["Production & MES"], summary: "List Shift Handoff Logs" } }, productionController.getShiftHandoffs.bind(productionController));
  fastify.post("/shift-handoffs", { schema: { tags: ["Production & MES"], summary: "Create Shift Handoff Log" } }, productionController.createShiftHandoff.bind(productionController));
  fastify.get("/shift-performance", { schema: { tags: ["Production & MES"], summary: "Get Multi-Shift Output Performance" } }, productionController.getShiftPerformance.bind(productionController));
}
