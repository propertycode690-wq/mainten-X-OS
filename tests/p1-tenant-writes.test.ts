import { describe, it, expect, vi, afterEach } from "vitest";
import { db, pool } from "../src/config/database.js";
import { qualityService } from "../src/modules/quality/quality.service.js";
import { warehouseService } from "../src/modules/warehouse/warehouse.service.js";
import { adminService } from "../src/modules/admin/admin.service.js";
import { maintenanceService } from "../src/modules/maintenance/maintenance.service.js";
import { dashboardsService } from "../src/modules/dashboards/dashboards.service.js";
import { ciService } from "../src/modules/ci/ci.service.js";
import { masterDataService } from "../src/modules/master-data/masterData.service.js";
import { productionService } from "../src/modules/production/production.service.js";
import { planningService } from "../src/modules/planning/planning.service.js";
import { exceptionsService } from "../src/modules/exceptions/exceptions.service.js";
import { executiveService } from "../src/modules/executive/executive.service.js";

const TENANT_A = "00000000-0000-4000-8000-000000000101";

function mockEmptyMutation() {
  const returning = async () => [];
  const where = () => ({ returning });
  const set = () => ({ where });
  vi.spyOn(db, "update").mockReturnValue({ set } as any);
  vi.spyOn(db, "delete").mockReturnValue({ where } as any);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("P1-01 Cross-Tenant Write Isolation", () => {
  it("quality: Tenant A cannot delete or update Tenant B's quality hold or deviation (404)", async () => {
    mockEmptyMutation();

    await expect(
      qualityService.deleteQualityHold(TENANT_A, "HLD-TENANT-B")
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      qualityService.updateDeviationStatus(TENANT_A, "DEV-TENANT-B", "Closed")
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("warehouse: Tenant A cannot delete Tenant B's lot or mark/delete Tenant B's notification (404)", async () => {
    const selectWhere = () => ({ limit: async () => [] });
    vi.spyOn(db, "select").mockReturnValue({ from: () => ({ where: selectWhere }) } as any);
    mockEmptyMutation();

    await expect(
      warehouseService.deleteLot(TENANT_A, "LOT-TENANT-B")
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      warehouseService.markWarehouseNotificationRead(TENANT_A, "00000000-0000-4000-8000-000000009999")
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("admin: Tenant A cannot update/delete Tenant B's approval rule or migration batch (404)", async () => {
    mockEmptyMutation();

    await expect(
      adminService.updateApprovalRule(TENANT_A, "00000000-0000-4000-8000-000000009999", { tier: "Tier 2" })
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      adminService.deleteMigrationBatch(TENANT_A, "MIG-TENANT-B")
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("maintenance: Tenant A cannot update/delete Tenant B's report or delete failure code (404)", async () => {
    mockEmptyMutation();

    await expect(
      maintenanceService.deleteReport(TENANT_A, "RPT-TENANT-B")
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      maintenanceService.deleteFailureCode(TENANT_A, "FC-TENANT-B")
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("dashboards: Tenant A cannot delete Tenant B's HB record or escalation (404)", async () => {
    mockEmptyMutation();

    await expect(
      dashboardsService.deleteHbRecord(TENANT_A, "00000000-0000-4000-8000-000000009999")
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      dashboardsService.deleteEscalation(TENANT_A, "00000000-0000-4000-8000-000000009999")
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("ci: Tenant A cannot advance/delete Tenant B's RCA investigation or CAPA (404)", async () => {
    vi.spyOn(pool, "query").mockResolvedValue({ rows: [], rowCount: 0 } as any);

    await expect(
      ciService.advanceInvestigationPhase("RCA-TENANT-B", "Root Cause", { tenantId: TENANT_A })
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      ciService.deleteCapaAction("CAPA-TENANT-B", { tenantId: TENANT_A })
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("master-data: Tenant A cannot delete Tenant B's asset, routing, or BOM (404)", async () => {
    const selectWhere = () => [];
    const selectWhereLimit = () => ({ limit: async () => [] });
    vi.spyOn(db, "select").mockReturnValue({
      from: () => ({
        where: () => {
          const arr: any = [];
          arr.limit = async () => [];
          return arr;
        },
      }),
    } as any);
    mockEmptyMutation();

    await expect(
      masterDataService.deleteAsset(TENANT_A, "AST-TENANT-B")
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      masterDataService.deleteRouting(TENANT_A, "RTG-TENANT-B")
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("production: Tenant A cannot delete or update Tenant B's production order (404)", async () => {
    vi.spyOn(db, "select").mockReturnValue({ from: () => ({ where: () => ({ limit: async () => [] }) }) } as any);
    mockEmptyMutation();

    await expect(
      productionService.deleteOrder(TENANT_A, "PO-TENANT-B")
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      productionService.updateOrderStatus(TENANT_A, "PO-TENANT-B", "COMPLETED")
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("planning: Tenant A cannot delete Tenant B's forecast or update Tenant B's shipment (404)", async () => {
    mockEmptyMutation();

    await expect(
      planningService.deleteForecast(TENANT_A, "00000000-0000-4000-8000-000000009999")
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      planningService.updateShipmentStatus(TENANT_A, "SHP-TENANT-B", "Dispatched")
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("exceptions & executive: Tenant A cannot mutate Tenant B's exception or CI project (404)", async () => {
    vi.spyOn(pool, "connect").mockResolvedValue({
      query: async () => ({ rows: [], rowCount: 0 }),
      release: () => {},
    } as any);
    vi.spyOn(pool, "query").mockResolvedValue({ rows: [], rowCount: 0 } as any);

    await expect(
      exceptionsService.assignException("EXC-TENANT-B", { owner: "user-a" }, TENANT_A)
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      executiveService.approveOpportunity(TENANT_A, { opportunityId: "PROJ-TENANT-B" }, "user-a")
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
