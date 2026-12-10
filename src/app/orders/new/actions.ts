"use server";

import { head } from "@vercel/blob";
import { eq, sql } from "drizzle-orm";
import type { OrderAttachmentDraft } from "@/types/order";
import { orderAttachmentDraftPrefix } from "@/lib/order-attachment-path";
import { MAX_ORDER_ATTACHMENT_BYTES } from "@/lib/order-constants";
import { validateOrderDraft } from "@/lib/order-draft-validation";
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
  input: unknown,
): Promise<CreateOrderDraftResult> {
  const validation = validateOrderDraft(input);
  if (!validation.success) return validation;

  const { draft, deadline } = validation;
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

  const allowedPrefix = orderAttachmentDraftPrefix(currentUser.id);
  if (
    draft.attachments.some(
      ({ storageKey }) => !storageKey.startsWith(allowedPrefix),
    )
  ) {
    return {
      success: false,
      error: "This attachment does not belong to your order draft.",
    };
  }

  let totalAttachmentBytes = 0;
  const verifiedAttachments: (OrderAttachmentDraft & { sizeBytes: number })[] =
    [];

  for (const attachment of draft.attachments) {
    try {
      const metadata = await head(attachment.storageKey);
      if (
        metadata.pathname !== attachment.storageKey ||
        !Number.isSafeInteger(metadata.size) ||
        metadata.size < 0
      ) {
        return {
          success: false,
          error: "Could not verify an order attachment.",
        };
      }

      totalAttachmentBytes += metadata.size;
      if (totalAttachmentBytes > MAX_ORDER_ATTACHMENT_BYTES) {
        return {
          success: false,
          error: "Attachments cannot exceed 500 MB in total.",
        };
      }

      verifiedAttachments.push({ ...attachment, sizeBytes: metadata.size });
    } catch {
      return { success: false, error: "Could not verify an order attachment." };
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
        projectName: draft.projectName,
        productionNotes: draft.productionNotes,
        deadline,
      })
      .returning({
        id: orders.id,
        orderNumber: orders.orderNumber,
      });

    if (!order) {
      throw new Error("Could not create order.");
    }

    if (draft.items.length > 0) {
      await tx.insert(orderItems).values(
        draft.items.map((item) => ({
          orderId: order.id,
          name: item.name,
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
