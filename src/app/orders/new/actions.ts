"use server";

import { eq, sql } from "drizzle-orm";
import type { OrderDraft } from "@/types/order";
import { POSTGRES_INTEGER_MAX } from "@/lib/order-constants";
import {
  isMaterialType,
  isThicknessOption,
  isUnitType,
} from "@/lib/order-options";
import { db } from "@/db/client";
import { orderItems, orderNumberCounters, orders } from "@/db/schema";
import { formatOrderNumber } from "@/lib/order-number";
import { getCurrentUser } from "@/lib/current-user";
import { canCreateOrder } from "@/lib/permissions";

type CreateOrderDraftResult =
  | {
      success: true;
      order: {
        id: string;
        orderNumber: string;
      };
    }
  | {
      success: false;
      error: string;
    };

export async function createOrderDraft(
  draftOrder: OrderDraft,
): Promise<CreateOrderDraftResult> {
  const currentUser = await getCurrentUser();

  if (!currentUser) {
    return {
      success: false,
      error: "You must be signed in to create an order.",
    };
  }

  if (!canCreateOrder(currentUser.role)) {
    return {
      success: false,
      error: "You are not allowed to create orders.",
    };
  }

  if (!draftOrder.projectName.trim()) {
    return {
      success: false,
      error: "Project name is required.",
    };
  }

  if (!draftOrder.deadline) {
    return {
      success: false,
      error: "Deadline is required.",
    };
  }

  const deadlineDate = new Date(draftOrder.deadline);
  if (
    Number.isNaN(deadlineDate.getTime()) ||
    deadlineDate.toISOString().slice(0, 10) !== draftOrder.deadline
  ) {
    return {
      success: false,
      error: "Enter a valid deadline.",
    };
  }

  const today = new Date().toISOString().slice(0, 10);

  if (draftOrder.deadline < today) {
    return {
      success: false,
      error: "Deadline cannot be in the past.",
    };
  }

  if (draftOrder.items.length === 0) {
    return {
      success: false,
      error: "At least one order item is required.",
    };
  }

  for (const item of draftOrder.items) {
    if (!item.name.trim()) {
      return {
        success: false,
        error: "Each order item must have a name.",
      };
    }

    if (
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > POSTGRES_INTEGER_MAX
    ) {
      return {
        success: false,
        error: "Quantity must be a positive whole number.",
      };
    }

    if (!isUnitType(item.unit)) {
      return {
        success: false,
        error: "Each order item must have a valid unit.",
      };
    }

    if (!isMaterialType(item.materialType)) {
      return {
        success: false,
        error: "Each order item must have a valid material.",
      };
    }

    if (!isThicknessOption(item.thicknessMm)) {
      return {
        success: false,
        error: "Each order item must have a valid thickness.",
      };
    }
  }

  const createdOrder = await db.transaction(async (tx) => {
    const year = new Date().getFullYear();

    await tx
      .insert(orderNumberCounters)
      .values({
        year,
        nextNumber: 1,
      })
      .onConflictDoNothing();

    const [counter] = await tx
      .update(orderNumberCounters)
      .set({
        nextNumber: sql`${orderNumberCounters.nextNumber} + 1`,
      })
      .where(eq(orderNumberCounters.year, year))
      .returning({
        nextNumber: orderNumberCounters.nextNumber,
      });

    if (!counter) {
      throw new Error("Could not reserve order number.");
    }

    const sequenceNumber = counter.nextNumber - 1;
    const orderNumber = formatOrderNumber(year, sequenceNumber);

    const [order] = await tx
      .insert(orders)
      .values({
        orderNumber,
        createdByUserId: currentUser.id,
        projectName: draftOrder.projectName.trim(),
        productionNotes: draftOrder.productionNotes.trim(),
        deadline: new Date(draftOrder.deadline),
      })
      .returning({
        id: orders.id,
        orderNumber: orders.orderNumber,
      });

    if (!order) {
      throw new Error("Could not create order.");
    }

    await tx.insert(orderItems).values(
      draftOrder.items.map((item) => ({
        orderId: order.id,
        name: item.name.trim(),
        quantity: item.quantity,
        unit: item.unit,
        materialType: item.materialType,
        thicknessMm: item.thicknessMm,
      })),
    );

    return order;
  });

  return {
    success: true,
    order: {
      id: String(createdOrder.id),
      orderNumber: createdOrder.orderNumber,
    },
  };
}
