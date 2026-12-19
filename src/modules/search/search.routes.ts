import { FastifyReply, FastifyRequest, FastifyInstance } from "fastify";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { formatSuccess } from "../../shared/utils/responseFormatter.js";
import { authenticate } from "../../middleware/authenticate.js";
import { db, batches, productionOrders, inventoryLots, skus, assets, workOrders } from "../../db/index.js";

export async function searchRoutes(fastify: FastifyInstance) {
  fastify.addHook("preHandler", authenticate);

  fastify.get(
    "/",
    {
      schema: {
        tags: ["Global Search"],
        summary: "Universal Manufacturing Search",
        querystring: {
          type: "object",
          properties: {
            q: { type: "string" },
          },
        },
      },
    },
    async (request: FastifyRequest<{ Querystring: { q?: string } }>, reply: FastifyReply) => {
      const q = (request.query.q || "").trim();
      const tenantId = request.user?.tenantId;
      if (!tenantId) {
        return reply.send(formatSuccess([]));
      }

      const like = q ? `%${q}%` : null;

      const [batchRows, orderRows, lotRows, skuRows, assetRows, woRows] = await Promise.all([
        db.select().from(batches)
          .where(like ? and(eq(batches.tenantId, tenantId), ilike(batches.batchNumber, like)) : eq(batches.tenantId, tenantId))
          .orderBy(desc(batches.createdAt)).limit(4).catch(() => []),
        db.select().from(productionOrders)
          .where(like ? and(eq(productionOrders.tenantId, tenantId), ilike(productionOrders.orderNumber, like)) : eq(productionOrders.tenantId, tenantId))
          .orderBy(desc(productionOrders.createdAt)).limit(4).catch(() => []),
        db.select().from(inventoryLots)
          .where(like ? and(eq(inventoryLots.tenantId, tenantId), or(ilike(inventoryLots.lotNumber, like), ilike(inventoryLots.supplierLotNumber, like), ilike(inventoryLots.supplierName, like))) : eq(inventoryLots.tenantId, tenantId))
          .orderBy(desc(inventoryLots.createdAt)).limit(4).catch(() => []),
        db.select().from(skus)
          .where(like ? and(eq(skus.tenantId, tenantId), or(ilike(skus.skuCode, like), ilike(skus.name, like))) : eq(skus.tenantId, tenantId))
          .limit(4).catch(() => []),
        db.select().from(assets)
          .where(like ? and(eq(assets.tenantId, tenantId), or(ilike(assets.assetCode, like), ilike(assets.name, like))) : eq(assets.tenantId, tenantId))
          .limit(4).catch(() => []),
        db.select().from(workOrders)
          .where(like ? and(eq(workOrders.tenantId, tenantId), or(ilike(workOrders.woNumber, like), ilike(workOrders.title, like))) : eq(workOrders.tenantId, tenantId))
          .orderBy(desc(workOrders.createdAt)).limit(4).catch(() => []),
      ]);

      const results = [
        ...lotRows.map((l: any) => ({
          type: "360° Traceability Lot",
          code: l.lotNumber,
          title: `${l.lotNumber} — ${l.supplierName || l.lotType || "Inventory Lot"}`,
          subtitle: `${l.lotType || "LOT"} • Status: ${l.status || "—"}`,
          route: "/warehouse/traceability",
        })),
        ...batchRows.map((b: any) => ({
          type: "Production Batch (eBR)",
          code: b.batchNumber,
          title: `${b.batchNumber} — ${b.recipeVersion || "Batch"}`,
          subtitle: `Status: ${b.status || "—"} • Volume: ${b.targetVolume ?? 0} ${b.uom || ""}`,
          route: "/production/batches",
        })),
        ...orderRows.map((o: any) => ({
          type: "Production Order",
          code: o.orderNumber,
          title: `${o.orderNumber} — ${o.orderType || "PRODUCTION"}`,
          subtitle: `Target: ${o.targetQuantity ?? 0} ${o.uom || ""} • Status: ${o.status || "—"}`,
          route: "/production/orders",
        })),
        ...skuRows.map((s: any) => ({
          type: "SKU / Product",
          code: s.skuCode,
          title: `${s.skuCode} — ${s.name}`,
          subtitle: `${s.category || "SKU"} • UOM: ${s.uom || "—"}`,
          route: "/master-data/skus",
        })),
        ...assetRows.map((a: any) => ({
          type: "Asset / Machine",
          code: a.assetCode || a.assetId || a.id,
          title: `${a.assetCode || a.assetId || "ASSET"} — ${a.name}`,
          subtitle: `Status: ${a.status || "ACTIVE"}`,
          route: `/assets/360?id=${encodeURIComponent(a.assetCode || a.id)}`,
        })),
        ...woRows.map((w: any) => ({
          type: "Work Order",
          code: w.woNumber,
          title: `${w.woNumber} — ${w.title}`,
          subtitle: `Status: ${w.status || "OPEN"} • Priority: ${w.priority || "MEDIUM"}`,
          route: `/work-orders/open?view=${encodeURIComponent(w.woNumber || w.id)}`,
        })),
      ];

      return reply.send(formatSuccess(q ? results : results.slice(0, 8)));
    }
  );
}
