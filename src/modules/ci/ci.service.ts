import fs from "fs";
import path from "path";
import { pool } from "../../config/database.js";
import { NotFoundError, ValidationError } from "../../shared/errors/AppError.js";
import { requireTenantId, resolvePlantId } from "../../shared/utils/tenantContext.js";
import { notifyHandoff } from "../../shared/utils/notifyHandoff.js";

export interface UserContext {
  tenantId?: string | null;
  plantId?: string | null;
  userId?: string | null;
  userName?: string;
}

export interface WhyTreeNode {
  id: string;
  question: string;
  answer: string;
}

export interface EightDSummary {
  d1Team?: string;
  d2Problem?: string;
  d3Containment?: string;
  d4RootCause?: string;
  d5CorrectiveAction?: string;
  d6Implementation?: string;
  d7Prevention?: string;
  d8Closure?: string;
}

export interface RCAInvestigationEntity {
  id: string;
  title: string;
  assetId: string;
  assetName: string;
  lineId: string;
  lineName: string;
  plantId: string;
  sourceBreakdownId?: string | null;
  sourceWorkOrderId?: string | null;
  severity: string;
  status: string;
  currentPhase: string;
  stage?: string;
  problemStatement: string;
  leadInvestigator: string;
  teamMembers?: string[];
  eventDate: string;
  daysActive: number;
  whyTree?: WhyTreeNode[];
  eightD?: EightDSummary;
  createdAt?: string;
  updatedAt?: string;
}

export interface CIProjectEntity {
  id: string;
  name: string;
  type: string;
  plantId: string;
  lineId: string;
  assetId?: string | null;
  linkedRcaId?: string | null;
  sponsor: string;
  owner: string;
  startDate: string;
  targetDate: string;
  status: string;
  progress: number;
  baselineMetric: string;
  targetMetric: string;
  currentMetric: string;
  projectedSavingsAnnual: number;
  realizedSavingsYTD: number;
  benefitStatus: string;
  lockedBy?: string | null;
  lockedAt?: string | null;
  unlockReason?: string | null;
  createdAt?: string;
}

export interface RcaEvidenceEntity {
  id: string;
  rcaId: string;
  type: string;
  title: string;
  details: string;
  fileUrl?: string | null;
  sampleId?: string | null;
  uploadedBy: string;
  date: string;
  updatedBy?: string | null;
  updatedAt?: string | null;
  activityHistory?: Array<{ action: string; by: string; at: string; details?: string }>;
  createdAt?: string;
}

export interface RcaHypothesisEntity {
  id: string;
  rcaId: string;
  statement: string;
  testMethod: string;
  evidenceResult?: string | null;
  validationStatus: string;
  validatedBy?: string | null;
  validatedAt?: string | null;
  createdAt?: string;
}

export interface CapaActionEntity {
  id: string;
  rcaId?: string | null;
  projectId?: string | null;
  description: string;
  actionType: string;
  owner: string;
  dueDate: string;
  priority: string;
  stage?: string;
  status: string;
  completionDate?: string | null;
  evidenceNotes?: string | null;
  effectivenessResult?: string | null;
  preventionMethod?: string | null;
  createdBy?: string | null;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  verificationDate?: string | null;
  createdAt?: string;
}

export interface CILossEntity {
  id: string;
  category: string;
  plantId: string;
  lineId: string;
  lineName?: string | null;
  assetId: string;
  assetName?: string | null;
  eventName: string;
  stage?: string;
  startTime?: string | null;
  endTime?: string | null;
  hoursLost: number;
  unitsLost: number;
  reworkQuantity?: number;
  inputQuantity?: number | null;
  actualOutput?: number | null;
  expectedOutput?: number | null;
  recordType?: string | null;
  materialName?: string | null;
  batchNumber?: string | null;
  issueCategory?: string | null;
  reportedBy?: string | null;
  financialImpactUSD: number;
  linkedRcaId?: string | null;
  linkedProjectId?: string | null;
  trend: string;
  date: string;
  createdAt?: string;
}

export interface CIStandardEntity {
  id: string;
  title: string;
  type: string;
  version: string;
  plantId: string;
  lineId: string;
  assetId?: string | null;
  sourceProjectId?: string | null;
  sourceRcaId?: string | null;
  owner: string;
  status: string;
  effectiveDate: string;
  reviewDate: string;
  approvedBy?: string | null;
  createdAt?: string;
}

export interface CIVerifiedSolutionEntity {
  id: string;
  assetId: string;
  assetName: string;
  failureMode: string;
  symptom: string;
  rootCause: string;
  solutionSteps: string;
  partsUsed?: string | null;
  sourceRcaId?: string | null;
  verifiedBy: string;
  verifiedDate: string;
  status: string;
  createdAt?: string;
}

export interface CICapexProjectEntity {
  id: string;
  name: string;
  plantId: string;
  lineId: string;
  assetId: string;
  linkedRcaId?: string | null;
  linkedProjectId?: string | null;
  budget: number;
  estimatedCost: number;
  actualCost: number;
  engineeringJustification: string;
  status: string;
  owner: string;
  targetCommissionDate: string;
  dossierRef: string;
  approvalStatus: string;
  createdAt?: string;
}

export interface CIReliabilityRecordEntity {
  id: string;
  assetId: string;
  assetName: string;
  lineId: string;
  lineName: string;
  plantId: string;
  failuresCount: number;
  totalDowntimeMin: number;
  mtbfHrs: number;
  mttrMin: number;
  lastFailureDate: string;
  failureCategory: string;
  criticality: string;
  stage?: string;
  isBadActor: boolean;
  badActorReason?: string | null;
  createdAt?: string;
}

const isUuid = (str?: string | null): boolean =>
  typeof str === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);

// Ownership of a CI record by the caller's company (child records through their investigation).
const CI_OWNER_SQL: Record<string, string> = {
  rca: "SELECT 1 FROM ci_rca_investigations WHERE id::text = $1 AND tenant_id = $2::uuid",
  evidence: "SELECT 1 FROM ci_rca_evidence e JOIN ci_rca_investigations r ON r.id::text = e.rca_id::text WHERE e.id::text = $1 AND r.tenant_id = $2::uuid",
  hypothesis: "SELECT 1 FROM ci_rca_hypotheses h JOIN ci_rca_investigations r ON r.id::text = h.rca_id::text WHERE h.id::text = $1 AND r.tenant_id = $2::uuid",
  capa: "SELECT 1 FROM ci_capa_actions WHERE id::text = $1 AND tenant_id = $2::uuid",
  loss: "SELECT 1 FROM ci_losses WHERE id::text = $1 AND tenant_id = $2::uuid",
  project: "SELECT 1 FROM ci_projects WHERE id::text = $1 AND tenant_id = $2::uuid",
  standard: "SELECT 1 FROM ci_standards WHERE id::text = $1 AND tenant_id = $2::uuid",
  solution: "SELECT 1 FROM ci_verified_solutions WHERE id::text = $1 AND tenant_id = $2::uuid",
  capex: "SELECT 1 FROM ci_capex_projects WHERE id::text = $1 AND tenant_id = $2::uuid",
};
const CI_LABEL: Record<string, string> = {
  rca: "RCA investigation", evidence: "Evidence", hypothesis: "Hypothesis", capa: "CAPA action", loss: "Loss record",
  project: "CI project", standard: "Standard", solution: "Verified solution", capex: "CapEx project",
};
async function assertCiOwned(kind: string, id: any, tenantId?: string | null): Promise<string> {
  const tid = requireTenantId(tenantId);
  const ref = String(id ?? "").trim();
  if (!ref) throw new ValidationError(`${CI_LABEL[kind]} id is required.`);
  const r = await pool.query(CI_OWNER_SQL[kind], [ref, tid]);
  if (!r.rowCount) throw new NotFoundError(CI_LABEL[kind], `${CI_LABEL[kind]} "${ref}" was not found for this company`);
  return tid;
}

export class CIService {
  // ============================================================================
  // AUDIT LOG HELPER
  // ============================================================================
  private async logAudit(params: {
    tenantId?: string | null;
    plantId?: string | null;
    userId?: string | null;
    action: string;
    entityType: string;
    entityId: string;
    oldValues?: any;
    newValues?: any;
  }) {
    try {
      await pool.query(
        `INSERT INTO audit_logs (id, tenant_id, plant_id, user_id, action, entity_type, entity_id, old_values, new_values, created_at)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, NOW())`,
        [
          isUuid(params.tenantId) ? params.tenantId : null,
          isUuid(params.plantId) ? params.plantId : null,
          isUuid(params.userId) ? params.userId : null,
          params.action,
          params.entityType,
          params.entityId,
          params.oldValues ? JSON.stringify(params.oldValues) : null,
          params.newValues ? JSON.stringify(params.newValues) : null,
        ]
      );
    } catch (err: any) {
      console.warn("Audit log insert warning:", err.message);
    }
  }

  // ============================================================================
  // 1. DASHBOARD SUMMARY
  // ============================================================================
  async getDashboardSummary(plantId?: string, stage?: string, tenantId?: string) {
    const isPlantFilter = plantId && plantId !== "ALL" && plantId !== "PLT-01";
    const isStageFilter = stage && stage !== "ALL";
    const validTenant = isUuid(tenantId) ? tenantId : null;

    const whereConditions: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (validTenant) {
      whereConditions.push(`tenant_id = $${idx++}::uuid`);
      params.push(validTenant);
    } else {
      whereConditions.push("false");
    }
    if (isPlantFilter) {
      whereConditions.push(`plant_id = $${idx++}`);
      params.push(plantId);
    }

    const baseClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(" AND ")}` : "";

    // Filter clauses for stage-aware tables
    let stageRcaClause = baseClause;
    let stageRelClause = baseClause;
    let stageLossClause = baseClause;
    const stageParams: any[] = [...params];

    if (isStageFilter) {
      stageParams.push(stage);
      const stageIdx = stageParams.length;
      const stageCond = `stage = $${stageIdx}`;
      stageRcaClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(" AND ")} AND ${stageCond}` : `WHERE ${stageCond}`;
      stageRelClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(" AND ")} AND ${stageCond}` : `WHERE ${stageCond}`;
      stageLossClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(" AND ")} AND ${stageCond}` : `WHERE ${stageCond}`;
    }

    const tenantOnlyClause = validTenant ? `WHERE tenant_id = $1::uuid` : "WHERE false";
    const tenantOnlyParams = validTenant ? [validTenant] : [];

    // Projects savings
    const projRes = await pool.query(
      `SELECT 
        COALESCE(SUM(projected_savings_annual), 0) AS projected_total,
        COALESCE(SUM(realized_savings_ytd), 0) AS realized_total,
        COUNT(*) AS total_projects,
        COUNT(CASE WHEN status = 'Completed' OR benefit_status = 'Verified & Locked' THEN 1 END) AS completed_projects,
        COUNT(CASE WHEN benefit_status = 'Pending Verification' THEN 1 END) AS pending_benefits
      FROM ci_projects ${baseClause}`,
      params
    );

    // RCA investigations
    const rcaRes = await pool.query(
      `SELECT 
        COUNT(*) AS total_rca,
        COUNT(CASE WHEN status = 'Open' OR status = 'In Progress' THEN 1 END) AS open_rca,
        COUNT(CASE WHEN status = 'Root Cause Validated' THEN 1 END) AS validated_rca,
        COUNT(CASE WHEN status = 'Closed' THEN 1 END) AS closed_rca
      FROM ci_rca_investigations ${stageRcaClause}`,
      stageParams
    );

    // Reliability & Bad Actors
    const relRes = await pool.query(
      `SELECT 
        COUNT(*) AS total_assets,
        COUNT(CASE WHEN is_bad_actor = true THEN 1 END) AS bad_actors_count,
        COALESCE(AVG(mtbf_hrs), 0) AS avg_mtbf,
        COALESCE(AVG(mttr_min), 0) AS avg_mttr
      FROM ci_reliability_records ${stageRelClause}`,
      stageParams
    );

    // Stage-specific breakdown for split Processing vs Packaging visibility
    const stageRelRes = await pool.query(
      `SELECT 
        stage,
        COUNT(*) AS total_assets,
        COUNT(CASE WHEN is_bad_actor = true THEN 1 END) AS bad_actors_count,
        COALESCE(AVG(mtbf_hrs), 0) AS avg_mtbf,
        COALESCE(AVG(mttr_min), 0) AS avg_mttr
      FROM ci_reliability_records ${baseClause}
      GROUP BY stage`,
      params
    );
    const procRel = stageRelRes.rows.find((r: any) => (r.stage || "").toUpperCase() === "PROCESSING") || {};
    const packRel = stageRelRes.rows.find((r: any) => (r.stage || "").toUpperCase() === "PACKAGING") || {};

    // Losses
    const lossRes = await pool.query(
      `SELECT 
        COALESCE(SUM(hours_lost), 0) AS total_hours_lost,
        COALESCE(SUM(financial_impact_usd), 0) AS total_loss_usd
      FROM ci_losses ${stageLossClause}`,
      stageParams
    );

    const stageLossRes = await pool.query(
      `SELECT 
        stage,
        COALESCE(SUM(hours_lost), 0) AS hours_lost,
        COALESCE(SUM(financial_impact_usd), 0) AS loss_usd,
        COALESCE(SUM(units_lost), 0) AS units_lost
      FROM ci_losses ${baseClause}
      GROUP BY stage`,
      params
    );
    const procLoss = stageLossRes.rows.find((r: any) => (r.stage || "").toUpperCase() === "PROCESSING") || {};
    const packLoss = stageLossRes.rows.find((r: any) => (r.stage || "").toUpperCase() === "PACKAGING") || {};

    // CAPA actions
    const capaRes = await pool.query(
      `SELECT 
        COUNT(*) AS total_capa,
        COUNT(CASE WHEN status = 'Open' OR status = 'In Progress' THEN 1 END) AS pending_capa,
        COUNT(CASE WHEN status = 'Verified' THEN 1 END) AS verified_capa,
        COUNT(CASE WHEN status NOT IN ('Completed', 'Verified', 'Closed') AND due_date < CURRENT_DATE::text THEN 1 END) AS overdue_capa
      FROM ci_capa_actions ${tenantOnlyClause}`,
      tenantOnlyParams
    );

    // Capex projects
    const capexRes = await pool.query(
      `SELECT 
        COUNT(*) AS total_capex,
        COUNT(CASE WHEN status NOT IN ('Closed', 'Commissioned') THEN 1 END) AS open_capex
      FROM ci_capex_projects ${baseClause}`,
      params
    );

    // Standards
    const stdRes = await pool.query(
      `SELECT 
        COUNT(*) AS total_standards,
        COUNT(CASE WHEN status = 'Active' THEN 1 END) AS active_standards
      FROM ci_standards ${baseClause}`,
      params
    );

    // Verified Solutions
    const solRes = await pool.query(
      `SELECT COUNT(*) AS total_solutions FROM ci_verified_solutions ${tenantOnlyClause}`,
      tenantOnlyParams
    );

    const proj = projRes.rows[0] || {};
    const rca = rcaRes.rows[0] || {};
    const rel = relRes.rows[0] || {};
    const loss = lossRes.rows[0] || {};
    const capa = capaRes.rows[0] || {};
    const capex = capexRes.rows[0] || {};
    const std = stdRes.rows[0] || {};
    const sol = solRes.rows[0] || {};

    return {
      financials: {
        projectedSavings: Number(proj.projected_total || 0),
        realizedSavings: Number(proj.realized_total || 0),
        totalLossUSD: Number(loss.total_loss_usd || 0),
        totalHoursLost: Number(loss.total_hours_lost || 0),
      },
      reliability: {
        badActorsCount: Number(rel.bad_actors_count || 0),
        avgMtbfHrs: Math.round(Number(rel.avg_mtbf || 0)),
        avgMttrMin: Math.round(Number(rel.avg_mttr || 0)),
      },
      stageBreakdown: {
        processing: {
          avgMtbfHrs: Math.round(Number(procRel.avg_mtbf || 0)),
          avgMttrMin: Math.round(Number(procRel.avg_mttr || 0)),
          badActorsCount: Number(procRel.bad_actors_count || 0),
          totalLossUSD: Number(procLoss.loss_usd || 0),
          hoursLost: Number(procLoss.hours_lost || 0),
          unitsLost: Number(procLoss.units_lost || 0),
        },
        packaging: {
          avgMtbfHrs: Math.round(Number(packRel.avg_mtbf || 0)),
          avgMttrMin: Math.round(Number(packRel.avg_mttr || 0)),
          badActorsCount: Number(packRel.bad_actors_count || 0),
          totalLossUSD: Number(packLoss.loss_usd || 0),
          hoursLost: Number(packLoss.hours_lost || 0),
          unitsLost: Number(packLoss.units_lost || 0),
        },
      },
      rca: {
        totalRCA: Number(rca.total_rca || 0),
        openRCA: Number(rca.open_rca || 0),
        validatedRCA: Number(rca.validated_rca || 0),
        closedRCA: Number(rca.closed_rca || 0),
      },
      projects: {
        total: Number(proj.total_projects || 0),
        completed: Number(proj.completed_projects || 0),
        pendingBenefits: Number(proj.pending_benefits || 0),
      },
      capa: {
        total: Number(capa.total_capa || 0),
        pending: Number(capa.pending_capa || 0),
        verified: Number(capa.verified_capa || 0),
        overdue: Number(capa.overdue_capa || 0),
      },
      capex: {
        total: Number(capex.total_capex || 0),
        open: Number(capex.open_capex || 0),
      },
      standards: {
        total: Number(std.total_standards || 0),
        active: Number(std.active_standards || 0),
      },
      solutions: {
        total: Number(sol.total_solutions || 0),
      },
    };
  }

  // ============================================================================
  // 2. RCA INVESTIGATIONS
  // ============================================================================
  private mapInvestigation(r: any): RCAInvestigationEntity {
    return {
      id: r.id,
      plantId: r.plant_id,
      title: r.title,
      assetId: r.asset_id,
      assetName: r.asset_name,
      lineId: r.line_id,
      lineName: r.line_name,
      sourceBreakdownId: r.source_breakdown_id,
      sourceWorkOrderId: r.source_work_order_id,
      severity: r.severity,
      status: r.status,
      currentPhase: r.current_phase,
      stage: r.stage || "PACKAGING",
      problemStatement: r.problem_statement,
      leadInvestigator: r.lead_investigator,
      teamMembers: typeof r.team_members === "string" ? JSON.parse(r.team_members) : (r.team_members || []),
      eventDate: r.event_date,
      daysActive: Number(r.days_active || 0),
      whyTree: typeof r.why_tree === "string" ? JSON.parse(r.why_tree) : (r.why_tree || []),
      eightD: typeof r.eight_d === "string" ? JSON.parse(r.eight_d) : (r.eight_d || {}),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  async listInvestigations(plantId?: string, stage?: string, tenantId?: string): Promise<RCAInvestigationEntity[]> {
    let query = "SELECT * FROM ci_rca_investigations WHERE 1=1";
    const params: any[] = [];
    let idx = 1;
    if (isUuid(tenantId)) {
      query += ` AND tenant_id = $${idx++}::uuid`;
      params.push(tenantId);
    } else {
      query += " AND false";
    }
    if (plantId && plantId !== "ALL" && plantId !== "PLT-01") {
      query += ` AND plant_id = $${idx++}`;
      params.push(plantId);
    }
    if (stage && stage !== "ALL") {
      query += ` AND stage = $${idx++}`;
      params.push(stage);
    }
    query += " ORDER BY created_at DESC";
    const res = await pool.query(query, params);
    return res.rows.map(this.mapInvestigation);
  }

  async getInvestigation(id: string, tenantId?: string | null): Promise<RCAInvestigationEntity | undefined> {
    if (!isUuid(tenantId)) return undefined;
    const res = await pool.query("SELECT * FROM ci_rca_investigations WHERE id = $1 AND tenant_id = $2::uuid", [id, tenantId]);
    if (res.rows.length === 0) return undefined;
    return this.mapInvestigation(res.rows[0]);
  }

  async createInvestigation(data: Partial<RCAInvestigationEntity>, userContext?: UserContext): Promise<RCAInvestigationEntity> {
    if (!String(data?.title || "").trim()) throw new ValidationError("Investigation title is required.");
    const year = new Date().getFullYear();
    const seqRes = await pool.query(
      `SELECT COALESCE(MAX(CAST(substring(id FROM '^RCA-[0-9]{4}-([0-9]+)$') AS INTEGER)), 0) AS max_seq
       FROM ci_rca_investigations
       WHERE id LIKE $1`,
      [`RCA-${year}-%`]
    );
    const nextSeq = Number(seqRes.rows[0]?.max_seq || 0) + 1;
    const newId = data.id || `RCA-${year}-${String(nextSeq).padStart(3, "0")}`;
    const userName = userContext?.userName || "Lead CI Engineer";
    const tId = requireTenantId(userContext?.tenantId);

    const res = await pool.query(
      `INSERT INTO ci_rca_investigations (
        id, plant_id, title, stage, asset_id, asset_name, line_id, line_name,
        source_breakdown_id, source_work_order_id, severity, status,
        current_phase, problem_statement, lead_investigator, team_members,
        event_date, days_active, why_tree, eight_d, tenant_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
      RETURNING *`,
      [
        newId,
        data.plantId || userContext?.plantId || (await resolvePlantId(tId)),
        data.title || "Investigation",
        data.stage || "PACKAGING",
        data.assetId || "",
        data.assetName || "",
        data.lineId || "",
        data.lineName || "",
        data.sourceBreakdownId || null,
        data.sourceWorkOrderId || null,
        data.severity || "High",
        data.status || "Open",
        data.currentPhase || "Event",
        data.problemStatement || "",
        data.leadInvestigator || userName,
        JSON.stringify(data.teamMembers || [userName]),
        data.eventDate || new Date().toISOString().substring(0, 10),
        data.daysActive || 0,
        JSON.stringify(data.whyTree || []),
        JSON.stringify(data.eightD || {}),
        tId,
      ]
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: data.plantId || userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_RCA_INITIATED",
      entityType: "RCA Investigation",
      entityId: newId,
      newValues: { id: newId, title: data.title, assetId: data.assetId },
    });

    return this.mapInvestigation(res.rows[0]);
  }

  async updateInvestigation(id: string, data: Partial<RCAInvestigationEntity>, userContext?: UserContext): Promise<RCAInvestigationEntity> {
    await assertCiOwned("rca", id, userContext?.tenantId);
    const current = await this.getInvestigation(id);
    if (!current) throw new Error(`RCA Investigation ${id} not found`);

    const updated = {
      ...current,
      ...data,
      updatedAt: new Date().toISOString(),
    };

    const res = await pool.query(
      `UPDATE ci_rca_investigations SET
        title = $1,
        severity = $2,
        status = $3,
        current_phase = $4,
        problem_statement = $5,
        lead_investigator = $6,
        team_members = $7,
        why_tree = $8,
        eight_d = $9,
        updated_at = NOW()
      WHERE id = $10 AND ($11::uuid IS NULL OR tenant_id = $11::uuid)
      RETURNING *`,
      [
        updated.title,
        updated.severity,
        updated.status,
        updated.currentPhase,
        updated.problemStatement,
        updated.leadInvestigator,
        JSON.stringify(updated.teamMembers || []),
        JSON.stringify(updated.whyTree || []),
        JSON.stringify(updated.eightD || {}),
        id,
        userContext?.tenantId || null,
      ]
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: current.plantId || userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_RCA_UPDATED",
      entityType: "RCA Investigation",
      entityId: id,
      oldValues: current,
      newValues: data,
    });

    return this.mapInvestigation(res.rows[0]);
  }

  async advanceInvestigationPhase(id: string, nextPhase: string, userContext?: UserContext): Promise<RCAInvestigationEntity> {
    await assertCiOwned("rca", id, userContext?.tenantId);
    let newStatus: string | undefined;
    if (nextPhase === "Occurrence Cause" || nextPhase === "Escape Cause") {
      newStatus = "Root Cause Validated";
    } else if (nextPhase === "Closed") {
      newStatus = "Closed";
    }

    const tenantId = userContext?.tenantId ? requireTenantId(userContext.tenantId) : null;
    const res = newStatus
      ? await pool.query(
          `UPDATE ci_rca_investigations SET current_phase = $1, status = $2, updated_at = NOW() WHERE id = $3 AND ($4::uuid IS NULL OR tenant_id = $4::uuid) RETURNING *`,
          [nextPhase, newStatus, id, tenantId]
        )
      : await pool.query(
          `UPDATE ci_rca_investigations SET current_phase = $1, updated_at = NOW() WHERE id = $2 AND ($3::uuid IS NULL OR tenant_id = $3::uuid) RETURNING *`,
          [nextPhase, id, tenantId]
        );
    if (res.rows.length === 0) throw new NotFoundError(`RCA Investigation ${id} not found`);

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: res.rows[0]?.plant_id || userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_RCA_PHASE_ADVANCED",
      entityType: "RCA Investigation",
      entityId: id,
      newValues: { currentPhase: nextPhase, status: newStatus },
    });

    return this.mapInvestigation(res.rows[0]);
  }

  async deleteInvestigation(id: string, userContext?: UserContext): Promise<{ id: string; message: string }> {
    await assertCiOwned("rca", id, userContext?.tenantId);
    const tenantId = userContext?.tenantId;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (tenantId) {
        const own = await client.query("SELECT id FROM ci_rca_investigations WHERE id = $1 AND tenant_id = $2", [id, tenantId]);
        if (own.rowCount === 0) {
          await client.query("ROLLBACK");
          return { id, message: "Investigation not found in organization" };
        }
      }
      await client.query("DELETE FROM ci_rca_evidence WHERE rca_id = $1 AND ($2::uuid IS NULL OR rca_id IN (SELECT id FROM ci_rca_investigations WHERE tenant_id = $2::uuid))", [id, tenantId || null]);
      await client.query("DELETE FROM ci_rca_hypotheses WHERE rca_id = $1 AND ($2::uuid IS NULL OR rca_id IN (SELECT id FROM ci_rca_investigations WHERE tenant_id = $2::uuid))", [id, tenantId || null]);
      await client.query("UPDATE ci_capa_actions SET rca_id = NULL WHERE rca_id = $1 AND ($2::uuid IS NULL OR tenant_id = $2::uuid)", [id, tenantId || null]);
      await client.query(
        "DELETE FROM ci_rca_investigations WHERE id = $1 AND tenant_id = $2",
        [id, tenantId]
      );
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_RCA_DELETED",
      entityType: "RCA Investigation",
      entityId: id,
    });

    return { id, message: "Investigation and linked items deleted successfully" };
  }

  async getRCASummary(plantId?: string, tenantId?: string) {
    const list = await this.listInvestigations(plantId, undefined, tenantId);
    const total = list.length;
    const closed = list.filter((i) => i.status === "Closed" || i.currentPhase === "Closed").length;
    const active = total - closed;
    const validated = list.filter((i) => i.status === "Root Cause Validated").length;
    const critical = list.filter((i) => i.severity === "Critical").length;
    const avgDays = total > 0 ? Math.round(list.reduce((acc, i) => acc + (i.daysActive || 0), 0) / total) : 0;

    return {
      totalInvestigations: total,
      activeInvestigations: active,
      validatedRootCauses: validated,
      criticalIncidents: critical,
      avgDaysToRootCause: avgDays,
      phaseDistribution: {
        event: list.filter((i) => i.currentPhase === "Event").length,
        evidence: list.filter((i) => i.currentPhase === "Evidence").length,
        hypothesis: list.filter((i) => i.currentPhase === "Hypothesis & Tests").length,
        occurrence: list.filter((i) => i.currentPhase === "Occurrence Cause").length,
        escape: list.filter((i) => i.currentPhase === "Escape Cause").length,
        capa: list.filter((i) => i.currentPhase === "CAPA").length,
        verification: list.filter((i) => i.currentPhase === "Verification").length,
        closed: closed,
      },
    };
  }

  // ============================================================================
  // 3. EVIDENCE LOCKER
  // ============================================================================
  private evidenceColumnsEnsured = false;

  private async ensureEvidenceColumns() {
    if (this.evidenceColumnsEnsured) return;
    await pool.query(`
      ALTER TABLE ci_rca_evidence
        ADD COLUMN IF NOT EXISTS sample_id VARCHAR(100),
        ADD COLUMN IF NOT EXISTS updated_by VARCHAR(255),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS activity_history JSONB DEFAULT '[]'::jsonb
    `);
    this.evidenceColumnsEnsured = true;
  }

  private getEvidenceUploadDir(): string {
    const dir = path.resolve(process.cwd(), "uploads", "ci-evidence");
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  async saveUploadedEvidenceFile(payload: { fileName: string; mimeType?: string; base64Data: string }) {
    const allowedExts = new Set([".jpg", ".jpeg", ".png", ".pdf", ".csv", ".xls", ".xlsx", ".txt"]);
    const rawName = path.basename(payload.fileName || "evidence");
    const ext = path.extname(rawName).toLowerCase();
    if (!allowedExts.has(ext)) {
      throw new Error(`Unsupported file type "${ext || "unknown"}". Allowed: JPG, JPEG, PNG, PDF, CSV, XLS, XLSX, TXT`);
    }
    const base64Clean = String(payload.base64Data || "").replace(/^data:[^;]+;base64,/, "");
    if (!base64Clean) {
      throw new Error("Empty file data");
    }
    const buffer = Buffer.from(base64Clean, "base64");
    if (buffer.length > 10 * 1024 * 1024) {
      throw new Error("File size exceeds 10 MB limit");
    }
    const safeStem = rawName.replace(ext, "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60) || "file";
    const storedName = `${Date.now()}_${safeStem}${ext}`;
    const fullPath = path.join(this.getEvidenceUploadDir(), storedName);
    fs.writeFileSync(fullPath, buffer);
    return {
      fileUrl: `/api/v1/ci/rca/evidence/file/${encodeURIComponent(storedName)}`,
      storedName,
      originalName: rawName,
      size: buffer.length,
    };
  }

  getUploadedEvidenceFilePath(storedName: string): string {
    const safeName = path.basename(storedName);
    const fullPath = path.join(this.getEvidenceUploadDir(), safeName);
    if (!fs.existsSync(fullPath)) {
      throw new Error("Evidence file not found");
    }
    return fullPath;
  }

  private mapEvidence(r: any): RcaEvidenceEntity {
    return {
      id: r.id,
      rcaId: r.rca_id,
      type: r.type,
      title: r.title,
      details: r.details,
      fileUrl: r.file_url,
      sampleId: r.sample_id || null,
      uploadedBy: r.uploaded_by,
      date: r.date,
      updatedBy: r.updated_by || null,
      updatedAt: r.updated_at || null,
      activityHistory: Array.isArray(r.activity_history) ? r.activity_history : [],
      createdAt: r.created_at,
    };
  }

  async listEvidence(rcaId?: string, tenantId?: string | null): Promise<RcaEvidenceEntity[]> {
    await this.ensureEvidenceColumns();
    if (!isUuid(tenantId)) return [];
    let query = "SELECT e.* FROM ci_rca_evidence e JOIN ci_rca_investigations r ON r.id::text = e.rca_id::text AND r.tenant_id = $1::uuid";
    const params: any[] = [tenantId];
    if (rcaId && rcaId !== "ALL") {
      query += " WHERE e.rca_id = $2";
      params.push(rcaId);
    }
    query += " ORDER BY created_at DESC";
    const res = await pool.query(query, params);
    return res.rows.map(this.mapEvidence);
  }

  async createEvidence(data: Partial<RcaEvidenceEntity>, userContext?: UserContext): Promise<RcaEvidenceEntity> {
    await this.ensureEvidenceColumns();
    if (!data.rcaId) {
      throw new ValidationError("Related Investigation (rcaId) is required");
    }
    await assertCiOwned("rca", data.rcaId, userContext?.tenantId);
    const seq = await pool.query(
      `SELECT COALESCE(MAX(CAST(substring(id FROM '^EVD-([0-9]+)$') AS INTEGER)), 0) AS max_seq FROM ci_rca_evidence`
    );
    const nextSeq = Number(seq.rows[0]?.max_seq || 0) + 1;
    const newId = data.id || `EVD-${String(nextSeq).padStart(2, "0")}`;
    const userName = userContext?.userName || "Lead CI Engineer";
    const nowIso = new Date().toISOString();
    const initialHistory = [
      {
        action: "Uploaded",
        by: data.uploadedBy || userName,
        at: nowIso,
        details: `Evidence "${data.title || "Untitled"}" added (${data.type || "Other"})`,
      },
    ];

    const res = await pool.query(
      `INSERT INTO ci_rca_evidence (id, rca_id, type, title, details, file_url, sample_id, uploaded_by, date, updated_by, updated_at, activity_history)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), $11::jsonb)
       RETURNING *`,
      [
        newId,
        data.rcaId,
        data.type || "Other",
        data.title || "Evidence Record",
        data.details || "",
        data.fileUrl || null,
        data.sampleId || null,
        data.uploadedBy || userName,
        data.date || nowIso.substring(0, 10),
        data.uploadedBy || userName,
        JSON.stringify(initialHistory),
      ]
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_EVIDENCE_ATTACHED",
      entityType: "RCA Evidence",
      entityId: newId,
      newValues: { rcaId: data.rcaId, title: data.title, type: data.type },
    });

    return this.mapEvidence(res.rows[0]);
  }

  async updateEvidence(id: string, data: Partial<RcaEvidenceEntity>, userContext?: UserContext): Promise<RcaEvidenceEntity> {
    await assertCiOwned("evidence", id, userContext?.tenantId);
    await this.ensureEvidenceColumns();
    const existingRes = await pool.query("SELECT * FROM ci_rca_evidence WHERE id = $1", [id]);
    if (existingRes.rows.length === 0) {
      throw new Error(`Evidence ${id} not found`);
    }
    const existingRow = existingRes.rows[0];
    const userName = userContext?.userName || "Lead CI Engineer";

    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;
    const changed: string[] = [];

    if (data.rcaId !== undefined && data.rcaId !== existingRow.rca_id) {
      fields.push(`rca_id = $${idx++}`); values.push(data.rcaId); changed.push("Related Investigation");
    }
    if (data.type !== undefined && data.type !== existingRow.type) {
      fields.push(`type = $${idx++}`); values.push(data.type); changed.push("Evidence Type");
    }
    if (data.title !== undefined && data.title !== existingRow.title) {
      fields.push(`title = $${idx++}`); values.push(data.title); changed.push("Evidence Name");
    }
    if (data.details !== undefined && data.details !== existingRow.details) {
      fields.push(`details = $${idx++}`); values.push(data.details); changed.push("Evidence Notes");
    }
    if (data.sampleId !== undefined && data.sampleId !== existingRow.sample_id) {
      fields.push(`sample_id = $${idx++}`); values.push(data.sampleId); changed.push("Batch / Sample ID");
    }
    // Preserve original file_url: do not allow silent replacement unless no file existed before
    if (!existingRow.file_url && data.fileUrl) {
      fields.push(`file_url = $${idx++}`); values.push(data.fileUrl); changed.push("Attached File");
    }

    if (fields.length === 0) {
      return this.mapEvidence(existingRow);
    }

    const prevHistory = Array.isArray(existingRow.activity_history) ? existingRow.activity_history : [];
    const nextHistory = [
      ...prevHistory,
      {
        action: "Updated",
        by: userName,
        at: new Date().toISOString(),
        details: `Updated: ${changed.join(", ")}`,
      },
    ];
    fields.push(`updated_by = $${idx++}`); values.push(userName);
    fields.push(`updated_at = NOW()`);
    fields.push(`activity_history = $${idx++}::jsonb`); values.push(JSON.stringify(nextHistory));

    values.push(id, userContext?.tenantId || null);
    const res = await pool.query(
      `UPDATE ci_rca_evidence SET ${fields.join(", ")} WHERE id = $${idx} AND ($${idx + 1}::uuid IS NULL OR rca_id IN (SELECT id FROM ci_rca_investigations WHERE tenant_id = $${idx + 1}::uuid)) RETURNING *`,
      values
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_EVIDENCE_UPDATED",
      entityType: "RCA Evidence",
      entityId: id,
      newValues: { ...data, changed },
    });

    return this.mapEvidence(res.rows[0]);
  }

  async deleteEvidence(id: string, userContext?: UserContext): Promise<{ id: string; message: string }> {
    await assertCiOwned("evidence", id, userContext?.tenantId);
    const tenantId = userContext?.tenantId;
    await pool.query(
      "DELETE FROM ci_rca_evidence e USING ci_rca_investigations r WHERE e.id = $1 AND e.rca_id = r.id AND r.tenant_id = $2",
      [id, tenantId]
    );
    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_EVIDENCE_DELETED",
      entityType: "RCA Evidence",
      entityId: id,
    });
    return { id, message: "Evidence item removed" };
  }

  // ============================================================================
  // 4. HYPOTHESES & VALIDATION
  // ============================================================================
  private mapHypothesis(r: any): RcaHypothesisEntity {
    return {
      id: r.id,
      rcaId: r.rca_id,
      statement: r.statement,
      testMethod: r.test_method,
      evidenceResult: r.evidence_result,
      validationStatus: r.validation_status,
      validatedBy: r.validated_by,
      validatedAt: r.validated_at,
      createdAt: r.created_at,
    };
  }

  async listHypotheses(rcaId?: string, tenantId?: string | null): Promise<RcaHypothesisEntity[]> {
    if (!isUuid(tenantId)) return [];
    let query = "SELECT h.* FROM ci_rca_hypotheses h JOIN ci_rca_investigations r ON r.id::text = h.rca_id::text AND r.tenant_id = $1::uuid";
    const params: any[] = [tenantId];
    if (rcaId && rcaId !== "ALL") {
      query += " WHERE h.rca_id = $2";
      params.push(rcaId);
    }
    query += " ORDER BY h.created_at ASC";
    const res = await pool.query(query, params);
    return res.rows.map(this.mapHypothesis);
  }

  async createHypothesis(data: Partial<RcaHypothesisEntity>, userContext?: UserContext): Promise<RcaHypothesisEntity> {
    if (!String(data?.statement || "").trim()) throw new ValidationError("Hypothesis statement is required.");
    if (!data.rcaId) throw new ValidationError("Related Investigation (rcaId) is required");
    await assertCiOwned("rca", data.rcaId, userContext?.tenantId);
    const seq = await pool.query("SELECT COUNT(*) FROM ci_rca_hypotheses");
    const count = Number(seq.rows[0].count) + 1;
    const newId = data.id || `HYP-${String(count).padStart(2, "0")}`;

    const res = await pool.query(
      `INSERT INTO ci_rca_hypotheses (id, rca_id, statement, test_method, evidence_result, validation_status, validated_by, validated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        newId,
        data.rcaId || "RCA-2026-001",
        data.statement || "Hypothesis statement",
        data.testMethod || "Technical test procedure",
        data.evidenceResult || null,
        data.validationStatus || "In Progress",
        data.validatedBy || null,
        data.validatedAt || null,
      ]
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_HYPOTHESIS_FORMULATED",
      entityType: "RCA Hypothesis",
      entityId: newId,
      newValues: { rcaId: data.rcaId, statement: data.statement },
    });

    return this.mapHypothesis(res.rows[0]);
  }

  async validateHypothesis(
    id: string,
    validationStatus: "Confirmed Root Cause" | "Refuted" | "In Progress",
    evidenceResult?: string,
    userContext?: UserContext
  ): Promise<RcaHypothesisEntity> {
    await assertCiOwned("hypothesis", id, userContext?.tenantId);
    const timestamp = new Date().toISOString().substring(0, 16).replace("T", " ");
    const userName = userContext?.userName || "Lead CI Engineer";

    const res = await pool.query(
      `UPDATE ci_rca_hypotheses SET
        validation_status = $1,
        evidence_result = COALESCE($2, evidence_result),
        validated_by = $3,
        validated_at = $4
       WHERE id = $5 AND ($6::uuid IS NULL OR rca_id IN (SELECT id FROM ci_rca_investigations WHERE tenant_id = $6::uuid))
       RETURNING *`,
      [validationStatus, evidenceResult || null, userName, timestamp, id, userContext?.tenantId || null]
    );
    if (res.rows.length === 0) throw new Error(`Hypothesis ${id} not found`);

    const hyp = res.rows[0];
    if (validationStatus === "Confirmed Root Cause" && hyp.rca_id) {
      await this.advanceInvestigationPhase(hyp.rca_id, "CAPA", userContext);
      await pool.query(
        `UPDATE ci_rca_investigations SET status = 'Root Cause Validated' WHERE id = $1 AND ($2::uuid IS NULL OR tenant_id = $2::uuid)`,
        [hyp.rca_id, userContext?.tenantId || null]
      );
    }

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_HYPOTHESIS_VALIDATED",
      entityType: "RCA Hypothesis",
      entityId: id,
      newValues: { validationStatus, evidenceResult, validatedBy: userName },
    });

    return this.mapHypothesis(hyp);
  }

  async deleteHypothesis(id: string, userContext?: UserContext): Promise<{ id: string; message: string }> {
    await assertCiOwned("hypothesis", id, userContext?.tenantId);
    const tenantId = userContext?.tenantId;
    await pool.query(
      "DELETE FROM ci_rca_hypotheses h USING ci_rca_investigations r WHERE h.id = $1 AND h.rca_id = r.id AND r.tenant_id = $2",
      [id, tenantId]
    );
    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_HYPOTHESIS_DELETED",
      entityType: "RCA Hypothesis",
      entityId: id,
    });
    return { id, message: "Hypothesis removed" };
  }

  // ============================================================================
  // 5. CAPA ACTIONS
  // ============================================================================
  private mapCapa(r: any): CapaActionEntity {
    return {
      id: r.id,
      rcaId: r.rca_id,
      projectId: r.project_id,
      description: r.description,
      actionType: r.action_type,
      owner: r.owner,
      dueDate: r.due_date,
      priority: r.priority,
      stage: r.stage || "PACKAGING",
      status: r.status,
      completionDate: r.completion_date,
      evidenceNotes: r.evidence_notes,
      effectivenessResult: r.effectiveness_result,
      preventionMethod: r.prevention_method || null,
      createdBy: r.created_by || null,
      verifiedBy: r.verified_by,
      verifiedAt: r.verified_at,
      verificationDate: r.verified_at ? new Date(r.verified_at).toISOString().substring(0, 10) : null,
      createdAt: r.created_at,
    };
  }

  private capaColumnsEnsured = false;

  private async ensureCapaColumns() {
    if (this.capaColumnsEnsured) return;
    await pool.query(`
      ALTER TABLE ci_capa_actions
        ADD COLUMN IF NOT EXISTS prevention_method VARCHAR(120),
        ADD COLUMN IF NOT EXISTS created_by VARCHAR(255)
    `);
    this.capaColumnsEnsured = true;
  }

  async listCapaActions(filters?: {
    rcaId?: string;
    projectId?: string;
    actionType?: string;
    status?: string;
    stage?: string;
    tenantId?: string;
  }): Promise<CapaActionEntity[]> {
    await this.ensureCapaColumns();
    let query = "SELECT * FROM ci_capa_actions WHERE 1=1";
    const params: any[] = [];
    let idx = 1;

    if (isUuid(filters?.tenantId)) {
      query += ` AND tenant_id = $${idx++}::uuid`;
      params.push(filters!.tenantId);
    } else {
      query += " AND false";
    }
    if (filters?.rcaId && filters.rcaId !== "ALL") {
      query += ` AND rca_id = $${idx++}`;
      params.push(filters.rcaId);
    }
    if (filters?.projectId && filters.projectId !== "ALL") {
      query += ` AND project_id = $${idx++}`;
      params.push(filters.projectId);
    }
    if (filters?.actionType && filters.actionType !== "ALL") {
      query += ` AND action_type = $${idx++}`;
      params.push(filters.actionType);
    }
    if (filters?.status && filters.status !== "ALL") {
      query += ` AND status = $${idx++}`;
      params.push(filters.status);
    }
    if (filters?.stage && filters.stage !== "ALL") {
      query += ` AND stage = $${idx++}`;
      params.push(filters.stage);
    }

    query += " ORDER BY due_date ASC, created_at DESC";
    const res = await pool.query(query, params);
    return res.rows.map(this.mapCapa);
  }

  async createCapaAction(data: Partial<CapaActionEntity>, userContext?: UserContext): Promise<CapaActionEntity> {
    if (!String(data?.description || "").trim()) throw new ValidationError("CAPA description is required.");
    if (data.rcaId) await assertCiOwned("rca", data.rcaId, userContext?.tenantId);
    await this.ensureCapaColumns();
    const year = new Date().getFullYear();
    const seq = await pool.query(
      `SELECT COALESCE(MAX(CAST(substring(id FROM '^CAPA-[0-9]{4}-([0-9]+)$') AS INTEGER)), 0) AS max_seq
       FROM ci_capa_actions
       WHERE id LIKE $1`,
      [`CAPA-${year}-%`]
    );
    const nextSeq = Number(seq.rows[0]?.max_seq || 0) + 1;
    const newId = data.id || `CAPA-${year}-${String(nextSeq).padStart(3, "0")}`;
    const tId = requireTenantId(userContext?.tenantId);
    const creator = data.createdBy || userContext?.userName || "Lead CI Engineer";

    const res = await pool.query(
      `INSERT INTO ci_capa_actions (
        id, rca_id, project_id, description, action_type, owner,
        due_date, priority, stage, status, completion_date, evidence_notes,
        effectiveness_result, prevention_method, created_by, verified_by, verified_at, tenant_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
      RETURNING *`,
      [
        newId,
        data.rcaId || null,
        data.projectId || null,
        data.description || "Action item description",
        data.actionType || "Corrective",
        data.owner || creator,
        data.dueDate || new Date().toISOString().substring(0, 10),
        data.priority || "Medium",
        data.stage || "PACKAGING",
        "Open",
        data.completionDate || null,
        data.evidenceNotes || null,
        data.effectivenessResult || null,
        data.preventionMethod || null,
        creator,
        data.verifiedBy || null,
        data.verifiedAt || null,
        tId,
      ]
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_CAPA_CREATED",
      entityType: "CAPA Action",
      entityId: newId,
      newValues: { id: newId, description: data.description, owner: data.owner, dueDate: data.dueDate },
    });

    await notifyHandoff({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      title: `New CAPA Action Assigned — ${newId}`,
      message: `${data.description || "CAPA Action"} | Owner: ${data.owner || "Unassigned"} | Due: ${data.dueDate || "TBD"}`,
      category: "CI",
      severity: data.priority === "Critical" ? "CRITICAL" : "INFO",
      targetRole: "CI",
      linkUrl: "/ci/capa/corrective",
    });

    return this.mapCapa(res.rows[0]);
  }

  async updateCapaAction(
    id: string,
    data: Partial<CapaActionEntity>,
    userContext?: UserContext
  ): Promise<CapaActionEntity> {
    await assertCiOwned("capa", id, userContext?.tenantId);
    await this.ensureCapaColumns();
    const existingRes = await pool.query("SELECT * FROM ci_capa_actions WHERE id = $1", [id]);
    if (existingRes.rows.length === 0) throw new Error(`CAPA Action ${id} not found`);
    const existing = existingRes.rows[0];

    const isAlreadyVerified = existing.status === "Verified" || existing.status === "Verified & Closed";
    if (isAlreadyVerified && data.status && data.status !== existing.status) {
      throw new Error("Verified & Closed actions cannot be reopened directly. Use Effectiveness Verification if Not Effective.");
    }
    if ((data.status === "Verified" || data.status === "Verified & Closed") && existing.effectiveness_result !== "Effective" && data.effectivenessResult !== "Effective") {
      throw new Error("Action cannot be marked Verified & Closed without completing Effectiveness Verification.");
    }

    const fields: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (data.description !== undefined) {
      fields.push(`description = $${idx++}`);
      params.push(data.description);
    }
    if (data.owner !== undefined) {
      fields.push(`owner = $${idx++}`);
      params.push(data.owner);
    }
    if (data.dueDate !== undefined) {
      fields.push(`due_date = $${idx++}`);
      params.push(data.dueDate);
    }
    if (data.priority !== undefined) {
      fields.push(`priority = $${idx++}`);
      params.push(data.priority);
    }
    if (data.status !== undefined) {
      fields.push(`status = $${idx++}`);
      params.push(data.status);
    }
    if (data.rcaId !== undefined) {
      fields.push(`rca_id = $${idx++}`);
      params.push(data.rcaId);
    }
    if (data.preventionMethod !== undefined) {
      fields.push(`prevention_method = $${idx++}`);
      params.push(data.preventionMethod);
    }
    if (data.completionDate !== undefined) {
      fields.push(`completion_date = $${idx++}`);
      params.push(data.completionDate);
    }
    if (data.evidenceNotes !== undefined) {
      fields.push(`evidence_notes = $${idx++}`);
      params.push(data.evidenceNotes);
    }
    if (data.effectivenessResult !== undefined) {
      fields.push(`effectiveness_result = $${idx++}`);
      params.push(data.effectivenessResult);
    }

    if (fields.length === 0) throw new Error("No fields provided to update");

    const query = `UPDATE ci_capa_actions SET ${fields.join(", ")} WHERE id = $${idx} AND ($${idx + 1}::uuid IS NULL OR tenant_id = $${idx + 1}::uuid) RETURNING *`;
    params.push(id, userContext?.tenantId || null);

    const res = await pool.query(query, params);
    if (res.rows.length === 0) throw new NotFoundError(`CAPA Action ${id} not found`);

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_CAPA_UPDATED",
      entityType: "CAPA Action",
      entityId: id,
      newValues: data,
    });

    return this.mapCapa(res.rows[0]);
  }

  async updateCapaStatus(
    id: string,
    status: string,
    completionDate?: string,
    evidenceNotes?: string,
    userContext?: UserContext
  ): Promise<CapaActionEntity> {
    await assertCiOwned("capa", id, userContext?.tenantId);
    await this.ensureCapaColumns();
    const existingRes = await pool.query("SELECT * FROM ci_capa_actions WHERE id = $1", [id]);
    if (existingRes.rows.length === 0) throw new Error(`CAPA Action ${id} not found`);
    const existing = existingRes.rows[0];

    const isAlreadyVerified = existing.status === "Verified" || existing.status === "Verified & Closed";
    if (isAlreadyVerified && status !== existing.status) {
      throw new Error("Verified & Closed actions cannot be reopened directly.");
    }
    if ((status === "Verified" || status === "Verified & Closed") && existing.effectiveness_result !== "Effective") {
      throw new Error("Cannot mark Verified & Closed without Effectiveness Verification.");
    }

    const setParts = ["status = $1"];
    const params: any[] = [status];
    let idx = 2;

    if (completionDate) {
      setParts.push(`completion_date = $${idx++}`);
      params.push(completionDate);
    }
    if (evidenceNotes) {
      setParts.push(`evidence_notes = $${idx++}`);
      params.push(evidenceNotes);
    }

    const query = `UPDATE ci_capa_actions SET ${setParts.join(", ")} WHERE id = $${idx} AND ($${idx + 1}::uuid IS NULL OR tenant_id = $${idx + 1}::uuid) RETURNING *`;
    params.push(id, userContext?.tenantId || null);

    const res = await pool.query(query, params);
    if (res.rows.length === 0) throw new NotFoundError(`CAPA Action ${id} not found`);

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_CAPA_STATUS_UPDATED",
      entityType: "CAPA Action",
      entityId: id,
      newValues: { status, completionDate, evidenceNotes },
    });

    return this.mapCapa(res.rows[0]);
  }

  async verifyCapaEffectiveness(
    id: string,
    effectivenessResult: string,
    userContext?: UserContext,
    verificationNotes?: string,
    returnStatus?: string
  ): Promise<CapaActionEntity> {
    await assertCiOwned("capa", id, userContext?.tenantId);
    await this.ensureCapaColumns();
    const timestamp = new Date().toISOString().substring(0, 16).replace("T", " ");
    const userName = userContext?.userName || "Lead CI Engineer";
    const isEffective = String(effectivenessResult).toLowerCase() === "effective" || String(effectivenessResult).toLowerCase().includes("verified");
    const nextStatus = isEffective ? "Verified & Closed" : (returnStatus === "Open" ? "Open" : "In Progress");
    const normalizedResult = isEffective ? "Effective" : "Not Effective";

    const res = await pool.query(
      `UPDATE ci_capa_actions SET
        status = $1,
        effectiveness_result = $2,
        evidence_notes = COALESCE($3, evidence_notes),
        verified_by = $4,
        verified_at = $5
       WHERE id = $6 AND ($7::uuid IS NULL OR tenant_id = $7::uuid)
       RETURNING *`,
      [nextStatus, normalizedResult, verificationNotes || null, userName, timestamp, id, userContext?.tenantId || null]
    );
    if (res.rows.length === 0) throw new NotFoundError(`CAPA Action ${id} not found`);

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_CAPA_EFFECTIVENESS_VERIFIED",
      entityType: "CAPA Action",
      entityId: id,
      newValues: { status: nextStatus, effectivenessResult: normalizedResult, verificationNotes, verifiedBy: userName },
    });

    return this.mapCapa(res.rows[0]);
  }

  async deleteCapaAction(id: string, userContext?: UserContext): Promise<{ id: string; message: string }> {
    await assertCiOwned("capa", id, userContext?.tenantId);
    const tenantId = userContext?.tenantId;
    await pool.query(
      "DELETE FROM ci_capa_actions WHERE id = $1 AND tenant_id = $2",
      [id, tenantId]
    );
    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_CAPA_DELETED",
      entityType: "CAPA Action",
      entityId: id,
    });
    return { id, message: "CAPA Action deleted" };
  }

  // ============================================================================
  // 6. LOSS ANALYSIS
  // ============================================================================
  private lossColumnsEnsured = false;

  private async ensureLossColumns() {
    if (this.lossColumnsEnsured) return;
    await pool.query(`
      ALTER TABLE ci_losses
        ADD COLUMN IF NOT EXISTS line_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS asset_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS start_time VARCHAR(50),
        ADD COLUMN IF NOT EXISTS end_time VARCHAR(50),
        ADD COLUMN IF NOT EXISTS rework_quantity INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS input_quantity NUMERIC(12, 2),
        ADD COLUMN IF NOT EXISTS actual_output NUMERIC(12, 2),
        ADD COLUMN IF NOT EXISTS expected_output NUMERIC(12, 2),
        ADD COLUMN IF NOT EXISTS record_type VARCHAR(50),
        ADD COLUMN IF NOT EXISTS material_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS batch_number VARCHAR(100),
        ADD COLUMN IF NOT EXISTS issue_category VARCHAR(120),
        ADD COLUMN IF NOT EXISTS reported_by VARCHAR(255)
    `);
    this.lossColumnsEnsured = true;
  }

  private mapLoss(r: any): CILossEntity {
    return {
      id: r.id,
      category: r.category,
      plantId: r.plant_id,
      lineId: r.line_id,
      lineName: r.line_name || null,
      assetId: r.asset_id,
      assetName: r.asset_name || null,
      eventName: r.event_name,
      stage: r.stage || "PACKAGING",
      startTime: r.start_time || null,
      endTime: r.end_time || null,
      hoursLost: Number(r.hours_lost),
      unitsLost: Number(r.units_lost),
      reworkQuantity: r.rework_quantity != null ? Number(r.rework_quantity) : 0,
      inputQuantity: r.input_quantity != null ? Number(r.input_quantity) : null,
      actualOutput: r.actual_output != null ? Number(r.actual_output) : null,
      expectedOutput: r.expected_output != null ? Number(r.expected_output) : null,
      recordType: r.record_type || null,
      materialName: r.material_name || null,
      batchNumber: r.batch_number || null,
      issueCategory: r.issue_category || null,
      reportedBy: r.reported_by || null,
      financialImpactUSD: Number(r.financial_impact_usd),
      linkedRcaId: r.linked_rca_id,
      linkedProjectId: r.linked_project_id,
      trend: r.trend,
      date: r.date,
      createdAt: r.created_at,
    };
  }

  async listLosses(plantId?: string, category?: string, stage?: string, tenantId?: string): Promise<CILossEntity[]> {
    await this.ensureLossColumns();
    let query = "SELECT * FROM ci_losses WHERE 1=1";
    const params: any[] = [];
    let idx = 1;

    if (isUuid(tenantId)) {
      query += ` AND tenant_id = $${idx++}::uuid`;
      params.push(tenantId);
    } else {
      query += " AND false";
    }
    if (plantId && plantId !== "ALL" && plantId !== "PLT-01") {
      query += ` AND plant_id = $${idx++}`;
      params.push(plantId);
    }
    if (category && category !== "ALL") {
      query += ` AND category ILIKE $${idx++}`;
      params.push(`%${category}%`);
    }
    if (stage && stage !== "ALL") {
      query += ` AND stage = $${idx++}`;
      params.push(stage);
    }

    query += " ORDER BY date DESC, created_at DESC";
    const res = await pool.query(query, params);
    return res.rows.map(this.mapLoss);
  }

  async createLoss(data: Partial<CILossEntity>, userContext?: UserContext): Promise<CILossEntity> {
    if (!String(data?.eventName || "").trim()) throw new ValidationError("Loss event description is required.");
    await this.ensureLossColumns();
    const seq = await pool.query(
      `SELECT COALESCE(MAX(CAST(SUBSTRING(id FROM 'LOSS-([0-9]+)') AS INTEGER)), 0) AS max_num FROM ci_losses WHERE id ~ '^LOSS-[0-9]+$'`
    );
    const nextNum = Number(seq.rows[0]?.max_num || 0) + 1;
    const newId = data.id || `LOSS-${String(nextNum).padStart(2, "0")}`;
    const tId = requireTenantId(userContext?.tenantId);
    const reportedBy = data.reportedBy || userContext?.userName || null;

    const res = await pool.query(
      `INSERT INTO ci_losses (
        id, category, plant_id, line_id, line_name, asset_id, asset_name, stage, event_name,
        start_time, end_time, hours_lost, units_lost, rework_quantity,
        input_quantity, actual_output, expected_output, record_type,
        material_name, batch_number, issue_category, reported_by,
        financial_impact_usd, linked_rca_id, linked_project_id, trend, date, tenant_id
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9,
        $10, $11, $12, $13, $14,
        $15, $16, $17, $18,
        $19, $20, $21, $22,
        $23, $24, $25, $26, $27, $28
      )
      RETURNING *`,
      [
        newId,
        data.category || "Downtime Loss",
        data.plantId || userContext?.plantId || (await resolvePlantId(tId)),
        data.lineId || "",
        data.lineName || null,
        data.assetId || "",
        data.assetName || null,
        data.stage || "PACKAGING",
        data.eventName || "Loss Event",
        data.startTime || null,
        data.endTime || null,
        Number(data.hoursLost) || 0,
        Number(data.unitsLost) || 0,
        Number(data.reworkQuantity) || 0,
        data.inputQuantity != null && data.inputQuantity !== ("" as any) ? Number(data.inputQuantity) : null,
        data.actualOutput != null && data.actualOutput !== ("" as any) ? Number(data.actualOutput) : null,
        data.expectedOutput != null && data.expectedOutput !== ("" as any) ? Number(data.expectedOutput) : null,
        data.recordType || null,
        data.materialName || null,
        data.batchNumber || null,
        data.issueCategory || null,
        reportedBy,
        Number(data.financialImpactUSD) || 0,
        data.linkedRcaId || null,
        data.linkedProjectId || null,
        data.trend || "Tracked",
        data.date || new Date().toISOString().substring(0, 10),
        tId,
      ]
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: data.plantId || userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_LOSS_RECORDED",
      entityType: "Loss Record",
      entityId: newId,
      newValues: { id: newId, category: data.category, financialImpactUSD: data.financialImpactUSD },
    });

    return this.mapLoss(res.rows[0]);
  }

  async deleteLoss(id: string, userContext?: UserContext): Promise<{ id: string; message: string }> {
    await assertCiOwned("loss", id, userContext?.tenantId);
    const tenantId = userContext?.tenantId;
    await pool.query(
      "DELETE FROM ci_losses WHERE id = $1 AND tenant_id = $2",
      [id, tenantId]
    );
    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_LOSS_DELETED",
      entityType: "Loss Record",
      entityId: id,
    });
    return { id, message: "Loss incident deleted" };
  }

  async getLossSummary(plantId?: string, tenantId?: string) {
    const list = await this.listLosses(plantId, undefined, undefined, tenantId);
    const totalUSD = list.reduce((acc, l) => acc + l.financialImpactUSD, 0);
    const totalHours = list.reduce((acc, l) => acc + l.hoursLost, 0);
    const totalUnits = list.reduce((acc, l) => acc + l.unitsLost, 0);

    const categories = ["Downtime", "Quality", "Production", "Yield", "Scrap"];
    const breakdown: Record<string, { totalUSD: number; hours: number; count: number }> = {};

    categories.forEach((cat) => {
      const filtered = list.filter((l) => l.category.toLowerCase().includes(cat.toLowerCase()));
      breakdown[cat] = {
        totalUSD: filtered.reduce((acc, l) => acc + l.financialImpactUSD, 0),
        hours: filtered.reduce((acc, l) => acc + l.hoursLost, 0),
        count: filtered.length,
      };
    });

    return {
      totalUSD,
      totalHours,
      totalUnits,
      incidentsCount: list.length,
      breakdown,
    };
  }

  // ============================================================================
  // 7. CI PROJECTS & 21 CFR PART 11 BENEFITS
  // ============================================================================
  private mapProject(r: any): CIProjectEntity {
    return {
      id: r.id,
      name: r.name,
      type: r.type,
      plantId: r.plant_id,
      lineId: r.line_id,
      assetId: r.asset_id,
      linkedRcaId: r.linked_rca_id,
      sponsor: r.sponsor,
      owner: r.owner,
      startDate: r.start_date,
      targetDate: r.target_date,
      status: r.status,
      progress: Number(r.progress || 0),
      baselineMetric: r.baseline_metric,
      targetMetric: r.target_metric,
      currentMetric: r.current_metric,
      projectedSavingsAnnual: Number(r.projected_savings_annual || 0),
      realizedSavingsYTD: Number(r.realized_savings_ytd || 0),
      benefitStatus: r.benefit_status,
      lockedBy: r.locked_by,
      lockedAt: r.locked_at,
      unlockReason: r.unlock_reason,
      createdAt: r.created_at,
    };
  }

  async listProjects(plantId?: string, tenantId?: string): Promise<CIProjectEntity[]> {
    let query = "SELECT * FROM ci_projects WHERE 1=1";
    const params: any[] = [];
    let idx = 1;

    if (isUuid(tenantId)) {
      query += ` AND tenant_id = $${idx++}::uuid`;
      params.push(tenantId);
    } else {
      query += " AND false";
    }
    if (plantId && plantId !== "ALL") {
      query += ` AND plant_id = $${idx++}`;
      params.push(plantId);
    }
    query += " ORDER BY created_at DESC";
    const res = await pool.query(query, params);
    return res.rows.map(this.mapProject);
  }

  async getProject(id: string, tenantId?: string | null): Promise<CIProjectEntity | undefined> {
    if (!isUuid(tenantId)) return undefined;
    const res = await pool.query("SELECT * FROM ci_projects WHERE id = $1 AND tenant_id = $2::uuid", [id, tenantId]);
    if (res.rows.length === 0) return undefined;
    return this.mapProject(res.rows[0]);
  }

  async createProject(input: Partial<CIProjectEntity>, userContext?: UserContext): Promise<CIProjectEntity> {
    if (!String(input?.name || "").trim()) throw new ValidationError("Project title is required.");
    const seq = await pool.query("SELECT COUNT(*) FROM ci_projects");
    const count = Number(seq.rows[0].count) + 1;
    const newId = input.id || `PRJ-CI-${String(count).padStart(3, "0")}`;
    const tId = requireTenantId(userContext?.tenantId);

    const res = await pool.query(
      `INSERT INTO ci_projects (
        id, name, type, plant_id, line_id, asset_id, linked_rca_id,
        sponsor, owner, start_date, target_date, status, progress,
        baseline_metric, target_metric, current_metric,
        projected_savings_annual, realized_savings_ytd, benefit_status,
        locked_by, locked_at, tenant_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
      RETURNING *`,
      [
        newId,
        input.name || "Continuous Improvement Kaizen Event",
        input.type || "Kaizen Event",
        input.plantId || userContext?.plantId || (await resolvePlantId(tId)),
        input.lineId || "",
        input.assetId || null,
        input.linkedRcaId || null,
        input.sponsor || "",
        input.owner || userContext?.userName || "Lead CI Engineer",
        input.startDate || new Date().toISOString().substring(0, 10),
        input.targetDate || new Date(Date.now() + 60 * 86400000).toISOString().substring(0, 10),
        input.status || "In Progress",
        Number(input.progress) || 0,
        input.baselineMetric || "Baseline TBD",
        input.targetMetric || "Target TBD",
        input.currentMetric || input.baselineMetric || "Initial",
        Number(input.projectedSavingsAnnual) || 0,
        Number(input.realizedSavingsYTD) || 0,
        input.benefitStatus || "Draft",
        input.lockedBy || null,
        input.lockedAt || null,
        tId,
      ]
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: input.plantId || userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_PROJECT_CREATED",
      entityType: "CI Project",
      entityId: newId,
      newValues: { id: newId, name: input.name, projectedSavings: input.projectedSavingsAnnual },
    });

    return this.mapProject(res.rows[0]);
  }

  async updateProject(id: string, input: Partial<CIProjectEntity>, userContext?: UserContext): Promise<CIProjectEntity> {
    await assertCiOwned("project", id, userContext?.tenantId);
    const current = await this.getProject(id);
    if (!current) throw new Error(`Project ${id} not found`);

    const updated = { ...current, ...input };
    const res = await pool.query(
      `UPDATE ci_projects SET
        name = $1,
        type = $2,
        status = $3,
        progress = $4,
        baseline_metric = $5,
        target_metric = $6,
        current_metric = $7,
        projected_savings_annual = $8,
        realized_savings_ytd = $9,
        benefit_status = $10,
        owner = $11,
        target_date = $12
      WHERE id = $13 AND ($14::uuid IS NULL OR tenant_id = $14::uuid)
      RETURNING *`,
      [
        updated.name,
        updated.type,
        updated.status,
        Number(updated.progress),
        updated.baselineMetric,
        updated.targetMetric,
        updated.currentMetric,
        Number(updated.projectedSavingsAnnual),
        Number(updated.realizedSavingsYTD),
        updated.benefitStatus,
        updated.owner,
        updated.targetDate,
        id,
        userContext?.tenantId || null,
      ]
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: current.plantId || userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_PROJECT_UPDATED",
      entityType: "CI Project",
      entityId: id,
      newValues: input,
    });

    return this.mapProject(res.rows[0]);
  }

  async deleteProject(id: string, userContext?: UserContext): Promise<{ id: string; message: string }> {
    await assertCiOwned("project", id, userContext?.tenantId);
    const tenantId = userContext?.tenantId;
    await pool.query(
      "DELETE FROM ci_projects WHERE id = $1 AND tenant_id = $2",
      [id, tenantId]
    );
    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_PROJECT_DELETED",
      entityType: "CI Project",
      entityId: id,
    });
    return { id, message: "Project deleted successfully" };
  }

  async verifyAndLockBenefit(id: string, userContext?: UserContext): Promise<CIProjectEntity> {
    await assertCiOwned("project", id, userContext?.tenantId);
    const timestamp = new Date().toISOString().substring(0, 16).replace("T", " ");
    const userName = userContext?.userName || "Plant Director";

    const res = await pool.query(
      `UPDATE ci_projects SET
        benefit_status = 'Verified & Locked',
        status = 'Completed',
        locked_by = $1,
        locked_at = $2
       WHERE id = $3 AND ($4::uuid IS NULL OR tenant_id = $4::uuid)
       RETURNING *`,
      [userName, timestamp, id, userContext?.tenantId || null]
    );
    if (res.rows.length === 0) throw new NotFoundError(`Project ${id} not found`);

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_BENEFIT_LOCKED",
      entityType: "CI Project Benefit",
      entityId: id,
      newValues: { lockedBy: userName, lockedAt: timestamp },
    });

    return this.mapProject(res.rows[0]);
  }

  async unlockBenefit(id: string, justification: string, userContext?: UserContext): Promise<CIProjectEntity> {
    await assertCiOwned("project", id, userContext?.tenantId);
    const userName = userContext?.userName || "Lead CI";

    const res = await pool.query(
      `UPDATE ci_projects SET
        benefit_status = 'Pending Verification',
        locked_by = NULL,
        locked_at = NULL,
        unlock_reason = $1
       WHERE id = $2 AND ($3::uuid IS NULL OR tenant_id = $3::uuid)
       RETURNING *`,
      [justification || `Unlocked by ${userName} for metric recalculation`, id, userContext?.tenantId || null]
    );
    if (res.rows.length === 0) throw new NotFoundError(`Project ${id} not found`);

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_BENEFIT_UNLOCKED",
      entityType: "CI Project Benefit",
      entityId: id,
      newValues: { justification },
    });

    return this.mapProject(res.rows[0]);
  }

  async getBenefitsSummary(plantId?: string, tenantId?: string) {
    const projects = await this.listProjects(plantId, tenantId);
    const verified = projects.filter((p) => p.benefitStatus === "Verified & Locked");
    const pending = projects.filter((p) => p.benefitStatus === "Pending Verification");
    const realizedSavingsTotal = verified.reduce((sum, p) => sum + (p.realizedSavingsYTD || 0), 0);
    const projectedSavingsTotal = projects.reduce((sum, p) => sum + (p.projectedSavingsAnnual || 0), 0);

    return {
      verifiedCount: verified.length,
      pendingCount: pending.length,
      realizedSavingsTotal,
      projectedSavingsTotal,
      auditTrailStatus: "Certified Immutable",
      complianceStandard: "21 CFR Part 11",
      projectsCount: projects.length,
    };
  }

  // ============================================================================
  // 8. STANDARDS LIBRARY
  // ============================================================================
  private mapStandard(r: any): CIStandardEntity {
    return {
      id: r.id,
      title: r.title,
      type: r.type,
      version: r.version,
      plantId: r.plant_id,
      lineId: r.line_id,
      assetId: r.asset_id,
      sourceProjectId: r.source_project_id,
      sourceRcaId: r.source_rca_id,
      owner: r.owner,
      status: r.status,
      effectiveDate: r.effective_date,
      reviewDate: r.review_date,
      approvedBy: r.approved_by,
      createdAt: r.created_at,
    };
  }

  async listStandards(plantId?: string, type?: string, tenantId?: string): Promise<CIStandardEntity[]> {
    let query = "SELECT * FROM ci_standards WHERE 1=1";
    const params: any[] = [];
    let idx = 1;

    if (isUuid(tenantId)) {
      query += ` AND tenant_id = $${idx++}::uuid`;
      params.push(tenantId);
    } else {
      query += " AND false";
    }
    if (plantId && plantId !== "ALL") {
      query += ` AND plant_id = $${idx++}`;
      params.push(plantId);
    }
    if (type && type !== "ALL") {
      query += ` AND type = $${idx++}`;
      params.push(type);
    }

    query += " ORDER BY effective_date DESC, created_at DESC";
    const res = await pool.query(query, params);
    return res.rows.map(this.mapStandard);
  }

  async createStandard(data: Partial<CIStandardEntity>, userContext?: UserContext): Promise<CIStandardEntity> {
    const seq = await pool.query("SELECT COUNT(*) FROM ci_standards");
    const count = Number(seq.rows[0].count) + 1;
    const newId = data.id || `STD-SOP-${String(count).padStart(3, "0")}`;
    const tId = requireTenantId(userContext?.tenantId);

    const res = await pool.query(
      `INSERT INTO ci_standards (
        id, title, type, version, plant_id, line_id, asset_id,
        source_project_id, source_rca_id, owner, status,
        effective_date, review_date, approved_by, tenant_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      RETURNING *`,
      [
        newId,
        data.title || "Controlled Operating Procedure",
        data.type || "Controlled SOP",
        data.version || "v1.0",
        data.plantId || userContext?.plantId || (await resolvePlantId(tId)),
        data.lineId || null,
        data.assetId || null,
        data.sourceProjectId || null,
        data.sourceRcaId || null,
        data.owner || userContext?.userName || "Engineering Quality Committee",
        data.status || "Active",
        data.effectiveDate || new Date().toISOString().substring(0, 10),
        data.reviewDate || new Date(Date.now() + 365 * 86400000).toISOString().substring(0, 10),
        data.approvedBy || userContext?.userName || "Lead CI Engineer",
        tId,
      ]
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: data.plantId || userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_STANDARD_CREATED",
      entityType: "Controlled Standard",
      entityId: newId,
      newValues: { id: newId, title: data.title, type: data.type },
    });

    return this.mapStandard(res.rows[0]);
  }

  async updateStandard(id: string, data: Partial<CIStandardEntity>, userContext?: UserContext): Promise<CIStandardEntity> {
    await assertCiOwned("standard", id, userContext?.tenantId);
    const currentRes = await pool.query("SELECT * FROM ci_standards WHERE id = $1", [id]);
    if (currentRes.rows.length === 0) throw new Error(`Standard ${id} not found`);
    const current = this.mapStandard(currentRes.rows[0]);

    const updated = { ...current, ...data };
    const res = await pool.query(
      `UPDATE ci_standards SET
        title = $1,
        type = $2,
        version = $3,
        owner = $4,
        status = $5,
        review_date = $6
       WHERE id = $7 AND ($8::uuid IS NULL OR tenant_id = $8::uuid)
       RETURNING *`,
      [updated.title, updated.type, updated.version, updated.owner, updated.status, updated.reviewDate, id, userContext?.tenantId || null]
    );
    if (res.rows.length === 0) throw new NotFoundError(`Standard ${id} not found`);

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: current.plantId || userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_STANDARD_REVISED",
      entityType: "Controlled Standard",
      entityId: id,
      newValues: data,
    });

    return this.mapStandard(res.rows[0]);
  }

  async deleteStandard(id: string, userContext?: UserContext): Promise<{ id: string; message: string }> {
    await assertCiOwned("standard", id, userContext?.tenantId);
    const tenantId = userContext?.tenantId;
    await pool.query(
      "DELETE FROM ci_standards WHERE id = $1 AND tenant_id = $2",
      [id, tenantId]
    );
    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_STANDARD_DELETED",
      entityType: "Controlled Standard",
      entityId: id,
    });
    return { id, message: "Standard removed" };
  }

  // ============================================================================
  // 9. VERIFIED SOLUTIONS KNOWLEDGE BASE
  // ============================================================================
  private mapSolution(r: any): CIVerifiedSolutionEntity {
    return {
      id: r.id,
      assetId: r.asset_id,
      assetName: r.asset_name,
      failureMode: r.failure_mode,
      symptom: r.symptom,
      rootCause: r.root_cause,
      solutionSteps: r.solution_steps,
      partsUsed: r.parts_used,
      sourceRcaId: r.source_rca_id,
      verifiedBy: r.verified_by,
      verifiedDate: r.verified_date,
      status: r.status,
      createdAt: r.created_at,
    };
  }

  async listSolutions(assetId?: string, search?: string, tenantId?: string): Promise<CIVerifiedSolutionEntity[]> {
    let query = "SELECT * FROM ci_verified_solutions WHERE 1=1";
    const params: any[] = [];
    let idx = 1;

    if (isUuid(tenantId)) {
      query += ` AND tenant_id = $${idx++}::uuid`;
      params.push(tenantId);
    } else {
      query += " AND false";
    }
    if (assetId && assetId !== "ALL") {
      query += ` AND asset_id = $${idx++}`;
      params.push(assetId);
    }
    if (search) {
      query += ` AND (failure_mode ILIKE $${idx} OR symptom ILIKE $${idx} OR root_cause ILIKE $${idx} OR asset_name ILIKE $${idx})`;
      params.push(`%${search}%`);
      idx++;
    }

    query += " ORDER BY verified_date DESC, created_at DESC";
    const res = await pool.query(query, params);
    return res.rows.map(this.mapSolution);
  }

  async createSolution(data: Partial<CIVerifiedSolutionEntity>, userContext?: UserContext): Promise<CIVerifiedSolutionEntity> {
    const seq = await pool.query("SELECT COUNT(*) FROM ci_verified_solutions");
    const count = Number(seq.rows[0].count) + 1;
    const newId = data.id || `VS-${String(count).padStart(3, "0")}`;
    const tId = requireTenantId(userContext?.tenantId);

    const res = await pool.query(
      `INSERT INTO ci_verified_solutions (
        id, asset_id, asset_name, failure_mode, symptom, root_cause,
        solution_steps, parts_used, source_rca_id, verified_by,
        verified_date, status, tenant_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING *`,
      [
        newId,
        data.assetId || "AST-001",
        data.assetName || "Primary Production Asset",
        data.failureMode || "Recurrent Failure Mode",
        data.symptom || "Equipment malfunction observed",
        data.rootCause || "Underlying root cause determined through systematic RCA",
        data.solutionSteps || "Perform standard troubleshooting and maintenance repair.",
        data.partsUsed || null,
        data.sourceRcaId || null,
        data.verifiedBy || userContext?.userName || "Lead CI Specialist",
        data.verifiedDate || new Date().toISOString().substring(0, 10),
        data.status || "Published",
        tId,
      ]
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_SOLUTION_CREATED",
      entityType: "Verified Solution",
      entityId: newId,
      newValues: { id: newId, failureMode: data.failureMode, assetId: data.assetId },
    });

    return this.mapSolution(res.rows[0]);
  }

  async deleteSolution(id: string, userContext?: UserContext): Promise<{ id: string; message: string }> {
    await assertCiOwned("solution", id, userContext?.tenantId);
    const tenantId = userContext?.tenantId;
    await pool.query(
      "DELETE FROM ci_verified_solutions WHERE id = $1 AND tenant_id = $2",
      [id, tenantId]
    );
    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_SOLUTION_DELETED",
      entityType: "Verified Solution",
      entityId: id,
    });
    return { id, message: "Verified solution removed" };
  }

  // ============================================================================
  // 10. ENGINEERING CAPEX
  // ============================================================================
  private mapCapex(r: any): CICapexProjectEntity {
    return {
      id: r.id,
      name: r.name,
      plantId: r.plant_id,
      lineId: r.line_id,
      assetId: r.asset_id,
      linkedRcaId: r.linked_rca_id,
      linkedProjectId: r.linked_project_id,
      budget: Number(r.budget),
      estimatedCost: Number(r.estimated_cost),
      actualCost: Number(r.actual_cost),
      engineeringJustification: r.engineering_justification,
      status: r.status,
      owner: r.owner,
      targetCommissionDate: r.target_commission_date,
      dossierRef: r.dossier_ref,
      approvalStatus: r.approval_status,
      createdAt: r.created_at,
    };
  }

  async listCapex(plantId?: string, tenantId?: string): Promise<CICapexProjectEntity[]> {
    let query = "SELECT * FROM ci_capex_projects WHERE 1=1";
    const params: any[] = [];
    let idx = 1;

    if (isUuid(tenantId)) {
      query += ` AND tenant_id = $${idx++}::uuid`;
      params.push(tenantId);
    } else {
      query += " AND false";
    }
    if (plantId && plantId !== "ALL") {
      query += ` AND plant_id = $${idx++}`;
      params.push(plantId);
    }
    query += " ORDER BY created_at DESC";
    const res = await pool.query(query, params);
    return res.rows.map(this.mapCapex);
  }

  async createCapex(data: Partial<CICapexProjectEntity>, userContext?: UserContext): Promise<CICapexProjectEntity> {
    const seq = await pool.query("SELECT COUNT(*) FROM ci_capex_projects");
    const count = Number(seq.rows[0].count) + 1;
    const year = new Date().getFullYear();
    const newId = data.id || `CPX-${year}-${String(count).padStart(3, "0")}`;
    const tId = requireTenantId(userContext?.tenantId);

    const res = await pool.query(
      `INSERT INTO ci_capex_projects (
        id, name, plant_id, line_id, asset_id, linked_rca_id,
        linked_project_id, budget, estimated_cost, actual_cost,
        engineering_justification, status, owner,
        target_commission_date, dossier_ref, approval_status, tenant_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      RETURNING *`,
      [
        newId,
        data.name || "Engineering Redesign Capex",
        data.plantId || userContext?.plantId || (await resolvePlantId(tId)),
        data.lineId || "",
        data.assetId || "AST-001",
        data.linkedRcaId || null,
        data.linkedProjectId || null,
        Number(data.budget) || 25000,
        Number(data.estimatedCost) || 22000,
        Number(data.actualCost) || 0,
        data.engineeringJustification || "Machine modification to prevent recurrent failure mode.",
        data.status || "Budget Approved",
        data.owner || userContext?.userName || "Lead CI Engineer",
        data.targetCommissionDate || new Date(Date.now() + 90 * 86400000).toISOString().substring(0, 10),
        data.dossierRef || `DOS-ENG-${newId}`,
        data.approvalStatus || "Approved by Plant GM",
        tId,
      ]
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: data.plantId || userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_CAPEX_CREATED",
      entityType: "Capex Project",
      entityId: newId,
      newValues: { id: newId, name: data.name, budget: data.budget },
    });

    return this.mapCapex(res.rows[0]);
  }

  async deleteCapex(id: string, userContext?: UserContext): Promise<{ id: string; message: string }> {
    await assertCiOwned("capex", id, userContext?.tenantId);
    const tenantId = userContext?.tenantId;
    await pool.query(
      "DELETE FROM ci_capex_projects WHERE id = $1 AND tenant_id = $2",
      [id, tenantId]
    );
    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: userContext?.plantId,
      userId: userContext?.userId,
      action: "CI_CAPEX_DELETED",
      entityType: "Capex Project",
      entityId: id,
    });
    return { id, message: "Capex proposal removed" };
  }

  // ============================================================================
  // 11. RELIABILITY & BAD ACTORS
  // ============================================================================
  private mapReliability(r: any): CIReliabilityRecordEntity {
    return {
      id: r.id,
      assetId: r.asset_id,
      assetName: r.asset_name,
      lineId: r.line_id,
      lineName: r.line_name,
      plantId: r.plant_id,
      stage: r.stage || "PACKAGING",
      failuresCount: Number(r.failures_count),
      totalDowntimeMin: Number(r.total_downtime_min),
      mtbfHrs: Number(r.mtbf_hrs),
      mttrMin: Number(r.mttr_min),
      lastFailureDate: r.last_failure_date,
      failureCategory: r.failure_category,
      criticality: r.criticality,
      isBadActor: Boolean(r.is_bad_actor),
      badActorReason: r.bad_actor_reason,
      createdAt: r.created_at,
    };
  }

  async listReliabilityRecords(plantId?: string, onlyBadActors?: boolean, stage?: string, tenantId?: string): Promise<CIReliabilityRecordEntity[]> {
    let query = "SELECT * FROM ci_reliability_records WHERE 1=1";
    const params: any[] = [];
    let idx = 1;

    if (isUuid(tenantId)) {
      query += ` AND tenant_id = $${idx++}::uuid`;
      params.push(tenantId);
    } else {
      query += " AND false";
    }
    if (plantId && plantId !== "ALL" && plantId !== "PLT-01") {
      query += ` AND plant_id = $${idx++}`;
      params.push(plantId);
    }
    if (stage && stage !== "ALL") {
      query += ` AND stage = $${idx++}`;
      params.push(stage);
    }
    if (onlyBadActors) {
      query += ` AND is_bad_actor = true`;
    }

    query += " ORDER BY failures_count DESC, total_downtime_min DESC";
    const res = await pool.query(query, params);
    return res.rows.map(this.mapReliability);
  }

  async launchRcaFromBadActor(assetId: string, userContext?: UserContext): Promise<RCAInvestigationEntity> {
    const tenantForAsset = requireTenantId(userContext?.tenantId);
    const relRes = await pool.query("SELECT * FROM ci_reliability_records WHERE asset_id = $1 AND tenant_id = $2::uuid LIMIT 1", [assetId, tenantForAsset]);
    let asset = relRes.rows[0];

    if (!asset) {
      const assetDb = await pool.query("SELECT * FROM assets WHERE (id::text = $1 OR asset_code = $1) AND tenant_id = $2::uuid LIMIT 1", [assetId, tenantForAsset]);
      const a = assetDb.rows[0];
      if (!a) throw new NotFoundError("Asset", `Asset "${assetId}" was not found for this company`);
      const ln = a.line_id
        ? (await pool.query("SELECT name FROM production_lines WHERE id::text = $1::text AND tenant_id = $2::uuid LIMIT 1", [a.line_id, tenantForAsset])).rows[0]
        : null;
      asset = {
        asset_id: a.asset_code || a.id,
        asset_name: a.name,
        line_id: a.line_id || null,
        line_name: ln?.name || null,
        plant_id: a.plant_id || userContext?.plantId || null,
        bad_actor_reason: "Raised from bad-actor list",
      };
    }

    const created = await this.createInvestigation(
      {
        title: `Bad Actor Systematic RCA: ${asset.asset_name} (${asset.asset_id})`,
        assetId: asset.asset_id,
        assetName: asset.asset_name,
        lineId: asset.line_id,
        lineName: asset.line_name,
        plantId: asset.plant_id,
        severity: "Critical",
        currentPhase: "Event",
        status: "Open",
        problemStatement: `Automated Bad Actor escalation triggered due to recurrent breakdowns: ${asset.bad_actor_reason || "3+ incidents in 30 days."}`,
        leadInvestigator: userContext?.userName || "Lead CI Engineer",
      },
      userContext
    );

    await this.logAudit({
      tenantId: userContext?.tenantId,
      plantId: asset.plant_id,
      userId: userContext?.userId,
      action: "CI_BAD_ACTOR_RCA_LAUNCHED",
      entityType: "RCA Investigation",
      entityId: created.id,
      newValues: { assetId: asset.asset_id, rcaId: created.id },
    });

    return created;
  }

  async getResponsibleUsers(userContext?: UserContext) {
    const params: any[] = [];
    let tenantClause = "";
    if (isUuid(userContext?.tenantId)) {
      params.push(userContext!.tenantId);
      tenantClause = `AND u.tenant_id = $${params.length}`;
    } else {
      tenantClause = "AND false";
    }

    const res = await pool.query(
      `SELECT u.id,
              TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))) AS name,
              u.email,
              u.department,
              COALESCE(MAX(r.name), '') AS role_name
       FROM users u
       LEFT JOIN user_roles ur ON ur."userId" = u.id
       LEFT JOIN roles r ON r.id = ur."roleId"
       WHERE UPPER(COALESCE(u.status, 'ACTIVE')) = 'ACTIVE'
         ${tenantClause}
       GROUP BY u.id, u.first_name, u.last_name, u.email, u.department
       ORDER BY name ASC, u.email ASC`,
      params
    );

    return res.rows.map((row) => ({
      id: row.id,
      name: row.name || row.email,
      email: row.email,
      department: row.department || "",
      roleName: row.role_name || "",
    }));
  }
}

export const ciService = new CIService();
