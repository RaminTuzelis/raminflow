"use client";

import { upload } from "@vercel/blob/client";
import { Progress } from "@base-ui/react/progress";
import type { SubmitEvent } from "react";
import { useRef, useState } from "react";
import Link from "next/link";
import { createOrderDraft } from "@/app/orders/new/actions";
import type {
  OrderDraft,
  OrderItemDraft,
  MaterialType,
  UnitType,
  OrderAttachmentDraft,
} from "@/types/order";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldError,
} from "@/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  PlusIcon,
  ArrowRightIcon,
  FileSpreadsheetIcon,
  FileIcon,
  PaperclipIcon,
  LoaderCircleIcon,
  TriangleAlertIcon,
  Trash2Icon,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AddOrderItemForm } from "@/components/add-order-item-form";
import {
  AddedOrderItemsSection,
  type DraftListItem,
} from "@/components/added-order-items-section";
import { OrderImportPreview } from "@/components/order-import-preview";
import { MAX_ORDER_ATTACHMENT_BYTES } from "@/lib/order-constants";
import {
  IMPORT_NAME_REQUIRED,
  IMPORT_QUANTITY_INVALID,
  parseImportQuantity,
} from "@/lib/order-import";
import {
  isSupportedOrderWorkbook,
  readOrderWorkbook,
  UnsupportedOrderWorkbookError,
} from "@/lib/read-order-workbook";
import { isThicknessOption } from "@/lib/order-options";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const MAX_IMPORT_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const MULTIPART_UPLOAD_THRESHOLD_BYTES = 5 * 1024 * 1024;
const attachmentSizeFormatter = new Intl.NumberFormat("en", {
  maximumFractionDigits: 2,
});

type AttachmentUpload =
  | { status: "uploading"; percentage: number }
  | { status: "uploaded"; attachment: OrderAttachmentDraft }
  | { status: "failed" };

function formatAttachmentSize(bytes: number) {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) {
    return `${attachmentSizeFormatter.format(bytes / 1_000)} KB`;
  }
  return `${attachmentSizeFormatter.format(bytes / 1_000_000)} MB`;
}

export function CreateOrderForm({ userId }: { userId: number }) {
  const [items, setItems] = useState<DraftListItem[]>([]);
  const [attachmentFiles, setAttachmentFiles] = useState<File[]>([]);
  const [attachmentError, setAttachmentError] = useState("");
  const [attachmentUploads, setAttachmentUploads] = useState(
    () => new Map<File, AttachmentUpload>(),
  );
  const [formError, setFormError] = useState("");
  const [importError, setImportError] = useState("");
  const [isReadingWorkbook, setIsReadingWorkbook] = useState(false);
  const [importFileName, setImportFileName] = useState("");
  const [importRows, setImportRows] =
    useState<Awaited<ReturnType<typeof readOrderWorkbook>>>(undefined);
  const [defaultMaterial, setDefaultMaterial] = useState<MaterialType | null>(
    null,
  );
  const [defaultThicknessMm, setDefaultThicknessMm] = useState<number | null>(
    null,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isImportConfirmationOpen, setIsImportConfirmationOpen] =
    useState(false);
  const [lastCreatedOrder, setLastCreatedOrder] = useState<{
    id: string;
    orderNumber: string;
  } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const reviewImportButtonRef = useRef<HTMLButtonElement>(null);
  const [itemFormResetKey, setItemFormResetKey] = useState(0);
  const todayDateInputValue = new Date().toISOString().slice(0, 10);
  const importFileRef = useRef<HTMLInputElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const saveInProgress = useRef(false);

  function handleImportThicknessChange(
    rowNumber: number,
    thicknessMm: number | null,
  ) {
    if (thicknessMm === null || !isThicknessOption(thicknessMm)) {
      return;
    }

    setImportRows((currentRows) =>
      currentRows?.map((row) => {
        if (row.rowNumber === rowNumber) {
          const errors = row.errors.filter(
            (error) => error.field !== "thicknessMm",
          );

          return { ...row, thicknessMm, errors };
        }
        return row;
      }),
    );
  }

  function handleImportMaterialChange(
    rowNumber: number,
    materialType: MaterialType | null,
  ) {
    if (materialType === null) {
      return;
    }

    setImportRows((currentRows) =>
      currentRows?.map((row) => {
        if (row.rowNumber === rowNumber) {
          const errors = row.errors.filter(
            (error) => error.field !== "materialType",
          );

          return { ...row, materialType, errors };
        }

        return row;
      }),
    );
  }

  function handleImportUnitChange(rowNumber: number, unit: UnitType | null) {
    if (unit === null) {
      return;
    }

    setImportRows((currentRows) =>
      currentRows?.map((row) => {
        if (row.rowNumber !== rowNumber) {
          return row;
        }

        const errors = row.errors.filter((error) => error.field !== "unit");
        return { ...row, unit, errors };
      }),
    );
  }

  function handleImportNameChange(rowNumber: number, name: string) {
    setImportRows((currentRows) =>
      currentRows?.map((row) => {
        if (row.rowNumber !== rowNumber) {
          return row;
        }

        const errors = row.errors.filter((error) => error.field !== "name");
        if (name.trim() === "") {
          errors.push({
            rowNumber,
            field: "name",
            message: IMPORT_NAME_REQUIRED,
          });
        }

        return { ...row, name, errors };
      }),
    );
  }

  function handleImportQuantityChange(rowNumber: number, quantityText: string) {
    const quantity = parseImportQuantity(quantityText);

    setImportRows((currentRows) =>
      currentRows?.map((row) => {
        if (row.rowNumber !== rowNumber) {
          return row;
        }

        const errors = row.errors.filter((error) => error.field !== "quantity");
        if (quantity === undefined) {
          errors.push({
            rowNumber,
            field: "quantity",
            message: IMPORT_QUANTITY_INVALID,
          });
        }

        return { ...row, quantityText, quantity, errors };
      }),
    );
  }

  function handleAddItem(item: OrderItemDraft) {
    const newItem: DraftListItem = {
      ...item,
      clientId: crypto.randomUUID(),
    };

    setItems((currentItems) => [...currentItems, newItem]);
    setLastCreatedOrder(null);
    setFormError("");
  }

  function clearImportPreview() {
    setImportRows(undefined);
    setImportFileName("");
    setImportError("");
    setDefaultMaterial(null);
    setDefaultThicknessMm(null);

    if (importFileRef.current) {
      importFileRef.current.value = "";
    }
  }

  function handleAddImportedItems() {
    if (readyItems.length === 0) {
      return;
    }

    const importedItems = readyItems.map((item) => ({
      ...item,
      clientId: crypto.randomUUID(),
    }));

    setItems((currentItems) => [...currentItems, ...importedItems]);
    setLastCreatedOrder(null);

    const addedCount = importedItems.length;
    const itemLabel = addedCount === 1 ? "item" : "items";
    toast.success(`${addedCount} ${itemLabel} added to the draft.`);

    if (importedItems.length === importRows?.length) {
      clearImportPreview();
      return;
    }

    setImportRows((currentRows) =>
      currentRows?.filter((row) => !readyRowNumbers.has(row.rowNumber)),
    );
  }

  function handleRemoveItem(clientId: string) {
    setItems((currentItems) =>
      currentItems.filter((item) => item.clientId !== clientId),
    );
  }

  async function uploadOrderAttachment(
    file: File,
  ): Promise<OrderAttachmentDraft> {
    const pathname = `order-attachments/drafts/${userId}/${crypto.randomUUID()}`;

    const blob = await upload(pathname, file, {
      access: "private",
      contentType: file.type || "application/octet-stream",
      handleUploadUrl: "/api/order-attachments",
      clientPayload: String(file.size),
      multipart: file.size > MULTIPART_UPLOAD_THRESHOLD_BYTES,
      onUploadProgress: ({ percentage }) => {
        setAttachmentUploads((current) => {
          const entry = current.get(file);
          if (entry?.status !== "uploading" || percentage <= entry.percentage) {
            return current;
          }

          return new Map(current).set(file, { status: "uploading", percentage });
        });
      },
    });

    return {
      originalFilename: file.name,
      storageKey: blob.pathname,
    };
  }

  function handleRemoveAttachment(fileToRemove: File) {
    setAttachmentUploads((current) => {
      if (!current.has(fileToRemove)) return current;

      const next = new Map(current);
      next.delete(fileToRemove);
      return next;
    });
    setAttachmentFiles((currentFiles) =>
      currentFiles.filter((file) => file !== fileToRemove),
    );
    setAttachmentError("");
  }

  function handleUpdateItem(clientId: string, updatedItem: OrderItemDraft) {
    setItems((currentItems) =>
      currentItems.map((item) => {
        if (item.clientId === clientId) {
          return { ...item, ...updatedItem };
        }

        return item;
      }),
    );
  }

  function handleSkipImportRow(rowNumber: number) {
    if (importRows?.length === 1 && importRows[0].rowNumber === rowNumber) {
      clearImportPreview();
      return;
    }

    setImportRows((currentRows) =>
      currentRows?.filter((row) => row.rowNumber !== rowNumber),
    );
  }

  const hasOrderContents = items.length > 0 || attachmentFiles.length > 0;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isReadingWorkbook || isSubmitting) {
      return;
    }

    if (!hasOrderContents) {
      setFormError("Add at least one order item or attachment before saving.");
      return;
    }

    if (importRows?.length) {
      setIsImportConfirmationOpen(true);
      return;
    }

    await saveOrder(event.currentTarget);
  }

  async function handleConfirmImport() {
    const form = formRef.current;

    if (!form || isSubmitting || isReadingWorkbook) {
      return;
    }
    setIsImportConfirmationOpen(false);
    await saveOrder(form);
  }

  async function saveOrder(form: HTMLFormElement) {
    if (saveInProgress.current) return;

    const formData = new FormData(form);
    const projectName = String(formData.get("projectName") ?? "");
    const productionNotes = String(formData.get("productionNotes") ?? "");
    const deadline = String(formData.get("deadline") ?? "");
    const orderItems: OrderItemDraft[] = items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      materialType: item.materialType,
      thicknessMm: item.thicknessMm,
    }));

    saveInProgress.current = true;
    setIsSubmitting(true);
    setFormError("");
    try {
      const uploadedAttachments: OrderAttachmentDraft[] = [];

      for (const file of attachmentFiles) {
        const cachedUpload = attachmentUploads.get(file);

        if (cachedUpload?.status === "uploaded") {
          uploadedAttachments.push(cachedUpload.attachment);
          continue;
        }

        setAttachmentUploads((current) =>
          new Map(current).set(file, { status: "uploading", percentage: 0 }),
        );
        try {
          const attachment = await uploadOrderAttachment(file);
          setAttachmentUploads((current) =>
            new Map(current).set(file, { status: "uploaded", attachment }),
          );
          uploadedAttachments.push(attachment);
        } catch {
          setAttachmentUploads((current) =>
            new Map(current).set(file, { status: "failed" }),
          );
          setFormError(`Could not upload ${file.name}. Please try again.`);
          return;
        }
      }

      const draftOrder: OrderDraft = {
        projectName,
        productionNotes,
        deadline,
        items: orderItems,
        attachments: uploadedAttachments,
      };
      const createdOrder = await createOrderDraft(draftOrder);

      if (!createdOrder.success) {
        setFormError(createdOrder.error);
        return;
      }
      setFormError("");
      setLastCreatedOrder(createdOrder.order);
      toast.success(`Order ${createdOrder.order.orderNumber} created.`);
      formRef.current?.reset();
      setItemFormResetKey((currentKey) => currentKey + 1);
      setItems([]);
      setAttachmentUploads(new Map());
      setAttachmentFiles([]);
      setAttachmentError("");
      clearImportPreview();
    } catch (error) {
      if (error instanceof Error) {
        setFormError(error.message);
        return;
      }

      setFormError("Could not create draft order. Please try again.");
    } finally {
      saveInProgress.current = false;
      setIsSubmitting(false);
    }
  }

  const selectedAttachmentBytes = attachmentFiles.reduce(
    (sum, file) => sum + file.size,
    0,
  );
  const remainingAttachmentBytes =
    MAX_ORDER_ATTACHMENT_BYTES - selectedAttachmentBytes;
  const uploadingAttachment = attachmentFiles.find(
    (file) => attachmentUploads.get(file)?.status === "uploading",
  );
  const remainingImportCount = importRows?.length ?? 0;
  const readyRowNumbers = new Set<number>();

  const readyItems: OrderItemDraft[] = [];

  for (const row of importRows ?? []) {
    const { name, quantity, unit } = row;
    const materialType = row.materialType ?? defaultMaterial;
    const thicknessMm = row.thicknessMm ?? defaultThicknessMm;

    if (
      row.errors.length > 0 ||
      quantity === undefined ||
      unit === undefined ||
      thicknessMm === null ||
      materialType === null
    ) {
      continue;
    }

    readyItems.push({
      name: name.trim(),
      quantity,
      unit,
      thicknessMm,
      materialType,
    });
    readyRowNumbers.add(row.rowNumber);
  }

  return (
    <div
      onChange={() => {
        setFormError("");
        setLastCreatedOrder(null);
      }}
      className="mt-8 space-y-8 rounded-lg border border-border bg-card p-4 sm:p-6"
    >
      <form id="create-order-form" ref={formRef} onSubmit={handleSubmit}>
        <FieldSet disabled={isSubmitting}>
          <FieldLegend className="mb-2 text-lg font-semibold text-foreground">
            Order details
          </FieldLegend>

          <FieldGroup className="grid gap-5 md:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="projectName">Project name</FieldLabel>
              <Input id="projectName" name="projectName" type="text" required />
            </Field>

            <Field>
              <FieldLabel htmlFor="deadline">Deadline</FieldLabel>
              <Input
                id="deadline"
                name="deadline"
                type="date"
                min={todayDateInputValue}
                className="[&::-webkit-calendar-picker-indicator]:invert"
                required
              />
            </Field>

            <Field className="md:col-span-2">
              <FieldLabel htmlFor="productionNotes">
                Production notes
              </FieldLabel>
              <Textarea
                id="productionNotes"
                name="productionNotes"
                rows={4}
                placeholder="General production information for the whole order"
              />
            </Field>
          </FieldGroup>
        </FieldSet>
      </form>
      <Field className="min-w-0 gap-0 overflow-hidden rounded-xl border border-blue-600/25 bg-card dark:border-primary/25">
        <div className="flex flex-col gap-3 bg-blue-600/5 p-4 sm:flex-row sm:items-center sm:justify-between dark:bg-primary/5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-blue-600/10 text-blue-700 dark:bg-primary/10 dark:text-primary">
              <PaperclipIcon className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1">
              <FieldLabel htmlFor="attachmentFiles">Attachments</FieldLabel>
              <p
                id="attachmentFilesHelp"
                className="text-xs text-muted-foreground tabular-nums"
              >
                {attachmentFiles.length === 0
                  ? `Up to ${formatAttachmentSize(MAX_ORDER_ATTACHMENT_BYTES)} total`
                  : `${attachmentFiles.length} ${attachmentFiles.length === 1 ? "file" : "files"} · ${formatAttachmentSize(selectedAttachmentBytes)} selected · ${formatAttachmentSize(remainingAttachmentBytes)} available`}
              </p>
              {uploadingAttachment && (
                <p
                  role="status"
                  title={uploadingAttachment.name}
                  className="truncate text-xs font-medium text-blue-700 dark:text-primary"
                >
                  Uploading {uploadingAttachment.name}
                </p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            className="border-blue-600/30 bg-blue-600/10 text-blue-700 hover:bg-blue-600/15 hover:text-blue-800 dark:border-primary/40 dark:bg-primary/10 dark:text-primary dark:hover:bg-primary/20"
            disabled={isSubmitting}
            aria-describedby="attachmentFilesHelp"
            onClick={() => attachmentInputRef.current?.click()}
          >
            Choose files
          </Button>
        </div>
        <Input
          type="file"
          id="attachmentFiles"
          multiple
          onChange={(event) => {
            const selectedFiles = Array.from(event.currentTarget.files ?? []);
            const nextFiles = [...attachmentFiles];

            for (const file of selectedFiles) {
              const alreadyAdded = nextFiles.some(
                (existing) =>
                  existing.name === file.name &&
                  existing.size === file.size &&
                  existing.lastModified === file.lastModified,
              );

              if (!alreadyAdded) {
                nextFiles.push(file);
              }
            }

            const totalBytes = nextFiles.reduce(
              (sum, file) => sum + file.size,
              0,
            );
            event.currentTarget.value = "";

            if (totalBytes > MAX_ORDER_ATTACHMENT_BYTES) {
              setAttachmentError("Attachments cannot exceed 500 MB in total.");
              return;
            }

            setAttachmentError("");
            setAttachmentFiles(nextFiles);
            setLastCreatedOrder(null);
          }}
          ref={attachmentInputRef}
          hidden
          disabled={isSubmitting}
        />
        {attachmentError && (
          <FieldError className="border-t border-border px-4 py-3">
            {attachmentError}
          </FieldError>
        )}
        {attachmentFiles.length > 0 && (
          <ul
            aria-label="Selected attachments"
            tabIndex={0}
            className="max-h-64 divide-y divide-border overflow-y-auto overscroll-y-contain border-t border-border focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:max-h-72"
          >
            {attachmentFiles.map((file) => {
              const fileUpload = attachmentUploads.get(file);

              return (
                <li
                  key={JSON.stringify([file.name, file.size, file.lastModified])}
                  className="flex items-start gap-3 px-4 py-3"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-blue-600/10 text-blue-700 dark:bg-primary/10 dark:text-primary">
                    <FileIcon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="wrap-anywhere text-sm font-medium text-blue-800 dark:text-primary">
                      {file.name}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
                      <span>{formatAttachmentSize(file.size)}</span>
                      <span role="status">
                        {fileUpload?.status === "uploaded" && (
                          <Badge variant="success">Uploaded</Badge>
                        )}
                        {fileUpload?.status === "failed" && (
                          <Badge variant="destructive">Upload failed</Badge>
                        )}
                      </span>
                      {fileUpload?.status === "uploading" && (
                        <span>
                          {fileUpload.percentage >= 100
                            ? "Finalizing…"
                            : `Uploading ${Math.floor(fileUpload.percentage)}%`}
                        </span>
                      )}
                    </div>
                    {fileUpload?.status === "uploading" && (
                      <Progress.Root
                        value={fileUpload.percentage}
                        aria-label={`Upload progress for ${file.name}`}
                        className="pt-1"
                      >
                        <Progress.Track className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <Progress.Indicator className="rounded-full bg-blue-600 motion-safe:transition-[width] dark:bg-primary" />
                        </Progress.Track>
                      </Progress.Root>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 text-destructive hover:text-destructive"
                    aria-label={`Remove ${file.name}`}
                    disabled={isSubmitting}
                    onClick={() => handleRemoveAttachment(file)}
                  >
                    <Trash2Icon aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Field>
      <Field>
        <div className="flex min-w-0 flex-col gap-4 rounded-xl border border-success/25 bg-success/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-success/10 text-success">
              <FileSpreadsheetIcon className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium text-foreground">
                Import from Excel
              </p>
              <p id="excelFileHelp" className="text-xs text-muted-foreground">
                Excel files (.xlsx or XML .xls) · Up to 5 MiB
              </p>
              <div aria-live="polite">
                {importFileName && (
                  <p className="text-sm font-medium wrap-anywhere text-success">
                    <span className="sr-only">Selected file: </span>
                    {importFileName}
                  </p>
                )}
              </div>
            </div>
          </div>
          <Button
            type="button"
            variant="success"
            aria-busy={isReadingWorkbook}
            aria-describedby="excelFileHelp"
            disabled={isReadingWorkbook || isSubmitting}
            onClick={() => importFileRef.current?.click()}
          >
            {isReadingWorkbook ? (
              <>
                <LoaderCircleIcon
                  aria-hidden="true"
                  data-icon="inline-start"
                  className="animate-spin"
                />
                Reading workbook...
              </>
            ) : (
              "Choose Excel file"
            )}
          </Button>
        </div>
        <Input
          onChange={async (event) => {
            if (isSubmitting) {
              return;
            }
            setImportError("");

            const file = event.currentTarget.files?.[0];

            if (file) {
              if (!isSupportedOrderWorkbook(file.name)) {
                return setImportError("Choose an .xlsx or .xls file.");
              }
              if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) {
                return setImportError("The file is too large.");
              }

              setIsReadingWorkbook(true);

              try {
                const rows = await readOrderWorkbook(file);
                if (rows === undefined) {
                  setImportError("The Excel file is missing required columns.");
                  return;
                }

                if (rows.length === 0) {
                  setImportError("The Excel file has no item rows.");
                  return;
                }

                setImportRows(rows);
                setImportFileName(file.name);
                setDefaultMaterial(null);
                setDefaultThicknessMm(null);
              } catch (error) {
                setImportError(
                  error instanceof UnsupportedOrderWorkbookError
                    ? error.message
                    : "Could not read the Excel file.",
                );
              } finally {
                setIsReadingWorkbook(false);
              }
            }
          }}
          id="excelFile"
          hidden
          ref={importFileRef}
          name="excelFile"
          type="file"
          accept=".xlsx,.xls"
        />
        {importError && <FieldError>{importError}</FieldError>}
        {importRows && (
          <OrderImportPreview
            disabled={isSubmitting}
            importRows={importRows}
            readyCount={readyItems.length}
            defaultMaterial={defaultMaterial}
            defaultThicknessMm={defaultThicknessMm}
            onDefaultMaterialChange={setDefaultMaterial}
            onDefaultThicknessChange={setDefaultThicknessMm}
            onNameChange={handleImportNameChange}
            onQuantityChange={handleImportQuantityChange}
            onUnitChange={handleImportUnitChange}
            onMaterialChange={handleImportMaterialChange}
            onThicknessChange={handleImportThicknessChange}
            onAppend={handleAddImportedItems}
            onSkipRow={handleSkipImportRow}
          />
        )}
      </Field>

      <AddOrderItemForm
        key={itemFormResetKey}
        onAdd={handleAddItem}
        disabled={isSubmitting}
      />
      <AddedOrderItemsSection
        items={items}
        onRemove={handleRemoveItem}
        onUpdate={handleUpdateItem}
        disabled={isSubmitting}
      />

      {formError && (
        <FieldError id="create-order-error">{formError}</FieldError>
      )}
      <div className="flex flex-col gap-4 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
        {lastCreatedOrder ? (
          <Link
            href={`/orders/${lastCreatedOrder.id}`}
            className={cn(
              buttonVariants({ variant: "success", size: "lg" }),
              "w-full sm:ml-auto sm:w-auto",
            )}
          >
            View order {lastCreatedOrder.orderNumber}
            <ArrowRightIcon aria-hidden="true" data-icon="inline-end" />
          </Link>
        ) : (
          <p className="text-sm text-muted-foreground">
            {!hasOrderContents
              ? "Add at least one order item or attachment before creating the order."
              : "Review the details before creating the order."}
          </p>
        )}

        {!lastCreatedOrder && (
          <Button
            form="create-order-form"
            type="submit"
            size="lg"
            disabled={isSubmitting || isReadingWorkbook || !hasOrderContents}
            aria-busy={isSubmitting}
            className="w-full sm:w-auto"
          >
            {isSubmitting ? (
              <>
                <LoaderCircleIcon
                  aria-hidden="true"
                  data-icon="inline-start"
                  className="animate-spin"
                />
                {uploadingAttachment ? "Uploading…" : "Saving order…"}
              </>
            ) : (
              <>
                <PlusIcon aria-hidden="true" data-icon="inline-start" />
                Create order
              </>
            )}
          </Button>
        )}
        <Dialog
          open={isImportConfirmationOpen}
          onOpenChange={setIsImportConfirmationOpen}
        >
          <DialogContent
            initialFocus={reviewImportButtonRef}
            showCloseButton={false}
          >
            <DialogHeader className="flex-row items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-warning/10 text-warning">
                <TriangleAlertIcon className="size-4" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <DialogTitle>Incomplete import</DialogTitle>
                <DialogDescription>
                  This order will save {items.length} added{" "}
                  {items.length === 1 ? "item" : "items"} and leave out{" "}
                  {remainingImportCount} Excel{" "}
                  {remainingImportCount === 1 ? "row" : "rows"}.
                </DialogDescription>
              </div>
            </DialogHeader>
            <DialogFooter>
              <Button
                ref={reviewImportButtonRef}
                type="button"
                variant="outline"
                onClick={() => setIsImportConfirmationOpen(false)}
              >
                Review rows
              </Button>
              <Button type="button" onClick={handleConfirmImport}>
                Create order
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
