"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildApp = buildApp;
const fastify_1 = __importDefault(require("fastify"));
const cors_js_1 = __importDefault(require("./plugins/cors.js"));
const helmet_js_1 = __importDefault(require("./plugins/helmet.js"));
const jwt_js_1 = __importDefault(require("./plugins/jwt.js"));
const swagger_js_1 = __importDefault(require("./plugins/swagger.js"));
const rateLimit_js_1 = __importDefault(require("./plugins/rateLimit.js"));
const errorHandler_js_1 = require("./plugins/errorHandler.js");
// Domain Routes
const auth_routes_js_1 = require("./modules/auth/auth.routes.js");
const masterData_routes_js_1 = require("./modules/master-data/masterData.routes.js");
const planning_routes_js_1 = require("./modules/planning/planning.routes.js");
const production_routes_js_1 = require("./modules/production/production.routes.js");
const quality_routes_js_1 = require("./modules/quality/quality.routes.js");
const warehouse_routes_js_1 = require("./modules/warehouse/warehouse.routes.js");
const traceability_routes_js_1 = require("./modules/traceability/traceability.routes.js");
const maintenance_routes_js_1 = require("./modules/maintenance/maintenance.routes.js");
const dashboards_routes_js_1 = require("./modules/dashboards/dashboards.routes.js");
const admin_routes_js_1 = require("./modules/admin/admin.routes.js");
const notifications_routes_js_1 = require("./modules/notifications/notifications.routes.js");
const search_routes_js_1 = require("./modules/search/search.routes.js");
const executive_routes_js_1 = require("./modules/executive/executive.routes.js");
const ci_routes_js_1 = require("./modules/ci/ci.routes.js");
const exceptions_routes_js_1 = require("./modules/exceptions/exceptions.routes.js");
const ai_routes_js_1 = require("./modules/ai/ai.routes.js");
const billing_routes_js_1 = require("./modules/billing/billing.routes.js");
const iot_routes_js_1 = require("./modules/iot/iot.routes.js");
const master_routes_js_1 = require("./modules/master/master.routes.js");
const documents_routes_js_1 = require("./modules/documents/documents.routes.js");
const demoRequests_js_1 = require("./modules/master/demoRequests.js");
async function buildApp() {
    const app = (0, fastify_1.default)({
        logger: {
            level: process.env.LOG_LEVEL || "info",
        },
    });
    // Allow empty or null body on JSON content type without throwing FST_ERR_CTP_EMPTY_JSON_BODY
    app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
        if (!body || body.trim().length === 0) {
            done(null, {});
            return;
        }
        try {
            const json = JSON.parse(body);
            done(null, json);
        }
        catch (err) {
            err.statusCode = 400;
            done(err, undefined);
        }
    });
    // 1. Core Plugins
    await app.register(cors_js_1.default);
    await app.register(helmet_js_1.default);
    await app.register(jwt_js_1.default);
    await app.register(rateLimit_js_1.default);
    await app.register(swagger_js_1.default);
    // 2. Global Error Handler
    app.setErrorHandler(errorHandler_js_1.errorHandler);
    // 3. Health Check
    app.get("/health", async () => {
        return {
            status: "ok",
            service: "MaintenX OS Backend",
            version: "1.0.0",
            timestamp: new Date().toISOString(),
        };
    });
    // 4. API Domain Routes (Supporting both /api/v1 and /api prefixes)
    const apiPrefixes = ["/api/v1", "/api"];
    for (const prefix of apiPrefixes) {
        await app.register(auth_routes_js_1.authRoutes, { prefix: `${prefix}/auth` });
        await app.register(admin_routes_js_1.adminRoutes, { prefix: `${prefix}/admin` });
        await app.register(masterData_routes_js_1.masterDataRoutes, { prefix: `${prefix}/master-data` });
        await app.register(planning_routes_js_1.planningRoutes, { prefix: `${prefix}/planning` });
        await app.register(planning_routes_js_1.planningRoutes, { prefix: `${prefix}/planner` });
        await app.register(planning_routes_js_1.planningRoutes, { prefix: `${prefix}` });
        await app.register(production_routes_js_1.productionRoutes, { prefix: `${prefix}/production` });
        await app.register(quality_routes_js_1.qualityRoutes, { prefix: `${prefix}/quality` });
        await app.register(warehouse_routes_js_1.warehouseRoutes, { prefix: `${prefix}/warehouse` });
        await app.register(traceability_routes_js_1.traceabilityRoutes, { prefix: `${prefix}/traceability` });
        await app.register(maintenance_routes_js_1.maintenanceRoutes, { prefix: `${prefix}/maintenance` });
        await app.register(dashboards_routes_js_1.dashboardsRoutes, { prefix: `${prefix}/dashboards` });
        await app.register(dashboards_routes_js_1.dashboardsRoutes, { prefix: `${prefix}/plant-manager` });
        await app.register(executive_routes_js_1.executiveRoutes, { prefix: `${prefix}/executive` });
        await app.register(executive_routes_js_1.executiveRoutes, { prefix: `${prefix}/dashboards/executive` });
        await app.register(notifications_routes_js_1.notificationsRoutes, { prefix: `${prefix}/notifications` });
        await app.register(search_routes_js_1.searchRoutes, { prefix: `${prefix}/search` });
        await app.register(ci_routes_js_1.ciRoutes, { prefix: `${prefix}/ci` });
        await app.register(exceptions_routes_js_1.exceptionsRoutes, { prefix: `${prefix}/exceptions` });
        await app.register(ai_routes_js_1.aiRoutes, { prefix: `${prefix}/ai` });
        await app.register(billing_routes_js_1.billingRoutes, { prefix: `${prefix}/billing` });
        await app.register(iot_routes_js_1.iotRoutes, { prefix: `${prefix}/iot` });
        await app.register(master_routes_js_1.masterRoutes, { prefix: `${prefix}/master` });
        await app.register(documents_routes_js_1.documentsRoutes, { prefix: `${prefix}/documents` });
        app.post(`${prefix}/public/demo-requests`, async (request, reply) => {
            const created = await (0, demoRequests_js_1.createDemoRequest)(request.body || {});
            return reply.status(201).send({ success: true, data: created });
        });
    }
    return app;
}
