import { db } from "../config/database.js";
import { shipmentOrders } from "../db/schema/warehouse.js";

async function main() {
  const rows = await db.select().from(shipmentOrders);
  console.log("Total Shipment Orders in PostgreSQL database table:", rows.length);
  rows.forEach((r, idx) => {
    console.log(`[Row ${idx + 1}] ID: ${r.id} | Shipment: ${r.shipmentNumber} | Customer: ${r.customerName} | Order: ${r.orderNumber} | Batch: ${r.batchLot} | Qty: ${r.quantity} | Carrier: ${r.carrier} | Created: ${r.createdAt}`);
  });
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
