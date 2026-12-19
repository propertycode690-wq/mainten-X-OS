import { pool } from "../config/database.js";

export async function runPaymentsUniqueOrderMigration() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_order_id_unique
      ON public.payments (order_id);
    `);
    console.log("Migration completed: unique index idx_payments_order_id_unique on payments(order_id)");
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runPaymentsUniqueOrderMigration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Payments unique order migration failed:", err);
      process.exit(1);
    });
}
