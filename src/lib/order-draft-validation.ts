import { isOrderAttachmentDraftPath } from "@/lib/order-attachment-path";
import { POSTGRES_INTEGER_MAX } from "@/lib/order-constants";
import {
  isMaterialType,
  isThicknessOption,
  isUnitType,
} from "@/lib/order-options";
import type { OrderDraft } from "@/types/order";

const maxItems = 1_000;
const maxAttachments = 20;
const maxNameLength = 200;
const maxNotesLength = 10_000;
const maxFilenameLength = 255;

type ValidationResult =
  | { success: true; draft: OrderDraft; deadline: Date }
  | { success: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBoundedText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.length <= maxLength &&
    !value.includes("\0")
  );
}

export function validateOrderDraft(input: unknown): ValidationResult {
  if (!isRecord(input)) {
    return { success: false, error: "Invalid order draft." };
  }

  const { projectName, productionNotes, deadline, items } = input;
  const attachments = input.attachments === undefined ? [] : input.attachments;

  if (!isBoundedText(projectName, maxNameLength) || !projectName.trim()) {
    return {
      success: false,
      error: `Enter a project name of at most ${maxNameLength} characters.`,
    };
  }

  if (!isBoundedText(productionNotes, maxNotesLength)) {
    return {
      success: false,
      error: `Production notes must be text of at most ${maxNotesLength} characters.`,
    };
  }

  if (typeof deadline !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
    return { success: false, error: "Enter a valid deadline." };
  }

  const deadlineDate = new Date(deadline);
  if (
    Number.isNaN(deadlineDate.getTime()) ||
    deadlineDate.toISOString().slice(0, 10) !== deadline
  ) {
    return { success: false, error: "Enter a valid deadline." };
  }

  if (deadline < new Date().toISOString().slice(0, 10)) {
    return { success: false, error: "Deadline cannot be in the past." };
  }

  if (!Array.isArray(items) || items.length > maxItems) {
    return {
      success: false,
      error: `An order can have at most ${maxItems} items.`,
    };
  }

  if (!Array.isArray(attachments) || attachments.length > maxAttachments) {
    return {
      success: false,
      error: `An order can have at most ${maxAttachments} attachments.`,
    };
  }

  if (items.length === 0 && attachments.length === 0) {
    return {
      success: false,
      error: "Add at least one order item or attachment.",
    };
  }

  const draft: OrderDraft = {
    projectName: projectName.trim(),
    productionNotes: productionNotes.trim(),
    deadline,
    items: [],
    attachments: [],
  };

  for (const item of items as unknown[]) {
    if (
      !isRecord(item) ||
      !isBoundedText(item.name, maxNameLength) ||
      !item.name.trim()
    ) {
      return {
        success: false,
        error: `Each order item must have a name of at most ${maxNameLength} characters.`,
      };
    }

    const { name, quantity, unit, materialType, thicknessMm } = item;
    if (
      typeof quantity !== "number" ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > POSTGRES_INTEGER_MAX
    ) {
      return {
        success: false,
        error: "Quantity must be a positive whole number.",
      };
    }

    if (typeof unit !== "string" || !isUnitType(unit)) {
      return {
        success: false,
        error: "Each order item must have a valid unit.",
      };
    }

    if (typeof materialType !== "string" || !isMaterialType(materialType)) {
      return {
        success: false,
        error: "Each order item must have a valid material.",
      };
    }

    if (typeof thicknessMm !== "number" || !isThicknessOption(thicknessMm)) {
      return {
        success: false,
        error: "Each order item must have a valid thickness.",
      };
    }

    draft.items.push({
      name: name.trim(),
      quantity,
      unit,
      materialType,
      thicknessMm,
    });
  }

  const storageKeys = new Set<string>();
  for (const attachment of attachments as unknown[]) {
    if (!isRecord(attachment)) {
      return { success: false, error: "Invalid order attachment." };
    }

    const { originalFilename, storageKey } = attachment;
    if (
      !isBoundedText(originalFilename, maxFilenameLength) ||
      !originalFilename.trim()
    ) {
      return {
        success: false,
        error: `Each attachment must have a filename of at most ${maxFilenameLength} characters.`,
      };
    }

    if (
      typeof storageKey !== "string" ||
      !isOrderAttachmentDraftPath(storageKey)
    ) {
      return { success: false, error: "Invalid attachment path." };
    }

    if (storageKeys.has(storageKey)) {
      return { success: false, error: "An attachment cannot be added twice." };
    }

    storageKeys.add(storageKey);
    draft.attachments.push({ originalFilename, storageKey });
  }

  return { success: true, draft, deadline: deadlineDate };
}
