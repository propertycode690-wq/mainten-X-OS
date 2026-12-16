"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ciController = exports.CIController = void 0;
const ci_service_js_1 = require("./ci.service.js");
const responseFormatter_js_1 = require("../../shared/utils/responseFormatter.js");
class CIController {
    getUserContext(request) {
        const u = request.user || {};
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
    async getDashboardSummary(request, reply) {
        const { plantId, stage } = request.query || {};
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.getDashboardSummary(plantId, stage, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    // ============================================================================
    // 2. RCA INVESTIGATIONS
    // ============================================================================
    async getInvestigations(request, reply) {
        const { plantId, stage } = request.query || {};
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.listInvestigations(plantId, stage, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async getInvestigation(request, reply) {
        const data = await ci_service_js_1.ciService.getInvestigation(request.params.id);
        if (!data) {
            return reply.status(404).send({ success: false, message: "Investigation not found" });
        }
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async createInvestigation(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.createInvestigation(request.body, ctx);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "RCA Investigation initiated successfully"));
    }
    async updateInvestigation(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.updateInvestigation(request.params.id, request.body, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "RCA Investigation updated successfully"));
    }
    async advanceInvestigationPhase(request, reply) {
        const phase = request.body?.phase;
        if (!phase) {
            return reply.status(400).send({ success: false, message: "Next phase is required" });
        }
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.advanceInvestigationPhase(request.params.id, phase, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, `RCA ${request.params.id} phase advanced to "${phase}"`));
    }
    async deleteInvestigation(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.deleteInvestigation(request.params.id, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "RCA Investigation deleted successfully"));
    }
    async getRCASummary(request, reply) {
        const plantId = request.query?.plantId;
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.getRCASummary(plantId, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    // ============================================================================
    // 3. EVIDENCE LOCKER
    // ============================================================================
    async getEvidence(request, reply) {
        const rcaId = request.query?.rcaId;
        const data = await ci_service_js_1.ciService.listEvidence(rcaId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async uploadEvidenceFile(request, reply) {
        const body = (request.body || {});
        if (!body.fileName || !body.base64Data) {
            return reply.status(400).send({ success: false, message: "fileName and base64Data are required" });
        }
        const data = await ci_service_js_1.ciService.saveUploadedEvidenceFile({
            fileName: body.fileName,
            mimeType: body.mimeType,
            base64Data: body.base64Data,
        });
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "File uploaded successfully"));
    }
    async getEvidenceFile(request, reply) {
        const fs = await import("fs");
        const path = await import("path");
        const fullPath = ci_service_js_1.ciService.getUploadedEvidenceFilePath(request.params.filename);
        const ext = path.extname(fullPath).toLowerCase();
        const mimeMap = {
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
    async createEvidence(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.createEvidence(request.body, ctx);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Evidence logged successfully"));
    }
    async updateEvidence(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.updateEvidence(request.params.id, request.body, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Evidence updated"));
    }
    async deleteEvidence(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.deleteEvidence(request.params.id, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Evidence deleted"));
    }
    // ============================================================================
    // 4. HYPOTHESES & VALIDATION
    // ============================================================================
    async getHypotheses(request, reply) {
        const rcaId = request.query?.rcaId;
        const data = await ci_service_js_1.ciService.listHypotheses(rcaId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async createHypothesis(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.createHypothesis(request.body, ctx);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Hypothesis formulated successfully"));
    }
    async validateHypothesis(request, reply) {
        const { validationStatus, evidenceResult } = request.body || {};
        if (!validationStatus) {
            return reply.status(400).send({ success: false, message: "validationStatus is required" });
        }
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.validateHypothesis(request.params.id, validationStatus, evidenceResult, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, `Hypothesis marked as "${validationStatus}"`));
    }
    async deleteHypothesis(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.deleteHypothesis(request.params.id, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Hypothesis deleted"));
    }
    // ============================================================================
    // 5. CAPA ACTIONS
    // ============================================================================
    async getCapaActions(request, reply) {
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.listCapaActions({ ...(request.query || {}), tenantId });
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async createCapaAction(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.createCapaAction(request.body, ctx);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "CAPA Action created successfully"));
    }
    async updateCapaAction(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.updateCapaAction(request.params.id, request.body, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "CAPA Action updated successfully"));
    }
    async updateCapaStatus(request, reply) {
        const { status, completionDate, evidenceNotes } = request.body || {};
        if (!status) {
            return reply.status(400).send({ success: false, message: "Status is required" });
        }
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.updateCapaStatus(request.params.id, status, completionDate, evidenceNotes, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, `CAPA Action updated to ${status}`));
    }
    async verifyCapaEffectiveness(request, reply) {
        const { effectivenessResult } = request.body || {};
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.verifyCapaEffectiveness(request.params.id, effectivenessResult || "Verified Effective", ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "CAPA Action verified effective"));
    }
    async deleteCapaAction(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.deleteCapaAction(request.params.id, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "CAPA Action deleted"));
    }
    // ============================================================================
    // 6. LOSS ANALYSIS
    // ============================================================================
    async getLosses(request, reply) {
        const { plantId, category, stage } = request.query || {};
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.listLosses(plantId, category, stage, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async createLoss(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.createLoss(request.body, ctx);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Loss incident logged"));
    }
    async deleteLoss(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.deleteLoss(request.params.id, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Loss incident deleted"));
    }
    async getLossSummary(request, reply) {
        const plantId = request.query?.plantId;
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.getLossSummary(plantId, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    // ============================================================================
    // 7. CI PROJECTS & BENEFITS
    // ============================================================================
    async getProjects(request, reply) {
        const plantId = request.query?.plantId;
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.listProjects(plantId, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async getProject(request, reply) {
        const data = await ci_service_js_1.ciService.getProject(request.params.id);
        if (!data) {
            return reply.status(404).send({ success: false, message: "Project not found" });
        }
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async createProject(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.createProject(request.body, ctx);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "CI Project created successfully"));
    }
    async updateProject(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.updateProject(request.params.id, request.body, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "CI Project updated successfully"));
    }
    async deleteProject(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.deleteProject(request.params.id, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "CI Project deleted successfully"));
    }
    async verifyAndLockBenefit(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.verifyAndLockBenefit(request.params.id, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, `Project ${request.params.id} benefit certified and immutably locked`));
    }
    async unlockBenefit(request, reply) {
        const ctx = this.getUserContext(request);
        const justification = request.body?.justification || "Engineering review and metric recalculation";
        const data = await ci_service_js_1.ciService.unlockBenefit(request.params.id, justification, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, `Project ${request.params.id} benefit unlocked for recalculation`));
    }
    async getBenefitsSummary(request, reply) {
        const plantId = request.query?.plantId;
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.getBenefitsSummary(plantId, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    // ============================================================================
    // 8. STANDARDS LIBRARY
    // ============================================================================
    async getStandards(request, reply) {
        const { plantId, type } = request.query || {};
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.listStandards(plantId, type, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async createStandard(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.createStandard(request.body, ctx);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Standard published successfully"));
    }
    async updateStandard(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.updateStandard(request.params.id, request.body, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Standard revised successfully"));
    }
    async deleteStandard(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.deleteStandard(request.params.id, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Standard archived/deleted"));
    }
    // ============================================================================
    // 9. VERIFIED SOLUTIONS
    // ============================================================================
    async getSolutions(request, reply) {
        const { assetId, search } = request.query || {};
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.listSolutions(assetId, search, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async createSolution(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.createSolution(request.body, ctx);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Verified solution documented"));
    }
    async deleteSolution(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.deleteSolution(request.params.id, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Verified solution removed"));
    }
    // ============================================================================
    // 10. CAPEX PROJECTS
    // ============================================================================
    async getCapex(request, reply) {
        const plantId = request.query?.plantId;
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.listCapex(plantId, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async createCapex(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.createCapex(request.body, ctx);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, "Capex project proposal submitted"));
    }
    async deleteCapex(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.deleteCapex(request.params.id, ctx);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data, "Capex proposal removed"));
    }
    // ============================================================================
    // 11. RELIABILITY & BAD ACTORS
    // ============================================================================
    async getReliabilityRecords(request, reply) {
        const { plantId, onlyBadActors, stage } = request.query || {};
        const tenantId = request.user?.tenantId;
        const data = await ci_service_js_1.ciService.listReliabilityRecords(plantId, onlyBadActors === "true", stage, tenantId);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(data));
    }
    async launchRcaFromBadActor(request, reply) {
        const ctx = this.getUserContext(request);
        const data = await ci_service_js_1.ciService.launchRcaFromBadActor(request.params.assetId, ctx);
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(data, `RCA launched for Bad Actor asset ${request.params.assetId}`));
    }
}
exports.CIController = CIController;
exports.ciController = new CIController();
