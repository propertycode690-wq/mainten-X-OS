import { pgTable, uuid, varchar, text, timestamp, numeric, integer, boolean, jsonb, date } from "drizzle-orm/pg-core";
import { tenants, plants, companies } from "./tenants";
import { skus, boms, bomItems } from "./masterData";
import { users } from "./users";
import { productionOrders } from "./production";

export const warehouses = pgTable("warehouses", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  code: varchar("code", { length: 50 }).notNull(), // "WH-MEAT-01"
  name: varchar("name", { length: 255 }).notNull(), // "Main Ambient & Cold Storage Warehouse"
  type: varchar("type", { length: 100 }).default("RAW_AND_FINISHED"),
  isActive: boolean("is_active").default(true).notNull(),
});

export const locationBins = pgTable("location_bins", {
  id: uuid("id").defaultRandom().primaryKey(),
  warehouseId: uuid("warehouse_id").references(() => warehouses.id, { onDelete: "cascade" }).notNull(),
  binCode: varchar("bin_code", { length: 50 }).notNull(), // "A-01-01"
  aisle: varchar("aisle", { length: 20 }),
  rack: varchar("rack", { length: 20 }),
  shelf: varchar("shelf", { length: 20 }),
  bin: varchar("bin", { length: 20 }),
  zone: varchar("zone", { length: 50 }).default("AMBIENT"), // "COLD_CHAIN", "STAGING", "QUARANTINE"
  maxCapacity: numeric("max_capacity", { precision: 14, scale: 4 }).default("100000"),
  isOccupied: boolean("is_occupied").default(false).notNull(),
});

export const inventoryLots = pgTable("inventory_lots", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  skuId: uuid("sku_id").references(() => skus.id, { onDelete: "restrict" }).notNull(),
  lotNumber: varchar("lot_number", { length: 100 }).notNull().unique(), // "LOT-RM-ORG-4402"
  lotType: varchar("lot_type", { length: 50 }).notNull(), // "RAW_MATERIAL", "PACKAGING", "FINISHED_GOOD"
  supplierName: varchar("supplier_name", { length: 255 }),
  supplierLotNumber: varchar("supplier_lot_number", { length: 100 }),
  initialQuantity: numeric("initial_quantity", { precision: 14, scale: 4 }).notNull(),
  currentQuantity: numeric("current_quantity", { precision: 14, scale: 4 }).notNull(),
  reservedQuantity: numeric("reserved_quantity", { precision: 14, scale: 4 }).default("0.00").notNull(),
  uom: varchar("uom", { length: 50 }).notNull(),
  locationBinId: uuid("location_bin_id").references(() => locationBins.id, { onDelete: "set null" }),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  mfgDate: timestamp("mfg_date"),
  receivedDate: timestamp("received_date"),
  expiryDate: timestamp("expiry_date"),
  status: varchar("status", { length: 50 }).default("QUARANTINED").notNull(), // D3: new stock waits for QA. "RELEASED", "QUARANTINED", "DEPLETED", "EXPIRED"
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const inventoryTransactions = pgTable("inventory_transactions", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  lotId: uuid("lot_id").references(() => inventoryLots.id, { onDelete: "cascade" }).notNull(),
  skuId: uuid("sku_id").references(() => skus.id, { onDelete: "cascade" }),
  processingOrderId: uuid("processing_order_id").references(() => productionOrders.id, { onDelete: "cascade" }),
  actualConsumptionId: uuid("actual_consumption_id").references(() => rawMaterialConsumption.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 50 }).notNull(), // "RECEIPT", "TRANSFER", "RESERVATION", "ISSUE", "CONSUMPTION", "ADJUSTMENT", "SHIPMENT"
  quantity: numeric("quantity", { precision: 14, scale: 4 }).notNull(),
  uom: varchar("uom", { length: 50 }).notNull(),
  previousQuantity: numeric("previous_quantity", { precision: 14, scale: 4 }),
  remainingQuantity: numeric("remaining_quantity", { precision: 14, scale: 4 }),
  fromBinId: uuid("from_bin_id").references(() => locationBins.id, { onDelete: "set null" }),
  toBinId: uuid("to_bin_id").references(() => locationBins.id, { onDelete: "set null" }),
  referenceType: varchar("reference_type", { length: 100 }), // "BATCH_STEP", "PO_RECEIPT", "DISPATCH", "RAW_MATERIAL_CONSUMPTION"
  referenceId: varchar("reference_id", { length: 255 }),
  notes: text("notes"),
  performedBy: uuid("performed_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const goodsReceipts = pgTable("goods_receipts", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  grnNumber: varchar("grn_number", { length: 100 }).notNull().unique(), // "GRN-2026-0442"
  poNumber: varchar("po_number", { length: 100 }),
  vendorName: varchar("vendor_name", { length: 255 }).notNull(),
  receivedBy: uuid("received_by").references(() => users.id, { onDelete: "set null" }),
  receivedDate: timestamp("received_date").defaultNow().notNull(),
  status: varchar("status", { length: 50 }).default("COMPLETED").notNull(),
  lotNumber: varchar("lot_number", { length: 100 }),
  dockBay: varchar("dock_bay", { length: 100 }),
  carrier: varchar("carrier", { length: 100 }),
  truckNumber: varchar("truck_number", { length: 100 }),
  bolNumber: varchar("bol_number", { length: 100 }),
  temperature: varchar("temperature", { length: 64 }),
  qaStatus: varchar("qa_status", { length: 64 }),
  items: jsonb("items").default([]),
});

export const shipmentOrders = pgTable("shipment_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  plantId: uuid("plant_id"),
  shipmentNumber: varchar("shipment_number", { length: 100 }),
  customerName: varchar("customer_name", { length: 255 }).notNull(),
  carrier: varchar("carrier", { length: 100 }),
  trackingNumber: varchar("tracking_number", { length: 100 }),
  status: varchar("status", { length: 50 }).default("Scheduled").notNull(),
  dispatchDate: timestamp("dispatch_date").defaultNow(),
  shippedLots: jsonb("shipped_lots").default([]),
  orderNumber: varchar("order_number", { length: 100 }),
  finishedGoods: varchar("finished_goods", { length: 255 }),
  batchLot: varchar("batch_lot", { length: 100 }),
  quantity: varchar("quantity", { length: 100 }),
  palletCount: integer("pallet_count").default(1),
  destination: varchar("destination", { length: 255 }),
  trailerNo: varchar("trailer_no", { length: 100 }),
  sealNo: varchar("seal_no", { length: 100 }),
  bolNumber: varchar("bol_number", { length: 100 }),
  trackingMilestones: jsonb("tracking_milestones").default([]),
  customerOrderId: uuid("customer_order_id"),
  skuId: uuid("sku_id"),
  pallets: numeric("pallets", { precision: 12, scale: 2 }),
  shippedQuantity: numeric("shipped_quantity", { precision: 14, scale: 4 }),
  uom: varchar("uom", { length: 50 }),
  inventoryDeducted: boolean("inventory_deducted").default(false),
  inventoryDeductedAt: timestamp("inventory_deducted_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const suppliers = pgTable("suppliers", {
  id: varchar("id", { length: 64 }).primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  supplierCode: varchar("supplier_code", { length: 50 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  category: varchar("category", { length: 100 }).default("Raw Material Concentrate"),
  materialsSupplied: text("materials_supplied"),
  status: varchar("status", { length: 50 }).default("Active"),
  otifScore: numeric("otif_score", { precision: 5, scale: 2 }).default("0.00"),
  qualityAcceptanceRate: numeric("quality_acceptance_rate", { precision: 5, scale: 2 }).default("0.00"),
  avgLeadTimeDays: numeric("avg_lead_time_days", { precision: 5, scale: 2 }).default("0.00"),
  riskRating: varchar("risk_rating", { length: 50 }).default("Low Risk"),
  contactPerson: varchar("contact_person", { length: 255 }),
  contactEmail: varchar("contact_email", { length: 255 }),
  contactPhone: varchar("contact_phone", { length: 50 }),
  lastOrder: varchar("last_order", { length: 255 }).default("No POs yet"),
  openOrdersCount: integer("open_orders_count").default(0),
  activeContractsCount: integer("active_contracts_count").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const warehouseLocations = pgTable("warehouse_locations", {
  id: varchar("id", { length: 64 }).primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  warehouse: varchar("warehouse", { length: 255 }).notNull(),
  zone: varchar("zone", { length: 255 }).notNull(),
  rack: varchar("rack", { length: 100 }).notNull(),
  location: varchar("location", { length: 100 }).notNull(),
  fullHierarchy: varchar("full_hierarchy", { length: 255 }),
  capacityPallets: integer("capacity_pallets").default(40).notNull(),
  occupiedPallets: integer("occupied_pallets").default(0).notNull(),
  material: varchar("material", { length: 255 }).default("Unoccupied Available Staging Bay"),
  materialCode: varchar("material_code", { length: 100 }).default("BIN-EMPTY"),
  batchLot: varchar("batch_lot", { length: 100 }).default("N/A"),
  quantity: varchar("quantity", { length: 100 }).default("0 units"),
  status: varchar("status", { length: 50 }).default("Available"),
  temp: varchar("temp", { length: 50 }).default("20.0°C"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const wmsReceiving = pgTable("wms_receiving", {
  id: varchar("id", { length: 64 }).primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  poNumber: varchar("po_number", { length: 100 }).notNull(),
  supplier: varchar("supplier", { length: 255 }).notNull(),
  item: varchar("item", { length: 255 }).notNull(),
  qty: varchar("qty", { length: 100 }).notNull(),
  dock: varchar("dock", { length: 100 }).default("Dock Bay 01"),
  carrier: varchar("carrier", { length: 100 }),
  trailerNo: varchar("trailer_no", { length: 100 }),
  tempCheck: varchar("temp_check", { length: 50 }).default("Ambient"),
  bolNumber: varchar("bol_number", { length: 100 }),
  status: varchar("status", { length: 50 }).default("Dock Arrived"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const finishedGoods = pgTable("finished_goods", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
  plantId: uuid("plant_id"),
  sku: varchar("sku", { length: 100 }).notNull(),
  productName: varchar("product_name", { length: 255 }).notNull(),
  finishedLot: varchar("finished_lot", { length: 100 }).notNull(),
  batchNumber: varchar("batch_number", { length: 100 }).notNull(),
  quantity: varchar("quantity", { length: 100 }).notNull(),
  storageLocation: varchar("storage_location", { length: 255 }).notNull(),
  productionDate: date("production_date").defaultNow(),
  expiryDate: date("expiry_date"),
  qaStatus: varchar("qa_status", { length: 50 }).default("QA Pending"),
  palletSerial: varchar("pallet_serial", { length: 150 }),
  shipmentStatus: varchar("shipment_status", { length: 50 }).default("Ready to Ship"),
  destination: varchar("destination", { length: 255 }),
  tempCheck: varchar("temp_check", { length: 100 }).default("Ambient Controlled"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const rawMaterialAllocations = pgTable("raw_material_allocations", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingOrderId: uuid("processing_order_id").references(() => productionOrders.id, { onDelete: "cascade" }).notNull(),
  skuId: uuid("sku_id").references(() => skus.id, { onDelete: "restrict" }).notNull(),
  lotId: uuid("lot_id").references(() => inventoryLots.id, { onDelete: "set null" }),
  materialName: varchar("material_name", { length: 255 }),
  skuCode: varchar("sku_code", { length: 100 }),
  requiredQuantity: numeric("required_quantity", { precision: 14, scale: 4 }).notNull(),
  allocatedQuantity: numeric("allocated_quantity", { precision: 14, scale: 4 }).notNull(),
  remainingQuantity: numeric("remaining_quantity", { precision: 14, scale: 4 }).notNull(),
  uom: varchar("uom", { length: 50 }).default("KG").notNull(),
  status: varchar("status", { length: 50 }).notNull(), // ALLOCATED | PARTIALLY_ALLOCATED | NOT_ALLOCATED
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const rawMaterialReservations = pgTable("raw_material_reservations", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingOrderId: uuid("processing_order_id").references(() => productionOrders.id, { onDelete: "cascade" }).notNull(),
  skuId: uuid("sku_id").references(() => skus.id, { onDelete: "restrict" }).notNull(),
  lotId: uuid("lot_id").references(() => inventoryLots.id, { onDelete: "set null" }),
  materialName: varchar("material_name", { length: 255 }),
  skuCode: varchar("sku_code", { length: 100 }),
  requiredQuantity: numeric("required_quantity", { precision: 14, scale: 4 }).notNull(),
  allocatedQuantity: numeric("allocated_quantity", { precision: 14, scale: 4 }).notNull(),
  reservedQuantity: numeric("reserved_quantity", { precision: 14, scale: 4 }).notNull(),
  remainingReservationQuantity: numeric("remaining_reservation_quantity", { precision: 14, scale: 4 }).notNull(),
  uom: varchar("uom", { length: 50 }).default("KG").notNull(),
  status: varchar("status", { length: 50 }).notNull(), // RESERVED | PARTIALLY_RESERVED | NOT_RESERVED
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const rawMaterialIngredientSelections = pgTable("raw_material_ingredient_selections", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingOrderId: uuid("processing_order_id").references(() => productionOrders.id, { onDelete: "cascade" }).notNull(),
  bomId: uuid("bom_id").references(() => boms.id, { onDelete: "cascade" }).notNull(),
  bomItemId: uuid("bom_item_id").references(() => bomItems.id, { onDelete: "cascade" }),
  skuId: uuid("sku_id").references(() => skus.id, { onDelete: "restrict" }).notNull(),
  lotId: uuid("lot_id").references(() => inventoryLots.id, { onDelete: "set null" }),
  materialName: varchar("material_name", { length: 255 }),
  skuCode: varchar("sku_code", { length: 100 }),
  requiredQuantity: numeric("required_quantity", { precision: 14, scale: 4 }).notNull(),
  availableQuantity: numeric("available_quantity", { precision: 14, scale: 4 }).default("0.00").notNull(),
  allocatedQuantity: numeric("allocated_quantity", { precision: 14, scale: 4 }).default("0.00").notNull(),
  reservedQuantity: numeric("reserved_quantity", { precision: 14, scale: 4 }).default("0.00").notNull(),
  uom: varchar("uom", { length: 50 }).default("KG").notNull(),
  status: varchar("status", { length: 50 }).default("SELECTED").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});


export const rawMaterialConsumption = pgTable("raw_material_consumption", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "cascade" }).notNull(),
  processingOrderId: uuid("processing_order_id").references(() => productionOrders.id, { onDelete: "cascade" }).notNull(),
  rawMaterialId: uuid("raw_material_id").references(() => skus.id, { onDelete: "cascade" }).notNull(),
  inventoryLotId: uuid("inventory_lot_id").references(() => inventoryLots.id, { onDelete: "cascade" }).notNull(),
  quantity: numeric("quantity", { precision: 14, scale: 4 }).notNull(),
  uom: varchar("uom", { length: 50 }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }).defaultNow().notNull(),
  inventoryDeducted: boolean("inventory_deducted").default(false).notNull(),
  inventoryDeductedAt: timestamp("inventory_deducted_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const warehousePallets = pgTable("warehouse_pallets", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }).notNull(),
  plantId: uuid("plant_id").references(() => plants.id, { onDelete: "set null" }),
  palletCode: varchar("pallet_code", { length: 100 }).notNull(),
  location: varchar("location", { length: 255 }),
  status: varchar("status", { length: 50 }).default("Staged").notNull(),
  lotIds: jsonb("lot_ids").default([]).notNull(),
  sku: varchar("sku", { length: 100 }),
  productName: varchar("product_name", { length: 255 }),
  quantity: varchar("quantity", { length: 100 }),
  destination: varchar("destination", { length: 255 }),
  qaStatus: varchar("qa_status", { length: 50 }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});


