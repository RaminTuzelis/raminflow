import { materialTypes, orderStatuses, unitTypes } from "@/lib/order-constants";
import { userRoles } from "@/lib/user-constants";
import {
  date,
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  boolean,
} from "drizzle-orm/pg-core";

export const orderStatus = pgEnum("order_status", orderStatuses);

export const materialType = pgEnum("material_type", materialTypes);

export const unitType = pgEnum("unit_type", unitTypes);

export const userRole = pgEnum("user_role", userRoles);

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  role: userRole("role").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  title: text("title").notNull().default(""),
  avatarUrl: text("avatar_url"),
  passwordHash: text("password_hash").notNull(),
  sessionVersion: integer("session_version").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  birthDate: date("birth_date", { mode: "string" }),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
});

export const securityLimits = pgTable("security_limits", {
  key: text("key").primaryKey(),
  used: integer("used").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  orderNumber: text("order_number").notNull().unique(),
  projectName: text("project_name").notNull(),
  productionNotes: text("production_notes").notNull().default(""),
  deadline: timestamp("deadline", { mode: "date" }).notNull(),
  status: orderStatus("status").notNull().default("DRAFT"),
  createdByUserId: integer("created_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
});

export const orderItems = pgTable("order_items", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  quantity: integer("quantity").notNull(),
  unit: unitType("unit").notNull().default("PCS"),
  materialType: materialType("material_type").notNull(),
  thicknessMm: integer("thickness_mm").notNull(),
});

export const orderAttachments = pgTable("order_attachments", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  originalFilename: text("original_filename").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storageKey: text("storage_key").notNull().unique(),
});

export const orderStatusHistory = pgTable("order_status_history", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  changedByUserId: integer("changed_by_user_id")
    .notNull()
    .references(() => users.id),
  fromStatus: orderStatus("from_status").notNull(),
  toStatus: orderStatus("to_status").notNull(),
  changedAt: timestamp("changed_at", { mode: "date" }).notNull().defaultNow(),
});

export const orderNumberCounters = pgTable("order_number_counters", {
  year: integer("year").primaryKey(),
  nextNumber: integer("next_number").notNull().default(1),
});
