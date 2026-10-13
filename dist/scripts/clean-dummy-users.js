"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
async function cleanDummyUsers() {
    try {
        console.log("Cleaning dummy users...");
        // 1. Clear foreign key references for non-admin users
        const nonAdminIdsRes = await database_js_1.pool.query(`SELECT id, email, first_name, last_name FROM users WHERE email != 'admin@maintenx.com'`);
        const usersToDelete = nonAdminIdsRes.rows;
        console.log("Users to delete:", usersToDelete.map(u => `${u.first_name} ${u.last_name} (${u.email})`));
        for (const u of usersToDelete) {
            const uid = u.id;
            // remove foreign keys safely
            await database_js_1.pool.query(`DELETE FROM user_roles WHERE "userId" = $1 OR user_id = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`DELETE FROM digital_signatures WHERE user_id = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`DELETE FROM notifications WHERE user_id = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE qa_releases SET disposition_by = NULL WHERE disposition_by = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE audit_logs SET user_id = NULL WHERE user_id = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE batch_steps SET operator_id = NULL WHERE operator_id = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE batch_steps SET verified_by = NULL WHERE verified_by = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE capa_records SET assigned_to = NULL WHERE assigned_to = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE ccp_checks SET operator_id = NULL WHERE operator_id = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE ccp_checks SET verified_by = NULL WHERE verified_by = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE ci_ideas SET submitted_by = NULL WHERE submitted_by = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE deviations SET reported_by = NULL WHERE reported_by = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE documents SET approved_by = NULL WHERE approved_by = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE documents SET author_id = NULL WHERE author_id = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE downtime_logs SET logged_by = NULL WHERE logged_by = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE goods_receipts SET received_by = NULL WHERE received_by = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE inventory_transactions SET performed_by = NULL WHERE performed_by = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE quality_holds SET hold_by = NULL WHERE hold_by = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE recall_events SET initiated_by = NULL WHERE initiated_by = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE shift_logs SET operator_id = NULL WHERE operator_id = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE work_orders SET assigned_to = NULL WHERE assigned_to = $1`, [uid]).catch(() => { });
            await database_js_1.pool.query(`UPDATE work_orders SET reported_by = NULL WHERE reported_by = $1`, [uid]).catch(() => { });
            // Delete user
            await database_js_1.pool.query(`DELETE FROM users WHERE id = $1`, [uid]);
            console.log(`Deleted user: ${u.first_name} ${u.last_name} (${u.email})`);
        }
        const remainingRes = await database_js_1.pool.query(`SELECT id, email, first_name, last_name, status FROM users`);
        console.log("Remaining users in DB:", remainingRes.rows);
    }
    catch (err) {
        console.error("Clean error:", err.message);
    }
    finally {
        await database_js_1.pool.end();
    }
}
cleanDummyUsers();
