"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.documentsRoutes = documentsRoutes;
const drizzle_orm_1 = require("drizzle-orm");
const database_js_1 = require("../../config/database.js");
const common_js_1 = require("../../db/schema/common.js");
const authenticate_js_1 = require("../../middleware/authenticate.js");
const responseFormatter_js_1 = require("../../shared/utils/responseFormatter.js");
async function documentsRoutes(fastify) {
    fastify.addHook("preHandler", authenticate_js_1.authenticate);
    fastify.get("/", { schema: { tags: ["Documents & SOPs"], summary: "List Tenant Documents & SOPs" } }, async (request, reply) => {
        const user = request.user;
        const tenantId = user?.tenantId;
        const rows = tenantId
            ? await database_js_1.db.select().from(common_js_1.documents).where((0, drizzle_orm_1.eq)(common_js_1.documents.tenantId, tenantId)).orderBy((0, drizzle_orm_1.desc)(common_js_1.documents.effectiveDate))
            : await database_js_1.db.select().from(common_js_1.documents).orderBy((0, drizzle_orm_1.desc)(common_js_1.documents.effectiveDate)).limit(100);
        return reply.send((0, responseFormatter_js_1.formatSuccess)(rows));
    });
    fastify.post("/", { schema: { tags: ["Documents & SOPs"], summary: "Create Document or SOP Record" } }, async (request, reply) => {
        const user = request.user;
        const body = request.body || {};
        const tenantId = user?.tenantId;
        if (!tenantId) {
            return reply.status(400).send({ success: false, message: "Tenant context is required" });
        }
        const docCode = (body.docCode || `DOC-${Date.now().toString().slice(-6)}`).trim();
        const title = (body.title || "").trim();
        if (!title) {
            return reply.status(400).send({ success: false, message: "Document title is required" });
        }
        const [created] = await database_js_1.db
            .insert(common_js_1.documents)
            .values({
            tenantId,
            plantId: body.plantId || null,
            docCode,
            title,
            category: body.category || "SOP",
            version: body.version || "v1.0",
            fileUrl: body.fileUrl || null,
            status: body.status || "APPROVED",
            authorId: user?.id && /^[0-9a-f-]{36}$/i.test(user.id) ? user.id : null,
        })
            .returning();
        return reply.status(201).send((0, responseFormatter_js_1.formatSuccess)(created, "Document created"));
    });
    fastify.patch("/:id", { schema: { tags: ["Documents & SOPs"], summary: "Update Document or SOP Record" } }, async (request, reply) => {
        const user = request.user;
        const { id } = request.params;
        const body = request.body || {};
        const updates = {};
        if (body.title !== undefined)
            updates.title = body.title;
        if (body.category !== undefined)
            updates.category = body.category;
        if (body.version !== undefined)
            updates.version = body.version;
        if (body.status !== undefined)
            updates.status = body.status;
        if (body.fileUrl !== undefined)
            updates.fileUrl = body.fileUrl;
        const condition = user?.tenantId
            ? (0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(common_js_1.documents.id, id), (0, drizzle_orm_1.eq)(common_js_1.documents.tenantId, user.tenantId))
            : (0, drizzle_orm_1.eq)(common_js_1.documents.id, id);
        const [updated] = await database_js_1.db.update(common_js_1.documents).set(updates).where(condition).returning();
        if (!updated) {
            return reply.status(404).send({ success: false, message: "Document not found" });
        }
        return reply.send((0, responseFormatter_js_1.formatSuccess)(updated, "Document updated"));
    });
    fastify.delete("/:id", { schema: { tags: ["Documents & SOPs"], summary: "Delete Document or SOP Record" } }, async (request, reply) => {
        const user = request.user;
        const { id } = request.params;
        const condition = user?.tenantId
            ? (0, drizzle_orm_1.and)((0, drizzle_orm_1.eq)(common_js_1.documents.id, id), (0, drizzle_orm_1.eq)(common_js_1.documents.tenantId, user.tenantId))
            : (0, drizzle_orm_1.eq)(common_js_1.documents.id, id);
        const [deleted] = await database_js_1.db.delete(common_js_1.documents).where(condition).returning();
        if (!deleted) {
            return reply.status(404).send({ success: false, message: "Document not found" });
        }
        return reply.send((0, responseFormatter_js_1.formatSuccess)(deleted, "Document deleted"));
    });
}
