import { FastifyReply, FastifyRequest } from "fastify";
import { maintenanceService } from "./maintenance.service.js";
import { createWorkOrderSchema, updateWorkOrderStatusSchema } from "./maintenance.schema.js";
import { formatSuccess } from "../../shared/utils/responseFormatter.js";

import { resolvePlantId } from "../../shared/utils/tenantContext.js";

export class MaintenanceController {
  async getWorkOrders(request: FastifyRequest, reply: FastifyReply) {
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await maintenanceService.listWorkOrders(request.user.tenantId, plantId);
    return reply.send(formatSuccess(data));
  }

  async getBreakdowns(request: FastifyRequest, reply: FastifyReply) {
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await maintenanceService.listBreakdowns(request.user.tenantId, plantId);
    return reply.send(formatSuccess(data));
  }

  async reportBreakdown(request: FastifyRequest, reply: FastifyReply) {
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await maintenanceService.reportBreakdown(request.user.tenantId, plantId, request.body, request.user.userId);
    return reply.status(201).send(formatSuccess(data, "Breakdown logged and emergency repair ticket dispatched"));
  }

  async updateBreakdown(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await maintenanceService.updateBreakdown(request.user.tenantId, request.params.id, request.body);
    return reply.send(formatSuccess(data, `Breakdown ${request.params.id} updated successfully`));
  }

  async resolveBreakdown(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await maintenanceService.resolveBreakdown(request.user.tenantId, request.params.id, request.body);
    return reply.send(formatSuccess(data, `Breakdown ${request.params.id} resolved and equipment restored`));
  }

  async deleteBreakdown(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await maintenanceService.deleteBreakdown(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, `Breakdown record deleted`));
  }

  async getHistory(request: FastifyRequest, reply: FastifyReply) {
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await maintenanceService.listHistory(request.user.tenantId, plantId);
    return reply.send(formatSuccess(data));
  }

  async exportHistory(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await maintenanceService.exportHistoryDossier(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, `History dossier exported successfully for ${request.params.id}`));
  }

  async updateAsset(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await maintenanceService.updateAsset(request.user.tenantId, request.params.id, request.body);
    return reply.send(formatSuccess(data, `Asset ${request.params.id} updated successfully`));
  }

  async getTroubleshooting(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.listTroubleshooting(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async saveTroubleshootingStep(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.saveTroubleshootingStep(request.user.tenantId, request.body);
    return reply.send(formatSuccess(data, "Troubleshooting step recorded"));
  }

  async saveTroubleshootingDraft(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.saveTroubleshootingDraft(request.user.tenantId, request.body);
    return reply.send(formatSuccess(data, "Troubleshooting draft saved"));
  }

  async saveTroubleshootingSolution(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.saveTroubleshootingSolution(request.user.tenantId, request.body);
    return reply.status(201).send(formatSuccess(data, "Troubleshooting solution saved successfully"));
  }

  async createWorkOrder(request: FastifyRequest, reply: FastifyReply) {
    const input = createWorkOrderSchema.parse(request.body);
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await maintenanceService.createWorkOrder(request.user.tenantId, plantId, input, request.user.userId);
    return reply.status(201).send(formatSuccess(data, "Maintenance Work Order created"));
  }

  async updateWorkOrderStatus(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const input = updateWorkOrderStatusSchema.parse(request.body);
    const data = await maintenanceService.updateWorkOrderStatus(tenantId, request.params.id, input);
    return reply.send(formatSuccess(data, `Work Order status updated to ${input.status}`));
  }

  async updateWorkOrder(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.updateWorkOrder(tenantId, request.params.id, request.body);
    return reply.send(formatSuccess(data, `Work Order ${request.params.id} updated successfully`));
  }

  async deleteWorkOrder(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.deleteWorkOrder(tenantId, request.params.id);
    return reply.send(formatSuccess(data, `Work Order ${request.params.id} deleted successfully`));
  }

  async getPMSchedules(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.listPMSchedules(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async createPMSchedule(request: FastifyRequest, reply: FastifyReply) {
    const body = request.body as { title: string; assetId?: string; frequency?: string; assignedTo?: string; dueDate?: string; status?: string };
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await maintenanceService.createPMSchedule(request.user.tenantId, plantId, body);
    return reply.status(201).send(formatSuccess(data, "PM Schedule created successfully"));
  }

  async updatePMSchedule(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const data = await maintenanceService.updatePMSchedule(request.user.tenantId, id, request.body);
    return reply.send(formatSuccess(data, "PM Schedule updated successfully"));
  }

  async deletePMSchedule(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const data = await maintenanceService.deletePMSchedule(request.user.tenantId, id);
    return reply.send(formatSuccess(data, "PM Schedule deleted successfully"));
  }

  async getPMChecklistTemplates(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.listPMChecklistTemplates(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async createPMChecklistTemplate(request: FastifyRequest, reply: FastifyReply) {
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await maintenanceService.createPMChecklistTemplate(request.user.tenantId, plantId, request.body);
    return reply.status(201).send(formatSuccess(data, "PM Checklist template created successfully"));
  }

  async executePMChecklist(request: FastifyRequest, reply: FastifyReply) {
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await maintenanceService.executePMChecklist(request.user.tenantId, plantId, request.body);
    return reply.status(201).send(formatSuccess(data, "PM Checklist executed & signed off successfully"));
  }

  async savePMChecklistDraft(request: FastifyRequest, reply: FastifyReply) {
    const plantId = await resolvePlantId(request.user.tenantId, request.user.plantId);
    const data = await maintenanceService.savePMChecklistDraft(request.user.tenantId, plantId, request.body);
    return reply.send(formatSuccess(data, "PM Checklist draft saved successfully"));
  }

  async getPM(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.listPM(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async getCalendar(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.listCalendar(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async getNotifications(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.listNotifications(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async markNotificationRead(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request as any).user?.tenantId;
    const data = await maintenanceService.markNotificationRead(request.params.id, tenantId);
    return reply.send(formatSuccess(data, "Notification marked as read"));
  }

  async markAllNotificationsRead(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.markAllNotificationsRead(request.user.tenantId);
    return reply.send(formatSuccess(data, "All notifications marked as read"));
  }

  async clearNotifications(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.clearNotifications(request.user.tenantId);
    return reply.send(formatSuccess(data, "All notifications cleared"));
  }

  async getProfile(request: FastifyRequest, reply: FastifyReply) {
    const userId = (request.user as any)?.userId || (request.user as any)?.id;
    const userEmail = (request.user as any)?.email;
    const data = await maintenanceService.listProfile(request.user.tenantId, userId, userEmail);
    return reply.send(formatSuccess(data));
  }

  async updateProfile(request: FastifyRequest, reply: FastifyReply) {
    const userId = (request.user as any)?.userId || (request.user as any)?.id;
    const data = await maintenanceService.updateProfile(request.user.tenantId, userId, request.body);
    return reply.send(formatSuccess(data, "Profile updated successfully"));
  }

  async getFailureCodes(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.listFailureCodes(request.user.tenantId);
    return reply.send(formatSuccess(data));
  }

  async createFailureCode(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.createFailureCode(request.user.tenantId, request.body);
    return reply.status(201).send(formatSuccess(data, "Failure code added to catalog"));
  }

  async deleteFailureCode(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await maintenanceService.deleteFailureCode(request.user.tenantId, request.params.id);
    return reply.send(formatSuccess(data, "Failure code deleted"));
  }

  async getSpareParts(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.listSpareParts(tenantId);
    return reply.send(formatSuccess(data));
  }

  async createSparePart(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.createSparePart(tenantId, request.body);
    return reply.status(201).send(formatSuccess(data, "Spare part created successfully"));
  }

  async updateSparePart(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.updateSparePart(tenantId, request.params.id, request.body);
    return reply.send(formatSuccess(data, "Spare part updated successfully"));
  }

  async deleteSparePart(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.deleteSparePart(tenantId, request.params.id);
    return reply.send(formatSuccess(data, "Spare part deleted successfully"));
  }

  async getCalibrations(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.listCalibrations(tenantId);
    return reply.send(formatSuccess(data));
  }

  async createCalibration(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.createCalibration(tenantId, request.body);
    return reply.status(201).send(formatSuccess(data, "Calibration recorded successfully"));
  }

  async getReliabilityMetrics(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.getReliabilityMetrics(request.user.tenantId, request.user.plantId);
    return reply.send(formatSuccess(data));
  }

  async getRCAInvestigations(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.getRCAInvestigations(request.user.tenantId);
    return reply.send(formatSuccess(data, "RCA investigations fetched successfully"));
  }

  async createRCAInvestigation(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.createRCAInvestigation(request.user.tenantId, request.body);
    return reply.status(201).send(formatSuccess(data, "RCA investigation created successfully"));
  }

  async exportReliabilityReport(request: FastifyRequest, reply: FastifyReply) {
    const data = await maintenanceService.exportReliabilityReport(request.user.tenantId);
    return reply.send(formatSuccess(data, "Reliability analytics report exported successfully"));
  }

  async saveWorkOrderExecution(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.saveWorkOrderExecution(tenantId, id, request.body);
    return reply.send(formatSuccess(data, "Repair actions and verification test results saved successfully"));
  }

  async issueWorkOrderPart(request: FastifyRequest, reply: FastifyReply) {
    const { id } = (request.params || {}) as { id?: string };
    const tenantId = (request.user as any)?.tenantId;
    const body = (request.body || {}) as any;
    const data = await maintenanceService.issueWorkOrderPart(tenantId, { workOrderId: id, ...body });
    return reply.status(201).send(formatSuccess(data, "Spare part issued successfully to work order"));
  }

  async signOffWorkOrder(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.signOffWorkOrder(tenantId, id, request.body, request.user.userId);
    return reply.send(formatSuccess(data, "Work order verified and signed off successfully"));
  }

  async addWorkOrderComment(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.addWorkOrderComment(tenantId, id, request.body, (request.user as any)?.email || request.user.userId);
    return reply.status(201).send(formatSuccess(data, "Comment logged to work order activity trail"));
  }

  async getReports(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.listReports(tenantId);
    return reply.send(formatSuccess(data));
  }

  async getReportsSummary(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.getReportsSummary(tenantId);
    return reply.send(formatSuccess(data));
  }

  async createReport(request: FastifyRequest, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const userId = (request.user as any)?.userId;
    const data = await maintenanceService.createReport(tenantId, request.body, userId);
    return reply.status(201).send(formatSuccess(data, "Maintenance report template created successfully"));
  }

  async updateReport(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.updateReport(tenantId, request.params.id, request.body);
    return reply.send(formatSuccess(data, "Maintenance report template updated successfully"));
  }

  async deleteReport(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await maintenanceService.deleteReport(tenantId, request.params.id);
    return reply.send(formatSuccess(data, "Maintenance report template deleted successfully"));
  }

  async generateReport(request: FastifyRequest<{ Params: { id: string }; Body: { format?: string } }>, reply: FastifyReply) {
    const tenantId = (request.user as any)?.tenantId;
    const format = (request.body as any)?.format || "CSV";
    const data = await maintenanceService.generateReport(tenantId, request.params.id, format);
    return reply.send(formatSuccess(data, "Report data generated successfully"));
  }
}

export const maintenanceController = new MaintenanceController();
