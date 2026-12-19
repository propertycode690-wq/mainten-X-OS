import { FastifyReply, FastifyRequest } from "fastify";
import { ciService, UserContext } from "./ci.service.js";
import { formatSuccess } from "../../shared/utils/responseFormatter.js";

export class CIController {
  private getUserContext(request: FastifyRequest): UserContext {
    const u = (request.user as any) || {};
    return {
      tenantId: u.tenantId || null,
      plantId: u.plantId || null,
      userId: u.id || null,
      userName: u.name || u.email || "Lead CI Engineer",
    };
  }

  // ============================================================================
  // 1. DASHBOARD
  // ============================================================================
  async getDashboardSummary(request: FastifyRequest<{ Querystring: { plantId?: string; stage?: string } }>, reply: FastifyReply) {
    const { plantId, stage } = request.query || {};
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.getDashboardSummary(plantId, stage, tenantId);
    return reply.send(formatSuccess(data));
  }

  // ============================================================================
  // 2. RCA INVESTIGATIONS
  // ============================================================================
  async getInvestigations(request: FastifyRequest<{ Querystring: { plantId?: string; stage?: string } }>, reply: FastifyReply) {
    const { plantId, stage } = request.query || {};
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.listInvestigations(plantId, stage, tenantId);
    return reply.send(formatSuccess(data));
  }

  async getInvestigation(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await ciService.getInvestigation(request.params.id, (request.user as any)?.tenantId);
    if (!data) {
      return reply.status(404).send({ success: false, message: "Investigation not found" });
    }
    return reply.send(formatSuccess(data));
  }

  async createInvestigation(request: FastifyRequest, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.createInvestigation(request.body as any, ctx);
    return reply.status(201).send(formatSuccess(data, "RCA Investigation initiated successfully"));
  }

  async updateInvestigation(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.updateInvestigation(request.params.id, request.body as any, ctx);
    return reply.send(formatSuccess(data, "RCA Investigation updated successfully"));
  }

  async advanceInvestigationPhase(request: FastifyRequest<{ Params: { id: string }; Body: { phase: string } }>, reply: FastifyReply) {
    const phase = request.body?.phase;
    if (!phase) {
      return reply.status(400).send({ success: false, message: "Next phase is required" });
    }
    const ctx = this.getUserContext(request);
    const data = await ciService.advanceInvestigationPhase(request.params.id, phase, ctx);
    return reply.send(formatSuccess(data, `RCA ${request.params.id} phase advanced to "${phase}"`));
  }

  async deleteInvestigation(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.deleteInvestigation(request.params.id, ctx);
    return reply.send(formatSuccess(data, "RCA Investigation deleted successfully"));
  }

  async getRCASummary(request: FastifyRequest<{ Querystring: { plantId?: string } }>, reply: FastifyReply) {
    const plantId = request.query?.plantId;
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.getRCASummary(plantId, tenantId);
    return reply.send(formatSuccess(data));
  }

  // ============================================================================
  // 3. EVIDENCE LOCKER
  // ============================================================================
  async getEvidence(request: FastifyRequest<{ Querystring: { rcaId?: string } }>, reply: FastifyReply) {
    const rcaId = request.query?.rcaId;
    const data = await ciService.listEvidence(rcaId, (request.user as any)?.tenantId);
    return reply.send(formatSuccess(data));
  }

  async uploadEvidenceFile(request: FastifyRequest, reply: FastifyReply) {
    const body = (request.body || {}) as { fileName?: string; mimeType?: string; base64Data?: string };
    if (!body.fileName || !body.base64Data) {
      return reply.status(400).send({ success: false, message: "fileName and base64Data are required" });
    }
    const data = await ciService.saveUploadedEvidenceFile({
      fileName: body.fileName,
      mimeType: body.mimeType,
      base64Data: body.base64Data,
    });
    return reply.status(201).send(formatSuccess(data, "File uploaded successfully"));
  }

  async getEvidenceFile(request: FastifyRequest<{ Params: { filename: string } }>, reply: FastifyReply) {
    const fs = await import("fs");
    const path = await import("path");
    const fullPath = ciService.getUploadedEvidenceFilePath(request.params.filename);
    const ext = path.extname(fullPath).toLowerCase();
    const mimeMap: Record<string, string> = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".pdf": "application/pdf",
      ".csv": "text/csv",
      ".txt": "text/plain",
      ".xls": "application/vnd.ms-excel",
      ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
    reply.header("Content-Type", mimeMap[ext] || "application/octet-stream");
    return reply.send(fs.createReadStream(fullPath));
  }

  async createEvidence(request: FastifyRequest, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.createEvidence(request.body as any, ctx);
    return reply.status(201).send(formatSuccess(data, "Evidence logged successfully"));
  }

  async updateEvidence(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.updateEvidence(request.params.id, request.body as any, ctx);
    return reply.send(formatSuccess(data, "Evidence updated"));
  }

  async deleteEvidence(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.deleteEvidence(request.params.id, ctx);
    return reply.send(formatSuccess(data, "Evidence deleted"));
  }

  // ============================================================================
  // 4. HYPOTHESES & VALIDATION
  // ============================================================================
  async getHypotheses(request: FastifyRequest<{ Querystring: { rcaId?: string } }>, reply: FastifyReply) {
    const rcaId = request.query?.rcaId;
    const data = await ciService.listHypotheses(rcaId, (request.user as any)?.tenantId);
    return reply.send(formatSuccess(data));
  }

  async createHypothesis(request: FastifyRequest, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.createHypothesis(request.body as any, ctx);
    return reply.status(201).send(formatSuccess(data, "Hypothesis formulated successfully"));
  }

  async validateHypothesis(
    request: FastifyRequest<{
      Params: { id: string };
      Body: { validationStatus: "Confirmed Root Cause" | "Refuted" | "In Progress"; evidenceResult?: string };
    }>,
    reply: FastifyReply
  ) {
    const { validationStatus, evidenceResult } = request.body || {};
    if (!validationStatus) {
      return reply.status(400).send({ success: false, message: "validationStatus is required" });
    }
    const ctx = this.getUserContext(request);
    const data = await ciService.validateHypothesis(request.params.id, validationStatus, evidenceResult, ctx);
    return reply.send(formatSuccess(data, `Hypothesis marked as "${validationStatus}"`));
  }

  async deleteHypothesis(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.deleteHypothesis(request.params.id, ctx);
    return reply.send(formatSuccess(data, "Hypothesis deleted"));
  }

  // ============================================================================
  // 5. CAPA ACTIONS
  // ============================================================================
  async getCapaActions(
    request: FastifyRequest<{ Querystring: { rcaId?: string; projectId?: string; actionType?: string; status?: string; stage?: string } }>,
    reply: FastifyReply
  ) {
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.listCapaActions({ ...(request.query || {}), tenantId });
    return reply.send(formatSuccess(data));
  }

  async createCapaAction(request: FastifyRequest, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.createCapaAction(request.body as any, ctx);
    return reply.status(201).send(formatSuccess(data, "CAPA Action created successfully"));
  }

  async updateCapaAction(
    request: FastifyRequest<{ Params: { id: string }; Body: any }>,
    reply: FastifyReply
  ) {
    const ctx = this.getUserContext(request);
    const data = await ciService.updateCapaAction(request.params.id, request.body as any, ctx);
    return reply.send(formatSuccess(data, "CAPA Action updated successfully"));
  }

  async updateCapaStatus(
    request: FastifyRequest<{ Params: { id: string }; Body: { status: string; completionDate?: string; evidenceNotes?: string } }>,
    reply: FastifyReply
  ) {
    const { status, completionDate, evidenceNotes } = request.body || {};
    if (!status) {
      return reply.status(400).send({ success: false, message: "Status is required" });
    }
    const ctx = this.getUserContext(request);
    const data = await ciService.updateCapaStatus(request.params.id, status, completionDate, evidenceNotes, ctx);
    return reply.send(formatSuccess(data, `CAPA Action updated to ${status}`));
  }

  async verifyCapaEffectiveness(
    request: FastifyRequest<{
      Params: { id: string };
      Body: { effectivenessResult: string; verificationNotes?: string; returnStatus?: string };
    }>,
    reply: FastifyReply
  ) {
    const { effectivenessResult, verificationNotes, returnStatus } = request.body || {};
    const ctx = this.getUserContext(request);
    const data = await ciService.verifyCapaEffectiveness(
      request.params.id,
      effectivenessResult || "Effective",
      ctx,
      verificationNotes,
      returnStatus
    );
    return reply.send(formatSuccess(data, "Action verification recorded"));
  }

  async deleteCapaAction(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.deleteCapaAction(request.params.id, ctx);
    return reply.send(formatSuccess(data, "CAPA Action deleted"));
  }

  // ============================================================================
  // 6. LOSS ANALYSIS
  // ============================================================================
  async getLosses(request: FastifyRequest<{ Querystring: { plantId?: string; category?: string; stage?: string } }>, reply: FastifyReply) {
    const { plantId, category, stage } = request.query || {};
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.listLosses(plantId, category, stage, tenantId);
    return reply.send(formatSuccess(data));
  }

  async createLoss(request: FastifyRequest, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.createLoss(request.body as any, ctx);
    return reply.status(201).send(formatSuccess(data, "Loss incident logged"));
  }

  async deleteLoss(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.deleteLoss(request.params.id, ctx);
    return reply.send(formatSuccess(data, "Loss incident deleted"));
  }

  async getLossSummary(request: FastifyRequest<{ Querystring: { plantId?: string } }>, reply: FastifyReply) {
    const plantId = request.query?.plantId;
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.getLossSummary(plantId, tenantId);
    return reply.send(formatSuccess(data));
  }

  // ============================================================================
  // 7. CI PROJECTS & BENEFITS
  // ============================================================================
  async getProjects(request: FastifyRequest<{ Querystring: { plantId?: string } }>, reply: FastifyReply) {
    const plantId = request.query?.plantId;
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.listProjects(plantId, tenantId);
    return reply.send(formatSuccess(data));
  }

  async getProject(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const data = await ciService.getProject(request.params.id, (request.user as any)?.tenantId);
    if (!data) {
      return reply.status(404).send({ success: false, message: "Project not found" });
    }
    return reply.send(formatSuccess(data));
  }

  async createProject(request: FastifyRequest, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.createProject(request.body as any, ctx);
    return reply.status(201).send(formatSuccess(data, "CI Project created successfully"));
  }

  async updateProject(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.updateProject(request.params.id, request.body as any, ctx);
    return reply.send(formatSuccess(data, "CI Project updated successfully"));
  }

  async deleteProject(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.deleteProject(request.params.id, ctx);
    return reply.send(formatSuccess(data, "CI Project deleted successfully"));
  }

  async verifyAndLockBenefit(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.verifyAndLockBenefit(request.params.id, ctx);
    return reply.send(formatSuccess(data, `Project ${request.params.id} benefit certified and immutably locked`));
  }

  async unlockBenefit(request: FastifyRequest<{ Params: { id: string }; Body: { justification?: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const justification = request.body?.justification || "Engineering review and metric recalculation";
    const data = await ciService.unlockBenefit(request.params.id, justification, ctx);
    return reply.send(formatSuccess(data, `Project ${request.params.id} benefit unlocked for recalculation`));
  }

  async getBenefitsSummary(request: FastifyRequest<{ Querystring: { plantId?: string } }>, reply: FastifyReply) {
    const plantId = request.query?.plantId;
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.getBenefitsSummary(plantId, tenantId);
    return reply.send(formatSuccess(data));
  }

  // ============================================================================
  // 8. STANDARDS LIBRARY
  // ============================================================================
  async getStandards(request: FastifyRequest<{ Querystring: { plantId?: string; type?: string } }>, reply: FastifyReply) {
    const { plantId, type } = request.query || {};
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.listStandards(plantId, type, tenantId);
    return reply.send(formatSuccess(data));
  }

  async createStandard(request: FastifyRequest, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.createStandard(request.body as any, ctx);
    return reply.status(201).send(formatSuccess(data, "Standard published successfully"));
  }

  async updateStandard(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.updateStandard(request.params.id, request.body as any, ctx);
    return reply.send(formatSuccess(data, "Standard revised successfully"));
  }

  async deleteStandard(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.deleteStandard(request.params.id, ctx);
    return reply.send(formatSuccess(data, "Standard archived/deleted"));
  }

  // ============================================================================
  // 9. VERIFIED SOLUTIONS
  // ============================================================================
  async getSolutions(request: FastifyRequest<{ Querystring: { assetId?: string; search?: string } }>, reply: FastifyReply) {
    const { assetId, search } = request.query || {};
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.listSolutions(assetId, search, tenantId);
    return reply.send(formatSuccess(data));
  }

  async createSolution(request: FastifyRequest, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.createSolution(request.body as any, ctx);
    return reply.status(201).send(formatSuccess(data, "Verified solution documented"));
  }

  async deleteSolution(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.deleteSolution(request.params.id, ctx);
    return reply.send(formatSuccess(data, "Verified solution removed"));
  }

  // ============================================================================
  // 10. CAPEX PROJECTS
  // ============================================================================
  async getCapex(request: FastifyRequest<{ Querystring: { plantId?: string } }>, reply: FastifyReply) {
    const plantId = request.query?.plantId;
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.listCapex(plantId, tenantId);
    return reply.send(formatSuccess(data));
  }

  async createCapex(request: FastifyRequest, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.createCapex(request.body as any, ctx);
    return reply.status(201).send(formatSuccess(data, "Capex project proposal submitted"));
  }

  async deleteCapex(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.deleteCapex(request.params.id, ctx);
    return reply.send(formatSuccess(data, "Capex proposal removed"));
  }

  // ============================================================================
  // 11. RELIABILITY & BAD ACTORS
  // ============================================================================
  async getReliabilityRecords(
    request: FastifyRequest<{ Querystring: { plantId?: string; onlyBadActors?: string; stage?: string } }>,
    reply: FastifyReply
  ) {
    const { plantId, onlyBadActors, stage } = request.query || {};
    const tenantId = (request.user as any)?.tenantId;
    const data = await ciService.listReliabilityRecords(plantId, onlyBadActors === "true", stage, tenantId);
    return reply.send(formatSuccess(data));
  }

  async launchRcaFromBadActor(request: FastifyRequest<{ Params: { assetId: string } }>, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.launchRcaFromBadActor(request.params.assetId, ctx);
    return reply.status(201).send(formatSuccess(data, `RCA launched for Bad Actor asset ${request.params.assetId}`));
  }

  async getResponsibleUsers(request: FastifyRequest, reply: FastifyReply) {
    const ctx = this.getUserContext(request);
    const data = await ciService.getResponsibleUsers(ctx);
    return reply.send(formatSuccess(data));
  }
}

export const ciController = new CIController();
