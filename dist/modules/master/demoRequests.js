"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureDemoRequestsTable = ensureDemoRequestsTable;
exports.createDemoRequest = createDemoRequest;
exports.listDemoRequests = listDemoRequests;
exports.updateDemoRequestStatus = updateDemoRequestStatus;
const database_js_1 = require("../../config/database.js");
const AppError_js_1 = require("../../shared/errors/AppError.js");
let tableEnsured = false;
async function ensureDemoRequestsTable() {
    if (tableEnsured)
        return;
    await database_js_1.pool.query(`
    CREATE TABLE IF NOT EXISTS public.demo_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      full_name varchar(255) NOT NULL,
      email varchar(255) NOT NULL,
      plant_name varchar(255),
      status varchar(50) NOT NULL DEFAULT 'NEW',
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
    tableEnsured = true;
}
async function createDemoRequest(input) {
    const fullName = (input.fullName || input.name || "").trim();
    const email = (input.email || "").trim().toLowerCase();
    const plantName = (input.plantName || input.plant || "").trim() || null;
    if (!fullName || !email || !email.includes("@")) {
        throw new AppError_js_1.ValidationError("Valid full name and email are required");
    }
    await ensureDemoRequestsTable();
    const { rows } = await database_js_1.pool.query(`INSERT INTO public.demo_requests (full_name, email, plant_name, status)
     VALUES ($1, $2, $3, 'NEW')
     RETURNING id, full_name AS "fullName", email, plant_name AS "plantName", status, created_at AS "createdAt"`, [fullName, email, plantName]);
    // Notify Master Admin via notifications bell
    try {
        const tenantRes = await database_js_1.pool.query(`SELECT tenant_id FROM public.users WHERE email = 'master@maintenx.com' LIMIT 1`);
        const fallbackRes = tenantRes.rows[0]
            ? tenantRes
            : await database_js_1.pool.query(`SELECT id AS tenant_id FROM public.tenants LIMIT 1`);
        const tenantId = fallbackRes.rows[0]?.tenant_id;
        if (tenantId) {
            await database_js_1.pool.query(`INSERT INTO public.notifications (tenant_id, title, message, category, severity, target_role, is_read, link_url)
         VALUES ($1, $2, $3, 'SYSTEM', 'INFO', 'ALL', false, '/master/dashboard')`, [
                tenantId,
                `New Demo Request: ${fullName}`,
                `${fullName} (${email})${plantName ? ` from ${plantName}` : ""} requested a Factory Demo.`
            ]);
        }
    }
    catch (err) {
        console.warn("Demo request notification insert skipped:", err.message);
    }
    return rows[0];
}
async function listDemoRequests() {
    await ensureDemoRequestsTable();
    const { rows } = await database_js_1.pool.query(`SELECT id, full_name AS "fullName", email, plant_name AS "plantName", status, created_at AS "createdAt"
     FROM public.demo_requests
     ORDER BY created_at DESC`);
    return rows;
}
async function updateDemoRequestStatus(id, status) {
    await ensureDemoRequestsTable();
    const normalized = (status || "").trim().toUpperCase();
    if (!["NEW", "CONTACTED", "SCHEDULED", "CLOSED"].includes(normalized)) {
        throw new AppError_js_1.ValidationError("Invalid demo request status");
    }
    const { rows } = await database_js_1.pool.query(`UPDATE public.demo_requests
     SET status = $1
     WHERE id = $2
     RETURNING id, full_name AS "fullName", email, plant_name AS "plantName", status, created_at AS "createdAt"`, [normalized, id]);
    if (!rows[0]) {
        throw new AppError_js_1.NotFoundError(`Demo Request ${id}`);
    }
    return rows[0];
}
