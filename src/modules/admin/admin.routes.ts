import { FastifyInstance } from "fastify";
import { adminController } from "./admin.controller.js";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";

const requireAdmin = authorizeRoles(["admin", "company_admin", "system_admin", "super_admin", "master_admin"]);

export async function adminRoutes(fastify: FastifyInstance) {
  fastify.addHook("preHandler", authenticate);
  // Every endpoint in this module exposes organization administration data or
  // changes. Authentication and the Admin role are required for all routes.
  fastify.addHook("preHandler", requireAdmin);
  fastify.get(
    "/dashboard",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get System Administrator Command Dashboard Metrics",
      },
    },
    adminController.getDashboard.bind(adminController)
  );

  fastify.post(
    "/health-audit",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Run Comprehensive System Health Audit",
      },
    },
    adminController.runHealthAudit.bind(adminController)
  );

  fastify.get(
    "/health-audit",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get System Health Audit Report",
      },
    },
    adminController.runHealthAudit.bind(adminController)
  );

  // Users Directory & Provisioning
  fastify.post(
    "/users/provision",
    {
      preHandler: [requireAdmin],
      schema: {
        tags: ["System Administration"],
        summary: "Provision New Enterprise User Account",
      },
    },
    adminController.provisionUser.bind(adminController)
  );

  fastify.get(
    "/users",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get All Registered Enterprise Users",
      },
    },
    adminController.getUsers.bind(adminController)
  );

  // User Status & Lifecycle
  fastify.put(
    "/users/:id/status",
    {
      preHandler: [requireAdmin],
      schema: {
        tags: ["System Administration"],
        summary: "Update User Account Lockout / Active Status",
      },
    },
    adminController.updateUserStatus.bind(adminController)
  );

  fastify.put(
    "/users/:id",
    {
      preHandler: [requireAdmin],
      schema: {
        tags: ["System Administration"],
        summary: "Edit Enterprise User Details",
      },
    },
    adminController.editUser.bind(adminController)
  );

  fastify.post(
    "/users/:id/reset-pin",
    {
      preHandler: [requireAdmin],
      schema: {
        tags: ["System Administration"],
        summary: "Send E-Signature PIN Reset Link to User",
      },
    },
    adminController.resetUserPin.bind(adminController)
  );

  fastify.delete(
    "/users/:id",
    {
      preHandler: [requireAdmin],
      schema: {
        tags: ["System Administration"],
        summary: "Delete Enterprise User Account",
      },
    },
    adminController.deleteUser.bind(adminController)
  );

  fastify.post(
    "/users/bulk-status",
    {
      preHandler: [requireAdmin],
      schema: {
        tags: ["System Administration"],
        summary: "Bulk Activate All or Emergency Lock All Users",
      },
    },
    adminController.bulkUpdateUserStatus.bind(adminController)
  );

  // User Invitations
  fastify.get(
    "/invitations",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Pending User Invitations",
      },
    },
    adminController.getInvitations.bind(adminController)
  );

  fastify.post(
    "/invitations",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Dispatch New Enterprise User Invitation Link",
      },
    },
    adminController.createInvitation.bind(adminController)
  );

  fastify.post(
    "/invitations/:id/resend",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Resend Invitation Magic Link",
      },
    },
    adminController.resendInvitation.bind(adminController)
  );

  fastify.put(
    "/invitations/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update User Invitation (Role, Department, Status, Email)",
      },
    },
    adminController.updateInvitation.bind(adminController)
  );

  fastify.delete(
    "/invitations/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Revoke / Delete User Invitation",
      },
    },
    adminController.deleteInvitation.bind(adminController)
  );

  // Activity Stream & Audit Logs
  fastify.get(
    "/activity",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get User Live Activity Stream & Audit Ledger",
      },
    },
    adminController.getActivityLogs.bind(adminController)
  );

  fastify.post(
    "/activity",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Create New Audit Activity Log",
      },
    },
    adminController.createActivityLog.bind(adminController)
  );

  fastify.put(
    "/activity/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update Audit Activity Log",
      },
    },
    adminController.updateActivityLog.bind(adminController)
  );

  fastify.delete(
    "/activity/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Delete Audit Activity Log",
      },
    },
    adminController.deleteActivityLog.bind(adminController)
  );

  fastify.delete(
    "/activity",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Clear All User Activity Stream & Audit Logs",
      },
    },
    adminController.clearActivityLogs.bind(adminController)
  );

  // Roles & Permissions Governance
  fastify.get(
    "/roles",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get All Enterprise RBAC Roles & Assigned Counts",
      },
    },
    adminController.getRoles.bind(adminController)
  );

  fastify.post(
    "/roles",
    {
      preHandler: [requireAdmin],
      schema: {
        tags: ["System Administration"],
        summary: "Create New Custom Enterprise RBAC Role",
      },
    },
    adminController.createRole.bind(adminController)
  );

  fastify.put(
    "/roles/:id",
    {
      preHandler: [requireAdmin],
      schema: {
        tags: ["System Administration"],
        summary: "Update Enterprise RBAC Role",
      },
    },
    adminController.updateRole.bind(adminController)
  );

  fastify.delete(
    "/roles/:id",
    {
      preHandler: [requireAdmin],
      schema: {
        tags: ["System Administration"],
        summary: "Delete Enterprise RBAC Role",
      },
    },
    adminController.deleteRole.bind(adminController)
  );

  fastify.get(
    "/permissions/matrix",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Granular RBAC Permissions Matrix Configuration",
      },
    },
    adminController.getPermissionMatrix.bind(adminController)
  );

  fastify.post(
    "/permissions/matrix",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Save & Synchronize RBAC Permissions Matrix Configuration",
      },
    },
    adminController.updatePermissionMatrix.bind(adminController)
  );

  fastify.post(
    "/permissions/test",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Simulate & Test Action Permission Access",
      },
    },
    adminController.testPermissionAccess.bind(adminController)
  );

  fastify.put(
    "/users/:userId/role",
    {
      preHandler: [requireAdmin],
      schema: {
        tags: ["System Administration"],
        summary: "Reassign User Account to Role in Registry",
      },
    },
    adminController.updateUserRoleMapping.bind(adminController)
  );

  fastify.get(
    "/approval-rules",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Electronic Approval Governance Rules",
      },
    },
    adminController.getApprovalRules.bind(adminController)
  );

  fastify.post(
    "/approval-rules",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Create Electronic Approval Governance Rule",
      },
    },
    adminController.createApprovalRule.bind(adminController)
  );

  fastify.put(
    "/approval-rules/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update Electronic Approval Governance Rule",
      },
    },
    adminController.updateApprovalRule.bind(adminController)
  );

  fastify.delete(
    "/approval-rules/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Delete Electronic Approval Governance Rule",
      },
    },
    adminController.deleteApprovalRule.bind(adminController)
  );

  fastify.get(
    "/data-health/scan",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Scan All Master Data Tables for Anomalies — Missing, Duplicates, Stale, Invalid, Broken",
      },
    },
    adminController.scanDataHealth.bind(adminController)
  );

  fastify.post(
    "/data-health/remediate",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Remediate Data Health Anomaly in Database",
      },
    },
    adminController.remediateDataHealth.bind(adminController)
  );

  fastify.post(
    "/data-health/delete",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Delete Data Health Anomaly Record",
      },
    },
    adminController.deleteDataHealth.bind(adminController)
  );

  fastify.post(
    "/data-health/:category",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Create Data Health Record in Database",
      },
    },
    adminController.createDataHealth.bind(adminController)
  );

  fastify.put(
    "/data-health/:category/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update Data Health Record in Database",
      },
    },
    adminController.updateDataHealth.bind(adminController)
  );

  fastify.delete(
    "/data-health/:category/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Delete Data Health Record from Database",
      },
    },
    adminController.deleteDataHealth.bind(adminController)
  );

  // ── INTEGRATIONS: IOT GATEWAYS ─────────────────────────────────────
  fastify.get(
    "/integrations/iot",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get All Connected Industrial IoT Gateways & Edge Brokers",
      },
    },
    adminController.getIoTGateways.bind(adminController)
  );

  fastify.post(
    "/integrations/iot",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Register / Provision New Industrial IoT Gateway",
      },
    },
    adminController.createIoTGateway.bind(adminController)
  );

  fastify.put(
    "/integrations/iot/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update Industrial IoT Gateway Configuration",
      },
    },
    adminController.updateIoTGateway.bind(adminController)
  );

  fastify.delete(
    "/integrations/iot/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Delete / Disconnect Industrial IoT Gateway",
      },
    },
    adminController.deleteIoTGateway.bind(adminController)
  );

  fastify.post(
    "/integrations/iot/ping",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Ping All Industrial IoT Gateways & Check Sensor Health",
      },
    },
    adminController.pingIoTGateways.bind(adminController)
  );

  // ── INTEGRATIONS: ERP CONNECTOR ───────────────────────────────────
  fastify.get(
    "/integrations/erp",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get SAP S/4HANA ERP Connector Status & Parameters",
      },
    },
    adminController.getERPStatus.bind(adminController)
  );

  fastify.put(
    "/integrations/erp",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update SAP S/4HANA ERP Connection Parameters",
      },
    },
    adminController.updateERPConfig.bind(adminController)
  );

  fastify.post(
    "/integrations/erp/sync",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Trigger Immediate Synchronization with SAP S/4HANA ERP",
      },
    },
    adminController.syncERP.bind(adminController)
  );

  fastify.get(
    "/integrations/erp/events",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Recent ERP Synchronization Events",
      },
    },
    adminController.getERPEvents.bind(adminController)
  );

  fastify.delete(
    "/integrations/erp/events/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Delete ERP Synchronization Event",
      },
    },
    adminController.deleteERPEvent.bind(adminController)
  );

  // ── INTEGRATIONS: BARCODE SYMBOLOGY ───────────────────────────────
  fastify.get(
    "/integrations/barcode",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Configured Barcode, QR & GS1 Symbologies",
      },
    },
    adminController.getBarcodeFormats.bind(adminController)
  );

  fastify.post(
    "/integrations/barcode",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Configure New Barcode / QR Symbology Standard",
      },
    },
    adminController.createBarcodeFormat.bind(adminController)
  );

  fastify.put(
    "/integrations/barcode/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update Barcode Symbology Configuration",
      },
    },
    adminController.updateBarcodeFormat.bind(adminController)
  );

  fastify.delete(
    "/integrations/barcode/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Delete Barcode Symbology Configuration",
      },
    },
    adminController.deleteBarcodeFormat.bind(adminController)
  );

  // ── INTEGRATIONS: REST API KEYS ───────────────────────────────────
  fastify.get(
    "/integrations/apis",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Active Enterprise REST API & Machine Integration Keys",
      },
    },
    adminController.getApiKeys.bind(adminController)
  );

  fastify.post(
    "/integrations/apis",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Generate New Enterprise Integration API Key",
      },
    },
    adminController.createApiKey.bind(adminController)
  );

  fastify.put(
    "/integrations/apis/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update Enterprise Integration API Key",
      },
    },
    adminController.updateApiKey.bind(adminController)
  );

  fastify.delete(
    "/integrations/apis/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Revoke Enterprise Integration API Key",
      },
    },
    adminController.revokeApiKey.bind(adminController)
  );

  // ── 8. SECURITY POLICIES ──────────────────────────────────────────
  fastify.get(
    "/security/policies",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Enterprise Security & Authentication Policies",
      },
    },
    adminController.getSecurityPolicies.bind(adminController)
  );

  fastify.post(
    "/security/policies",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Save Enterprise Security & Authentication Policies",
      },
    },
    adminController.saveSecurityPolicies.bind(adminController)
  );

  // ── 9. SYSTEM CONFIGURATION ───────────────────────────────────────
  fastify.get(
    "/config",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Global System Parameters & Configuration",
      },
    },
    adminController.getSystemConfig.bind(adminController)
  );

  fastify.post(
    "/config",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Save Global System Parameters & Configuration",
      },
    },
    adminController.saveSystemConfig.bind(adminController)
  );

  // ── 10. AUDIT LOGS ────────────────────────────────────────────────
  fastify.get(
    "/audit-logs",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Master Governance Audit Ledger",
      },
    },
    adminController.getAuditLogs.bind(adminController)
  );

  fastify.post(
    "/audit-logs",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Create Audit Log Record",
      },
    },
    adminController.createAuditLog.bind(adminController)
  );

  fastify.patch(
    "/audit-logs/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update Audit Log Record",
      },
    },
    adminController.updateAuditLog.bind(adminController)
  );

  fastify.delete(
    "/audit-logs/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Delete Audit Log Record",
      },
    },
    adminController.deleteAuditLog.bind(adminController)
  );

  // ── 7. DATA REMEDIATION ───────────────────────────────────────────
  fastify.get(
    "/data-health/remediation-log",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Self-Healing Execution Log",
      },
    },
    adminController.getRemediationLog.bind(adminController)
  );

  fastify.post(
    "/data-health/execute-remediation",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Execute Automated Data Remediation Engine",
      },
    },
    adminController.executeRemediationEngine.bind(adminController)
  );

  fastify.delete(
    "/data-health/remediation-log/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Delete Remediation Execution Log Item",
      },
    },
    adminController.deleteRemediationLog.bind(adminController)
  );

  fastify.post(
    "/data-health/remediation-log",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Create Remediation Execution Log Item in Database",
      },
    },
    adminController.createRemediationLog.bind(adminController)
  );

  fastify.put(
    "/data-health/remediation-log/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update Remediation Execution Log Item in Database",
      },
    },
    adminController.updateRemediationLog.bind(adminController)
  );

  // ── 11. DATA MIGRATION ────────────────────────────────────────────
  fastify.get(
    "/migration/batches",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Migration Ingestion Batches",
      },
    },
    adminController.getMigrationBatches.bind(adminController)
  );

  fastify.post(
    "/migration/batches",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Create or Ingest Migration Batch",
      },
    },
    adminController.createMigrationBatch.bind(adminController)
  );

  fastify.put(
    "/migration/batches/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update Migration Batch Record",
      },
    },
    adminController.updateMigrationBatch.bind(adminController)
  );

  fastify.post(
    "/migration/execute",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Execute and Commit Migration Batch",
      },
    },
    adminController.executeMigrationBatch.bind(adminController)
  );

  fastify.delete(
    "/migration/batches/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Delete Migration Batch Record",
      },
    },
    adminController.deleteMigrationBatch.bind(adminController)
  );

  // ── 12. SYSTEM REPORTS ────────────────────────────────────────────
  fastify.get(
    "/system-reports",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get System Governance & Infrastructure Reports Metrics",
      },
    },
    adminController.getSystemReports.bind(adminController)
  );

  fastify.get(
    "/system-reports/items",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Get Saved System Governance Reports",
      },
    },
    adminController.getSystemGovernanceReports.bind(adminController)
  );

  fastify.post(
    "/system-reports/items",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Create Saved System Governance Report Snapshot",
      },
    },
    adminController.createSystemReport.bind(adminController)
  );

  fastify.put(
    "/system-reports/items/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Update Saved System Governance Report Snapshot",
      },
    },
    adminController.updateSystemReport.bind(adminController)
  );

  fastify.delete(
    "/system-reports/items/:id",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Delete Saved System Governance Report Snapshot",
      },
    },
    adminController.deleteSystemReport.bind(adminController)
  );

  fastify.post(
    "/system-reports/export",
    {
      schema: {
        tags: ["System Administration"],
        summary: "Export Executive System Health & Compliance Report",
      },
    },
    adminController.exportSystemReport.bind(adminController)
  );
}





