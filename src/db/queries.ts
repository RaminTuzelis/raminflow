import { and, desc, eq, ilike, or, count } from "drizzle-orm";
import { db } from "@/db/client";
import {
  orderAttachments,
  orderItems,
  orders,
  orderStatusHistory,
  users,
} from "@/db/schema";
import type { Order, OrderDetails, OrderStatus } from "@/types/order";
import { ORDERS_PER_PAGE } from "@/lib/pagination";

type GetOrdersFilters = {
  searchQuery?: string;
  status?: OrderStatus;
  limit?: number;
  offset?: number;
};

type GetOrdersResult = {
  orders: Order[];
  totalCount: number;
};

export async function getOrders({
  searchQuery = "",
  status,
  limit = ORDERS_PER_PAGE,
  offset = 0,
}: GetOrdersFilters = {}): Promise<GetOrdersResult> {
  const itemRows = await db.select().from(orderItems);
  const orderFilters = and(
    searchQuery
      ? or(
          ilike(orders.orderNumber, `%${searchQuery}%`),
          ilike(orders.projectName, `%${searchQuery}%`),
        )
      : undefined,
    status ? eq(orders.status, status) : undefined,
  );
  const orderRows = await db
    .select({
      order: orders,
      creator: {
        id: users.id,
        name: users.name,
      },
    })
    .from(orders)
    .innerJoin(users, eq(orders.createdByUserId, users.id))
    .where(orderFilters)
    .orderBy(desc(orders.id))
    .limit(limit)
    .offset(offset);

  const [countRow] = await db
    .select({
      totalCount: count(),
    })
    .from(orders)
    .where(orderFilters);

  const mappedOrders = orderRows.map((row) => ({
    id: String(row.order.id),
    orderNumber: row.order.orderNumber,
    projectName: row.order.projectName,
    productionNotes: row.order.productionNotes,
    deadline: row.order.deadline.toISOString(),
    status: row.order.status,
    createdBy: {
      id: String(row.creator.id),
      name: row.creator.name,
    },
    updatedAt: row.order.updatedAt.toISOString(),
    items: itemRows
      .filter((item) => item.orderId === row.order.id)
      .map((item) => ({
        id: String(item.id),
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        materialType: item.materialType,
        thicknessMm: item.thicknessMm,
      })),
    statusHistory: [],
  }));
  return {
    orders: mappedOrders,
    totalCount: countRow.totalCount,
  };
}

export async function getOrderById(id: string): Promise<OrderDetails | null> {
  const orderId = Number(id);

  if (!Number.isInteger(orderId)) {
    return null;
  }

  const [orderRow] = await db
    .select({
      order: orders,
      creator: {
        id: users.id,
        name: users.name,
      },
    })
    .from(orders)
    .innerJoin(users, eq(orders.createdByUserId, users.id))
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!orderRow) {
    return null;
  }

  const { order, creator } = orderRow;

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id))
    .orderBy(orderItems.id);

  const attachments = await db
    .select({
      id: orderAttachments.id,
      originalFilename: orderAttachments.originalFilename,
      sizeBytes: orderAttachments.sizeBytes,
    })
    .from(orderAttachments)
    .where(eq(orderAttachments.orderId, order.id))
    .orderBy(orderAttachments.id);

  const history = await db
    .select({
      id: orderStatusHistory.id,
      fromStatus: orderStatusHistory.fromStatus,
      toStatus: orderStatusHistory.toStatus,
      changedAt: orderStatusHistory.changedAt,
      changedByName: users.name,
    })
    .from(orderStatusHistory)
    .innerJoin(users, eq(orderStatusHistory.changedByUserId, users.id))
    .where(eq(orderStatusHistory.orderId, order.id))
    .orderBy(desc(orderStatusHistory.changedAt), desc(orderStatusHistory.id));

  return {
    id: String(order.id),
    orderNumber: order.orderNumber,
    projectName: order.projectName,
    productionNotes: order.productionNotes,
    deadline: order.deadline.toISOString(),
    status: order.status,
    createdBy: {
      id: String(creator.id),
      name: creator.name,
    },
    updatedAt: order.updatedAt.toISOString(),
    items: items.map((item) => ({
      id: String(item.id),
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      materialType: item.materialType,
      thicknessMm: item.thicknessMm,
    })),
    attachments: attachments.map((attachment) => ({
      id: String(attachment.id),
      originalFilename: attachment.originalFilename,
      sizeBytes: attachment.sizeBytes,
    })),
    statusHistory: history.map((entry) => ({
      id: String(entry.id),
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      changedAt: entry.changedAt.toISOString(),
      changedByName: entry.changedByName,
    })),
  };
}

export async function getOrderAttachment(
  orderId: number,
  attachmentId: number,
): Promise<{
  originalFilename: string;
  storageKey: string;
} | null> {
  const [attachment] = await db
    .select({
      originalFilename: orderAttachments.originalFilename,
      storageKey: orderAttachments.storageKey,
    })
    .from(orderAttachments)
    .where(
      and(
        eq(orderAttachments.orderId, orderId),
        eq(orderAttachments.id, attachmentId),
      ),
    );

  return attachment ?? null;
}
