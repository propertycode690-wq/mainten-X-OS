"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_js_1 = require("../config/database.js");
const warehouse_js_1 = require("../db/schema/warehouse.js");
async function main() {
    const rows = await database_js_1.db.select().from(warehouse_js_1.shipmentOrders);
    console.log("Total Shipment Orders in PostgreSQL database table:", rows.length);
    rows.forEach((r, idx) => {
        console.log(`[Row ${idx + 1}] ID: ${r.id} | Shipment: ${r.shipmentNumber} | Customer: ${r.customerName} | Order: ${r.orderNumber} | Batch: ${r.batchLot} | Qty: ${r.quantity} | Carrier: ${r.carrier} | Created: ${r.createdAt}`);
    });
}
main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
