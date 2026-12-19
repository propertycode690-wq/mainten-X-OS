import { db } from "../../../config/database.js";
import { machineTelemetry, iotGateways, notifications, assets } from "../../../db/schema/index.js";
import { eq, desc, or, and } from "drizzle-orm";
import { ForbiddenError } from "../../../shared/errors/AppError.js";
import { TelemetryNormalizer, NormalizedMachineEvent } from "../normalizers/telemetryNormalizer.js";
import { OpcUaAdapter } from "../adapters/opcua.adapter.js";
import { MqttAdapter } from "../adapters/mqtt.adapter.js";
import { ModbusAdapter } from "../adapters/modbus.adapter.js";
import { SimulatorAdapter } from "../adapters/simulator.adapter.js";
import { FastifyReply } from "fastify";

export class MachineDataService {
  private opcuaAdapter: OpcUaAdapter;
  private mqttAdapter: MqttAdapter;
  private modbusAdapter: ModbusAdapter;
  private simulatorAdapter: SimulatorAdapter;

  private latestTelemetryByAsset: Map<string, NormalizedMachineEvent> = new Map();
  private sseSubscribers: Set<FastifyReply> = new Set();
  private isSimulatorRunning = false;
  private dbIngestPaused = false;
  private lastDiskWarnTime = 0;
  private lastAlarmNotifByAsset: Map<string, number> = new Map();

  constructor() {
    this.opcuaAdapter = new OpcUaAdapter();
    this.mqttAdapter = new MqttAdapter();
    this.modbusAdapter = new ModbusAdapter();
    this.simulatorAdapter = new SimulatorAdapter(Number(process.env.IOT_SIMULATOR_INTERVAL_MS) || 3000);

    // Register adapter callbacks to normalization pipeline
    this.opcuaAdapter.onData((payload) => this.ingest(payload));
    this.mqttAdapter.onData((payload) => this.ingest(payload));
    this.modbusAdapter.onData((payload) => this.ingest(payload));
    this.simulatorAdapter.onData((payload) => this.ingest(payload));

    // Auto-start simulator and seed baseline cache only if explicitly enabled
    if (process.env.IOT_SIMULATOR_ENABLED !== "false") {
      this.seedInitialCache();
      this.startSimulator().catch((e) => console.warn("Failed to auto-start simulator:", e.message));
    }
  }

  private seedInitialCache() {
    const defaultFM001: NormalizedMachineEvent = {
      assetId: "FM-001",
      assetCode: "FM-001",
      plantId: "PLT-01",
      timestamp: new Date().toISOString(),
      status: "RUNNING",
      productionCount: 32450,
      speed: 250,
      cycleTime: 0.24,
      downtime: 0,
      vibration: 2.1,
      temperature: 62.4,
      pressure: 6.2,
      rpm: 1200,
      powerKw: 45.2,
      flowRate: 9400,
      source: "SIMULATOR",
    };
    this.latestTelemetryByAsset.set("FM-001", defaultFM001);
  }

  async ingest(rawPayload: any, tenantId?: string, plantId?: string | null): Promise<NormalizedMachineEvent> {
    const event = TelemetryNormalizer.normalize(rawPayload);
    if (plantId && !rawPayload?.plantId) {
      event.plantId = String(plantId);
    }

    if (tenantId) {
      const [matchedAsset] = await db
        .select({ tenantId: assets.tenantId })
        .from(assets)
        .where(or(eq(assets.assetCode, event.assetCode), eq(assets.assetId, event.assetCode)))
        .limit(1);
      if (matchedAsset?.tenantId && matchedAsset.tenantId !== tenantId) {
        throw new ForbiddenError("Gateway key is not authorized to ingest telemetry for another organization's asset.");
      }
      (event as any).tenantId = tenantId;
    }

    // 1. Threshold checks & automatic anomaly flagging
    if (event.vibration > 3.0) {
      event.alarm = `HIGH VIBRATION ALERT: ${event.vibration} mm/s exceeds 3.0 mm/s limit on ${event.assetCode}`;
    }
    if (event.temperature > 75.0) {
      event.alarm = `HIGH TEMPERATURE ALERT: ${event.temperature}°C exceeds 75°C limit on ${event.assetCode}`;
    }

    // 1b. Persist IoT threshold alarms into notifications (throttled per asset every 5 mins)
    if (event.alarm && !this.dbIngestPaused) {
      const now = Date.now();
      const lastNotif = this.lastAlarmNotifByAsset.get(event.assetCode) || 0;
      if (now - lastNotif > 5 * 60 * 1000) {
        this.lastAlarmNotifByAsset.set(event.assetCode, now);
        db.select({ tenantId: assets.tenantId, plantId: assets.plantId, name: assets.name })
          .from(assets)
          .where(or(eq(assets.assetCode, event.assetCode), eq(assets.assetId, event.assetCode)))
          .limit(1)
          .then(([matchedAsset]) => {
            if (!matchedAsset?.tenantId) return;
            return db.insert(notifications).values({
              tenantId: matchedAsset.tenantId,
              plantId: matchedAsset.plantId || undefined,
              title: `IoT Telemetry Alert: ${matchedAsset.name || event.assetCode}`,
              message: event.alarm!,
              category: "IoT Telemetry",
              severity: "WARNING",
              targetRole: "MAINTENANCE",
              isRead: false,
              linkUrl: "/machine-iot",
            });
          })
          .catch(() => {});
      }
    }

    // 2. Cache latest event in-memory for zero-latency retrieval
    const cacheKey = tenantId ? `${tenantId}:${event.assetCode}` : event.assetCode;
    this.latestTelemetryByAsset.set(cacheKey, event);

    // 3. Persist into PostgreSQL machine_telemetry table only if enabled and disk space is available
    const shouldPersist = process.env.IOT_DB_INGEST_ENABLED !== "false" && !this.dbIngestPaused;
    if (shouldPersist) {
      db.insert(machineTelemetry)
        .values({
          tenantId: tenantId || null,
          assetId: event.assetId,
          assetCode: event.assetCode,
          plantId: event.plantId,
          timestamp: new Date(event.timestamp),
          status: event.status,
          productionCount: event.productionCount,
          speed: String(event.speed),
          cycleTime: String(event.cycleTime),
          downtime: event.downtime,
          vibration: String(event.vibration),
          temperature: String(event.temperature),
          pressure: String(event.pressure),
          rpm: event.rpm || 0,
          powerKw: event.powerKw ? String(event.powerKw) : "0.00",
          flowRate: event.flowRate ? String(event.flowRate) : "0.00",
          faultCode: event.faultCode,
          alarm: event.alarm,
          source: event.source,
          rawPayload: event.rawPayload,
        })
        .catch((err: any) => {
          const isDiskFull = err.message?.includes("No space left on device") || err.code === "53100";
          if (isDiskFull) {
            this.dbIngestPaused = true;
            const now = Date.now();
            if (now - this.lastDiskWarnTime > 60000) {
              this.lastDiskWarnTime = now;
              console.warn("[MachineDataService]: Disk full (No space left on device). Paused DB writes to protect server. Live SSE telemetry remains active.");
            }
            // Auto-check after 30 seconds
            setTimeout(() => { this.dbIngestPaused = false; }, 30000);
          } else {
            console.warn("[MachineDataService DB Ingest Warning]:", err.message);
          }
        });
    }

    // 4. Broadcast to active SSE real-time subscribers
    this.broadcastEvent(event);

    return event;
  }

  getLatestTelemetry(assetCode?: string, tenantId?: string) {
    if (assetCode) {
      const key = tenantId ? `${tenantId}:${assetCode}` : assetCode;
      if (this.latestTelemetryByAsset.has(key)) {
        return this.latestTelemetryByAsset.get(key);
      }
      if (!tenantId && this.latestTelemetryByAsset.has(assetCode)) {
        return this.latestTelemetryByAsset.get(assetCode);
      }
    }
    const all = Array.from(this.latestTelemetryByAsset.values());
    if (tenantId) {
      return all.filter((e: any) => e.tenantId === tenantId);
    }
    return all;
  }

  async getHistory(assetCode: string, limit = 50, tenantId?: string) {
    try {
      const whereClause = tenantId
        ? and(eq(machineTelemetry.assetCode, assetCode), eq(machineTelemetry.tenantId, tenantId))
        : eq(machineTelemetry.assetCode, assetCode);
      const records = await db
        .select()
        .from(machineTelemetry)
        .where(whereClause)
        .orderBy(desc(machineTelemetry.timestamp))
        .limit(limit);

      return records;
    } catch (err: any) {
      console.warn("Failed to read telemetry history:", err.message);
      // Fallback from cache
      const latest = this.latestTelemetryByAsset.get(assetCode);
      return latest ? [latest] : [];
    }
  }

  // --- Real-time SSE Live Streaming ---
  addSseSubscriber(reply: FastifyReply) {
    this.sseSubscribers.add(reply);

    // Send immediate snapshot of latest telemetry
    const snapshot = Array.from(this.latestTelemetryByAsset.values());
    reply.raw.write(`data: ${JSON.stringify({ type: "SNAPSHOT", data: snapshot })}\n\n`);

    reply.raw.on("close", () => {
      this.sseSubscribers.delete(reply);
    });
  }

  private broadcastEvent(event: NormalizedMachineEvent) {
    if (this.sseSubscribers.size === 0) return;

    const message = `data: ${JSON.stringify({ type: "TELEMETRY_UPDATE", data: event })}\n\n`;
    for (const sub of this.sseSubscribers) {
      try {
        sub.raw.write(message);
      } catch {
        this.sseSubscribers.delete(sub);
      }
    }
  }

  // --- Simulator Controls ---
  async startSimulator(): Promise<{ status: string; message: string }> {
    if (!this.isSimulatorRunning) {
      await this.simulatorAdapter.connect();
      this.isSimulatorRunning = true;
    }
    return { status: "RUNNING", message: "Synthetic telemetry simulator active." };
  }

  async stopSimulator(): Promise<{ status: string; message: string }> {
    if (this.isSimulatorRunning) {
      await this.simulatorAdapter.disconnect();
      this.isSimulatorRunning = false;
    }
    return { status: "STOPPED", message: "Synthetic telemetry simulator stopped." };
  }

  getSimulatorStatus() {
    return {
      running: this.isSimulatorRunning,
      adapterStatus: this.simulatorAdapter.getStatus(),
    };
  }

  // --- Industrial Gateways & Edge Nodes Management ---
  async listGateways(tenantId?: string) {
    if (!tenantId) return [];
    const records = await db.select().from(iotGateways).where(eq(iotGateways.tenantId, tenantId));
    return records;
  }

  // Expose underlying adapters for direct protocol triggers in tests
  getAdapters() {
    return {
      opcua: this.opcuaAdapter,
      mqtt: this.mqttAdapter,
      modbus: this.modbusAdapter,
      simulator: this.simulatorAdapter,
    };
  }
}

export const machineDataService = new MachineDataService();
