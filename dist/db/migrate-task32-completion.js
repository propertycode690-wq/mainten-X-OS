"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv = __importStar(require("dotenv"));
const path_1 = __importDefault(require("path"));
dotenv.config({ path: path_1.default.resolve(process.cwd(), "backend/.env") });
dotenv.config({ path: path_1.default.resolve(process.cwd(), ".env") });
const index_1 = require("./index");
async function runMigration() {
    console.log("Migrating Task 32: Batch Completion fields on batches table...");
    const client = await index_1.pool.connect();
    try {
        await client.query("BEGIN;");
        await client.query(`
      ALTER TABLE public.batches 
      ADD COLUMN IF NOT EXISTS completed_by VARCHAR(100);
    `);
        await client.query(`
      ALTER TABLE public.batches 
      ADD COLUMN IF NOT EXISTS completed_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL;
    `);
        // Ensure index on status and completed_at for fast query performance
        await client.query(`
      CREATE INDEX IF NOT EXISTS idx_batches_completion 
      ON public.batches (status, completed_at);
    `);
        await client.query("COMMIT;");
        console.log("Task 32 migration completed successfully.");
        process.exit(0);
    }
    catch (err) {
        await client.query("ROLLBACK;");
        console.error("Migration failed:", err);
        process.exit(1);
    }
    finally {
        client.release();
    }
}
runMigration();
