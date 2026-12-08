"use server";

import { head } from "@vercel/blob";
import { eq, sql } from "drizzle-orm";
import type { OrderDraft, OrderAttachmentDraft } from "@/types/order";
import {
  POSTGRES_INTEGER_MAX,
  MAX_ORDER_ATTACHMENT_BYTES,
} from "@/lib/order-constants";
import {
  isMaterialType,
  isThicknessOption,
  isUnitType,
} from "@/lib/order-options";
import { db } from "@/db/client";
import {
  orderItems,
  orderNumberCounters,
  orders,
  orderAttachments,
} from "@/db/schema";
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

  const attachments = draftOrder.attachments ?? [];

  if (!Array.isArray(attachments)) {
    return {
      success: false,
      error: "Invalid order attachments.",
    };
  }

  const allowedPrefix = `order-attachments/drafts/${currentUser.id}/`;

  let totalAttachmentBytes = 0;

  const verifiedAttachments: (OrderAttachmentDraft & { sizeBytes: number })[] =
    [];

  for (const attachment of attachments) {
    const originalFilename = attachment?.originalFilename;
    const storageKey = attachment?.storageKey;

    if (
      typeof originalFilename !== "string" ||
      originalFilename.trim() === "" ||
      typeof storageKey !== "string" ||
      storageKey.trim() === ""
    ) {
      return {
        success: false,
        error: "Each attachment must have a filename and storage key.",
      };
    }

    if (!storageKey.startsWith(allowedPrefix)) {
      return {
        success: false,
        error: "This attachment does not belong to your order draft.",
      };
    }

    try {
      const metadata = await head(storageKey);
      totalAttachmentBytes += metadata.size;

      verifiedAttachments.push({
        originalFilename,
        storageKey,
        sizeBytes: metadata.size,
      });
    } catch {
      return {
        success: false,
        error: "Could not verify an order attachment.",
      };
    }

    if (totalAttachmentBytes > MAX_ORDER_ATTACHMENT_BYTES) {
      return {
        success: false,
        error: "Attachments cannot exceed 500 MB in total.",
      };
    }
  }

  if (draftOrder.items.length === 0 && verifiedAttachments.length === 0) {
    return {
      success: false,
      error: "Add at least one order item or attachment.",
    };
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

    if (draftOrder.items.length > 0) {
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
    }

    if (verifiedAttachments.length > 0) {
      await tx.insert(orderAttachments).values(
        verifiedAttachments.map((attachment) => ({
          orderId: order.id,
          originalFilename: attachment.originalFilename,
          storageKey: attachment.storageKey,
          sizeBytes: attachment.sizeBytes,
        })),
      );
    }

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
