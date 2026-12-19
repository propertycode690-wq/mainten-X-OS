import { FastifyInstance } from "fastify";
import { requirePolicyAction } from "../../config/rolePolicy.js";
import { maintenanceController } from "./maintenance.controller.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireModule } from "../../middleware/requireModule.js";
import { ForbiddenError } from "../../shared/errors/AppError.js";

export async function maintenanceRoutes(fastify: FastifyInstance) {
  fastify.addHook("preHandler", authenticate);
  fastify.addHook("preHandler", requireModule("maintain"));

  // Write access by responsibility. Reads stay open to authenticated users of the company.
  const admins = ["admin", "company_admin", "system_admin", "super_admin", "master_admin"];
  const floor = ["operator", "line_lead", "supervisor", "plant_manager"];
  const writeRules: Array<[RegExp, string | null, string[]]> = [
    [/\/(notifications(\/.*)?|profile)$/, null, []], // any authenticated user (own notifications / profile)
    [/\/breakdowns$/, "POST", ["maintenance", ...floor]], // anyone on the floor can report a breakdown
    [/\/work-orders$/, "POST", ["maintenance", "supervisor", "line_lead", "plant_manager"]],
    [/\/work-orders\/[^/]+\/comments$/, null, ["maintenance", ...floor]],
    [/\/work-orders\/[^/]+\/sign-off$/, null, ["supervisor", "plant_manager"]], // independent verification
    [/\/rca\/investigations$/, null, ["maintenance", "ci_engineer", "quality", "plant_manager"]],
    [/\/(reports(\/.*)?|reliability\/export|history\/[^/]+\/export)$/, null, ["maintenance", "plant_manager", "ci_engineer", "executive"]],
    [/.*/, null, ["maintenance", "plant_manager"]], // all other maintenance changes
  ];
  fastify.addHook("preHandler", async (request) => {
    if (request.method === "GET") return;
    const url = request.url.split("?")[0];
    const rule = writeRules.find(([rx, method]) => rx.test(url) && (!method || method === request.method));
    if (!rule || rule[2].length === 0) return;
    const role = String((request as any).user?.role || "").toLowerCase();
    if (admins.includes(role) || rule[2].includes(role)) return;
    throw new ForbiddenError(`Access denied for role [${role}] on this maintenance action.`);
  });

  fastify.get("/work-orders", { schema: { tags: ["Maintenance & CMMS"], summary: "List Work Orders" } }, maintenanceController.getWorkOrders.bind(maintenanceController));
  fastify.post("/work-orders", { schema: { tags: ["Maintenance & CMMS"], summary: "Create Work Order" } }, maintenanceController.createWorkOrder.bind(maintenanceController));
  fastify.put("/work-orders/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Update Work Order Details" } }, maintenanceController.updateWorkOrder.bind(maintenanceController));
  fastify.patch("/work-orders/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Update Work Order Details" } }, maintenanceController.updateWorkOrder.bind(maintenanceController));
  fastify.delete("/work-orders/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Delete Work Order" } }, maintenanceController.deleteWorkOrder.bind(maintenanceController));
  fastify.patch("/work-orders/:id/status", { schema: { tags: ["Maintenance & CMMS"], summary: "Advance Work Order Status" } }, maintenanceController.updateWorkOrderStatus.bind(maintenanceController));

  fastify.get("/breakdowns", { schema: { tags: ["Maintenance & CMMS"], summary: "List Breakdown Records" } }, maintenanceController.getBreakdowns.bind(maintenanceController));
  fastify.post("/breakdowns", { schema: { tags: ["Maintenance & CMMS"], summary: "Report Breakdown" } }, maintenanceController.reportBreakdown.bind(maintenanceController));
  fastify.put("/breakdowns/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Update Breakdown Details" } }, maintenanceController.updateBreakdown.bind(maintenanceController));
  fastify.patch("/breakdowns/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Update Breakdown Details" } }, maintenanceController.updateBreakdown.bind(maintenanceController));
  fastify.post("/breakdowns/:id/resolve", { schema: { tags: ["Maintenance & CMMS"], summary: "Resolve Breakdown" } }, maintenanceController.resolveBreakdown.bind(maintenanceController));
  fastify.delete("/breakdowns/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Delete Breakdown Record" } }, maintenanceController.deleteBreakdown.bind(maintenanceController));
  fastify.get("/history", { schema: { tags: ["Maintenance & CMMS"], summary: "List Maintenance History" } }, maintenanceController.getHistory.bind(maintenanceController));
  fastify.post("/history/:id/export", { schema: { tags: ["Maintenance & CMMS"], summary: "Export History Dossier" } }, maintenanceController.exportHistory.bind(maintenanceController));
  fastify.get("/troubleshooting", { schema: { tags: ["Maintenance & CMMS"], summary: "List Troubleshooting Solutions" } }, maintenanceController.getTroubleshooting.bind(maintenanceController));
  fastify.post("/troubleshooting/step", { schema: { tags: ["Maintenance & CMMS"], summary: "Save Troubleshooting Step Progress" } }, maintenanceController.saveTroubleshootingStep.bind(maintenanceController));
  fastify.post("/troubleshooting/draft", { schema: { tags: ["Maintenance & CMMS"], summary: "Save Troubleshooting Draft" } }, maintenanceController.saveTroubleshootingDraft.bind(maintenanceController));
  fastify.post("/troubleshooting", { schema: { tags: ["Maintenance & CMMS"], summary: "Create Verified Troubleshooting Solution" } }, maintenanceController.saveTroubleshootingSolution.bind(maintenanceController));
  fastify.patch("/assets/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Update Equipment Asset Master Details" } }, maintenanceController.updateAsset.bind(maintenanceController));

  fastify.get("/pm-schedules", { schema: { tags: ["Maintenance & CMMS"], summary: "List Preventive Maintenance Schedules" } }, maintenanceController.getPMSchedules.bind(maintenanceController));
  fastify.post("/pm-schedules", { schema: { tags: ["Maintenance & CMMS"], summary: "Create PM Schedule" } }, maintenanceController.createPMSchedule.bind(maintenanceController));
  fastify.put("/pm-schedules/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Update PM Schedule" } }, maintenanceController.updatePMSchedule.bind(maintenanceController));
  fastify.patch("/pm-schedules/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Update PM Schedule" } }, maintenanceController.updatePMSchedule.bind(maintenanceController));
  fastify.delete("/pm-schedules/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Delete PM Schedule" } }, maintenanceController.deletePMSchedule.bind(maintenanceController));
  fastify.get("/pm-checklists/templates", { schema: { tags: ["Maintenance & CMMS"], summary: "List PM Checklist Templates" } }, maintenanceController.getPMChecklistTemplates.bind(maintenanceController));
  fastify.post("/pm-checklists/templates", { schema: { tags: ["Maintenance & CMMS"], summary: "Create PM Checklist Template" } }, maintenanceController.createPMChecklistTemplate.bind(maintenanceController));
  fastify.post("/pm-checklists/execute", { schema: { tags: ["Maintenance & CMMS"], summary: "Execute PM Checklist" } }, maintenanceController.executePMChecklist.bind(maintenanceController));
  fastify.post("/pm-checklists/draft", { schema: { tags: ["Maintenance & CMMS"], summary: "Save PM Checklist Draft" } }, maintenanceController.savePMChecklistDraft.bind(maintenanceController));
  fastify.post("/pm/execute", { schema: { tags: ["Maintenance & CMMS"], summary: "Execute PM" } }, maintenanceController.executePMChecklist.bind(maintenanceController));
  fastify.get("/pm", { schema: { tags: ["Maintenance & CMMS"], summary: "List Preventive Maintenance" } }, maintenanceController.getPM.bind(maintenanceController));
  fastify.get("/calendar", { schema: { tags: ["Maintenance & CMMS"], summary: "List Maintenance Calendar Events" } }, maintenanceController.getCalendar.bind(maintenanceController));
  fastify.get("/notifications", { schema: { tags: ["Maintenance & CMMS"], summary: "List Maintenance Notifications" } }, maintenanceController.getNotifications.bind(maintenanceController));
  fastify.patch("/notifications/:id/read", { schema: { tags: ["Maintenance & CMMS"], summary: "Mark Notification as Read" } }, maintenanceController.markNotificationRead.bind(maintenanceController));
  fastify.post("/notifications/mark-all-read", { schema: { tags: ["Maintenance & CMMS"], summary: "Mark All Notifications as Read" } }, maintenanceController.markAllNotificationsRead.bind(maintenanceController));
  fastify.delete("/notifications", { schema: { tags: ["Maintenance & CMMS"], summary: "Clear All Notifications" } }, maintenanceController.clearNotifications.bind(maintenanceController));
  fastify.get("/profile", { schema: { tags: ["Maintenance & CMMS"], summary: "Get Maintenance Technician Profile" } }, maintenanceController.getProfile.bind(maintenanceController));
  fastify.patch("/profile", { schema: { tags: ["Maintenance & CMMS"], summary: "Update Maintenance Technician Profile" } }, maintenanceController.updateProfile.bind(maintenanceController));
  fastify.put("/profile", { schema: { tags: ["Maintenance & CMMS"], summary: "Update Maintenance Technician Profile" } }, maintenanceController.updateProfile.bind(maintenanceController));
  fastify.get("/failure-codes", { schema: { tags: ["Maintenance & CMMS"], summary: "List Standardized Failure Codes" } }, maintenanceController.getFailureCodes.bind(maintenanceController));
  fastify.post("/failure-codes", { schema: { tags: ["Maintenance & CMMS"], summary: "Create Failure Code" } }, maintenanceController.createFailureCode.bind(maintenanceController));
  fastify.delete("/failure-codes/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Delete Failure Code" } }, maintenanceController.deleteFailureCode.bind(maintenanceController));
  fastify.post("/work-orders/:id/execution", { schema: { tags: ["Maintenance & CMMS"], summary: "Save Work Order Execution Record" } }, maintenanceController.saveWorkOrderExecution.bind(maintenanceController));
  fastify.patch("/work-orders/:id/execution", { schema: { tags: ["Maintenance & CMMS"], summary: "Update Work Order Execution Record" } }, maintenanceController.saveWorkOrderExecution.bind(maintenanceController));
  fastify.post("/work-orders/:id/parts", { schema: { tags: ["Maintenance & CMMS"], summary: "Issue Spare Part to Work Order" } }, maintenanceController.issueWorkOrderPart.bind(maintenanceController));
  fastify.post("/spare-parts/issue", { schema: { tags: ["Maintenance & CMMS"], summary: "Issue Spare Part" } }, maintenanceController.issueWorkOrderPart.bind(maintenanceController));
  fastify.post("/work-orders/:id/sign-off", { preHandler: [requirePolicyAction("WO_SIGNOFF")], schema: { tags: ["Maintenance & CMMS"], summary: "Supervisor Work Order Sign-Off" } }, maintenanceController.signOffWorkOrder.bind(maintenanceController));
  fastify.post("/work-orders/:id/comments", { schema: { tags: ["Maintenance & CMMS"], summary: "Add Work Order Comment" } }, maintenanceController.addWorkOrderComment.bind(maintenanceController));

  fastify.get("/spare-parts", { schema: { tags: ["Maintenance & CMMS"], summary: "List Spare Parts Inventory" } }, maintenanceController.getSpareParts.bind(maintenanceController));
  fastify.post("/spare-parts", { schema: { tags: ["Maintenance & CMMS"], summary: "Create Spare Part" } }, maintenanceController.createSparePart.bind(maintenanceController));
  fastify.patch("/spare-parts/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Update Spare Part" } }, maintenanceController.updateSparePart.bind(maintenanceController));
  fastify.put("/spare-parts/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Update Spare Part" } }, maintenanceController.updateSparePart.bind(maintenanceController));
  fastify.delete("/spare-parts/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Delete Spare Part" } }, maintenanceController.deleteSparePart.bind(maintenanceController));
  fastify.get("/calibrations", { schema: { tags: ["Maintenance & CMMS"], summary: "List Instrument Calibrations" } }, maintenanceController.getCalibrations.bind(maintenanceController));
  fastify.post("/calibrations", { schema: { tags: ["Maintenance & CMMS"], summary: "Log Instrument Calibration" } }, maintenanceController.createCalibration.bind(maintenanceController));
  fastify.get("/reliability", { schema: { tags: ["Maintenance & CMMS"], summary: "Get Plant MTBF & Reliability Metrics" } }, maintenanceController.getReliabilityMetrics.bind(maintenanceController));
  fastify.get("/reliability/rca", { schema: { tags: ["Maintenance & CMMS"], summary: "List Reliability RCA Investigations" } }, maintenanceController.getRCAInvestigations.bind(maintenanceController));
  fastify.get("/rca/investigations", { schema: { tags: ["Maintenance & CMMS"], summary: "List RCA Investigations" } }, maintenanceController.getRCAInvestigations.bind(maintenanceController));
  fastify.post("/rca/investigations", { schema: { tags: ["Maintenance & CMMS"], summary: "Create RCA Investigation" } }, maintenanceController.createRCAInvestigation.bind(maintenanceController));
  fastify.post("/reliability/export", { schema: { tags: ["Maintenance & CMMS"], summary: "Export Reliability Report" } }, maintenanceController.exportReliabilityReport.bind(maintenanceController));

  fastify.get("/reports", { schema: { tags: ["Maintenance & CMMS"], summary: "List Maintenance Report Templates" } }, maintenanceController.getReports.bind(maintenanceController));
  fastify.get("/reports/summary", { schema: { tags: ["Maintenance & CMMS"], summary: "Get Maintenance Reports Summary Metrics" } }, maintenanceController.getReportsSummary.bind(maintenanceController));
  fastify.post("/reports", { schema: { tags: ["Maintenance & CMMS"], summary: "Create Maintenance Report Template" } }, maintenanceController.createReport.bind(maintenanceController));
  fastify.put("/reports/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Update Maintenance Report Template" } }, maintenanceController.updateReport.bind(maintenanceController));
  fastify.delete("/reports/:id", { schema: { tags: ["Maintenance & CMMS"], summary: "Delete Maintenance Report Template" } }, maintenanceController.deleteReport.bind(maintenanceController));
  fastify.post("/reports/:id/generate", { schema: { tags: ["Maintenance & CMMS"], summary: "Generate Live Maintenance Report Data & Export" } }, maintenanceController.generateReport.bind(maintenanceController));
}
