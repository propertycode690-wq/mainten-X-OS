import { describe, it, expect, vi, afterEach } from "vitest";
import { db, pool } from "../src/config/database.js";
import { PlanningService } from "../src/modules/planning/planning.service.js";
import { qualityService } from "../src/modules/quality/quality.service.js";
import { dashboardsService } from "../src/modules/dashboards/dashboards.service.js";
import { masterDataService } from "../src/modules/master-data/masterData.service.js";
import { executiveService } from "../src/modules/executive/executive.service.js";
import {
  apsSchedules,
  mrpRequirements,
  pmScheduleVersions,
} from "../src/db/schema/planning.js";
import { plants } from "../src/db/schema/tenants.js";
import { rawMaterialReservations } from "../src/db/schema/warehouse.js";

const TENANT_A = "00000000-0000-4000-8000-000000000101";
const PLANT_A = "00000000-0000-4000-8000-000000000501";

function makeChain<T>(rows: T[]) {
  const p = Promise.resolve(rows);
  const c: any = {
    from: () => c,
    where: () => c,
    orderBy: () => c,
    limit: () => p,
    then: p.then.bind(p),
    catch: p.catch.bind(p),
    finally: p.finally.bind(p),
  };
  return c;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Task 6: Truthful Data & Persistence (P1-05, P1-06, P1-07)", () => {
  describe("6.1 (P1-06): Schedule versions & material reservations persist across service restarts", () => {
    it("persists created schedule version in DB and survives new PlanningService() instance", async () => {
      const persistedVersions: any[] = [];
      vi.spyOn(pool, "query").mockResolvedValue({ rows: [], rowCount: 0 } as any);

      vi.spyOn(db, "select").mockImplementation(() => ({
        from: (table: any) => {
          if (table === plants) return makeChain([{ id: PLANT_A }]);
          if (table === apsSchedules) return makeChain([]);
          if (table === pmScheduleVersions) return makeChain(persistedVersions);
          return makeChain([]);
        },
      }) as any);

      vi.spyOn(db, "insert").mockImplementation(() => ({
        values: (vals: any) => ({
          returning: async () => {
            const row = {
              id: "00000000-0000-4000-8000-000000007001",
              ...vals,
              createdAt: new Date(),
            };
            persistedVersions.push(row);
            return [row];
          },
        }),
      }) as any);

      const serviceBeforeRestart = new PlanningService();
      const created = await serviceBeforeRestart.createScheduleVersion(TENANT_A, {
        title: "Week 40 Baseline",
        status: "Draft",
        createdBy: "planner@tenanta.com",
      });
      expect(created.versionId).toBe("V1.0-DRAFT");

      // Simulate server restart with a brand new PlanningService instance
      const serviceAfterRestart = new PlanningService();
      const listed = await serviceAfterRestart.listScheduleVersions(TENANT_A);
      expect(listed).toHaveLength(1);
      expect(listed[0].title).toBe("Week 40 Baseline");
      expect(listed[0].versionId).toBe("V1.0-DRAFT");
    });

    it("rejects releasing an already-consumed material reservation with 409", async () => {
      const resId = "00000000-0000-4000-8000-000000008001";
      vi.spyOn(db, "select").mockReturnValue({
        from: (table: any) =>
          table === rawMaterialReservations
            ? makeChain([{ id: resId, tenantId: TENANT_A, status: "CONSUMED" }])
            : makeChain([]),
      } as any);

      const svc = new PlanningService();
      await expect(svc.releaseMaterialReservation(TENANT_A, resId)).rejects.toMatchObject({
        statusCode: 409,
      });
    });
  });

  describe("6.2 (P1-07): Write actions throw real errors instead of returning fake success", () => {
    it("throws on DB failure in qualityService.savePreOpProgress", async () => {
      vi.spyOn(db, "update").mockImplementation(() => {
        throw new Error("DB connection lost");
      });

      await expect(
        qualityService.savePreOpProgress(TENANT_A, {
          items: [{ id: "00000000-0000-4000-8000-000000001111", passed: true }],
        })
      ).rejects.toThrow("DB connection lost");
    });

    it("throws on DB failure in dashboardsService.rejectSupervisorApproval", async () => {
      vi.spyOn(db, "update").mockImplementation(() => {
        throw new Error("DB write failed");
      });

      await expect(
        dashboardsService.rejectSupervisorApproval(TENANT_A, "00000000-0000-4000-8000-000000002222")
      ).rejects.toThrow("DB write failed");
    });

    it("throws on DB failure in masterDataService.updateWorkCenter", async () => {
      vi.spyOn(db, "execute").mockRejectedValue(new Error("DB timeout"));

      await expect(
        masterDataService.updateWorkCenter(TENANT_A, "WC-01", { name: "Mixer 1" })
      ).rejects.toThrow("DB timeout");
    });
  });

  describe("6.3 (P1-05): Empty tenant dashboards return zero/null/empty with no demo constants", () => {
    it("returns no hard-coded numbers or fake names for an empty tenant", async () => {
      vi.spyOn(pool, "query").mockResolvedValue({ rows: [], rowCount: 0 } as any);
      vi.spyOn(db, "select").mockImplementation(() => ({
        from: (table: any) => {
          if (table === apsSchedules || table === mrpRequirements) return makeChain([]);
          return makeChain([]);
        },
      }) as any);

      const svc = new PlanningService();
      const aiOverview = await svc.getAiAssistantOverview(TENANT_A);
      expect(aiOverview.activeRecommendationsCount).toBe(0);
      expect(aiOverview.recommendations).toEqual([]);
      expect(aiOverview.simData).toBeNull();

      const execSummary = await executiveService.getDashboardSummary(TENANT_A);
      const serialized = JSON.stringify({ aiOverview, execSummary });
      for (const forbidden of [
        "Alex Morgan",
        "Marcus Vance",
        "Sarah Jenkins",
        "Crestview",
        "75000",
        "73850",
        "88.4",
        "8450",
      ]) {
        expect(serialized).not.toContain(forbidden);
      }
    });
  });
});
