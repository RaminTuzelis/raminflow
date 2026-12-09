import { useState, type SubmitEvent } from "react";
import { PencilIcon, Trash2Icon } from "lucide-react";
import { OrderItemQuantityInput } from "@/components/order-item-quantity-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { POSTGRES_INTEGER_MAX } from "@/lib/order-constants";
import { unitLabels, unitOptionLabels } from "@/lib/order-display";
import {
  isMaterialType,
  isThicknessOption,
  isUnitType,
  materialOptions,
  thicknessOptions,
  unitOptions,
} from "@/lib/order-options";
import type { OrderItemDraft } from "@/types/order";

const unitItems = unitOptions.map((unit) => ({
  value: unit,
  label: unitOptionLabels[unit],
}));

const materialItems = materialOptions.map((material) => ({
  value: material,
  label: material,
}));

const thicknessItems = thicknessOptions.map((thickness) => ({
  value: String(thickness),
  label: `${thickness} mm`,
}));

export type DraftListItem = OrderItemDraft & {
  clientId: string;
};

type AddedOrderItemRowProps = {
  item: DraftListItem;
  index: number;
  onRemove: (clientId: string) => void;
  onUpdate: (clientId: string, updatedItem: OrderItemDraft) => void;
  disabled: boolean;
};

function AddedOrderItemRow({
  item,
  index,
  onRemove,
  onUpdate,
  disabled,
}: AddedOrderItemRowProps) {
  const [nameError, setNameError] = useState("");
  const [detailsError, setDetailsError] = useState("");
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editQuantity, setEditQuantity] = useState(item.quantity);
  const [editValues, setEditValues] = useState(item);
  const fieldId = `draft-item-${item.clientId}`;

  function handleEditSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    const name = editValues.name.trim();
    if (!name) {
      setNameError("Item name is required.");
      return;
    }

    if (
      !Number.isInteger(editQuantity) ||
      editQuantity < 1 ||
      editQuantity > POSTGRES_INTEGER_MAX
    ) {
      setDetailsError("Enter a valid whole number for quantity.");
      return;
    }

    const { unit, materialType, thicknessMm } = editValues;
    if (
      !isUnitType(unit) ||
      !isMaterialType(materialType) ||
      !isThicknessOption(thicknessMm)
    ) {
      setDetailsError("Select a valid unit, material and thickness.");
      return;
    }

    onUpdate(item.clientId, {
      name,
      quantity: editQuantity,
      unit,
      materialType,
      thicknessMm,
    });
    setIsEditOpen(false);
  }
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 py-3 md:grid-cols-[auto_minmax(0,1fr)_5rem_4rem_4rem_auto] md:gap-x-4">
      <span className="text-sm tabular-nums text-muted-foreground">
        {index + 1}.
      </span>
      <h3 className="truncate font-medium text-foreground">{item.name}</h3>

      <div className="col-start-2 flex flex-wrap gap-x-4 text-sm text-muted-foreground md:contents">
        <span className="whitespace-nowrap">
          {item.quantity} {unitLabels[item.unit]}
        </span>

        <span className="whitespace-nowrap">{item.materialType}</span>

        <span className="whitespace-nowrap">{item.thicknessMm} mm</span>
      </div>
      <div className="col-span-2 flex justify-end gap-2 md:col-span-1">
        <Dialog
          open={isEditOpen}
          onOpenChange={(open) => {
            setIsEditOpen(open);
            if (open) {
              setNameError("");
              setDetailsError("");
              setEditQuantity(item.quantity);
              setEditValues(item);
            }
          }}
        >
          <DialogTrigger
            render={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={disabled}
              />
            }
          >
            <PencilIcon aria-hidden="true" data-icon="inline-start" />
            Edit
          </DialogTrigger>
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md sm:p-5">
            <DialogHeader>
              <DialogTitle>Edit item</DialogTitle>
            </DialogHeader>

            <form
              onSubmit={handleEditSubmit}
              onChange={() => setDetailsError("")}
              className="space-y-4"
            >
              <Field>
                <FieldLabel htmlFor={`${fieldId}-name`}>Item name</FieldLabel>
                <Input
                  id={`${fieldId}-name`}
                  onChange={(event) => {
                    const name = event.currentTarget.value;
                    setEditValues((current) => ({ ...current, name }));
                    setNameError("");
                  }}
                  name="itemName"
                  value={editValues.name}
                  aria-invalid={Boolean(nameError)}
                  aria-describedby={
                    nameError ? `${fieldId}-name-error` : undefined
                  }
                  required
                />
                {nameError && (
                  <FieldError id={`${fieldId}-name-error`}>
                    {nameError}
                  </FieldError>
                )}
              </Field>
              <div className="grid gap-4 min-[420px]:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor={`${fieldId}-quantity`}>
                    Quantity
                  </FieldLabel>
                  <OrderItemQuantityInput
                    id={`${fieldId}-quantity`}
                    quantity={editQuantity}
                    setQuantity={setEditQuantity}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${fieldId}-unit`}>Unit</FieldLabel>
                  <Select
                    items={unitItems}
                    name="unit"
                    value={editValues.unit}
                    onValueChange={(unit) => {
                      if (unit !== null) {
                        setEditValues((current) => ({ ...current, unit }));
                      }
                    }}
                    required
                  >
                    <SelectTrigger id={`${fieldId}-unit`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {unitItems.map(({ value, label }) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${fieldId}-material`}>
                    Material
                  </FieldLabel>
                  <Select
                    items={materialItems}
                    name="materialType"
                    value={editValues.materialType}
                    onValueChange={(materialType) => {
                      if (materialType !== null) {
                        setEditValues((current) => ({
                          ...current,
                          materialType,
                        }));
                      }
                    }}
                    required
                  >
                    <SelectTrigger
                      id={`${fieldId}-material`}
                      className="w-full"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {materialItems.map(({ value, label }) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${fieldId}-thickness`}>
                    Thickness
                  </FieldLabel>
                  <Select
                    items={thicknessItems}
                    name="thicknessMm"
                    value={String(editValues.thicknessMm)}
                    onValueChange={(thickness) => {
                      if (thickness !== null) {
                        setEditValues((current) => ({
                          ...current,
                          thicknessMm: Number(thickness),
                        }));
                      }
                    }}
                    required
                  >
                    <SelectTrigger
                      id={`${fieldId}-thickness`}
                      className="w-full"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {thicknessItems.map(({ value, label }) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              {detailsError && <FieldError>{detailsError}</FieldError>}
              <DialogFooter className="sm:-mx-5 sm:-mb-5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsEditOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit">Save</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
        <Button
          type="button"
          disabled={disabled}
          variant="destructive"
          size="sm"
          onClick={() => onRemove(item.clientId)}
          className="col-span-2 mt-2 md:col-span-1 md:mt-0 md:w-auto"
        >
          <Trash2Icon aria-hidden="true" data-icon="inline-start" />
          Remove
        </Button>
      </div>
    </li>
  );
}

type AddedOrderItemsSectionProps = {
  items: DraftListItem[];
  onRemove: (clientId: string) => void;
  onUpdate: (clientId: string, updatedItem: OrderItemDraft) => void;
  disabled: boolean;
};

export function AddedOrderItemsSection({
  items,
  onRemove,
  onUpdate,
  disabled,
}: AddedOrderItemsSectionProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="added-items-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2
          id="added-items-heading"
          className="text-lg font-semibold text-foreground"
        >
          Added items
        </h2>

        <Badge variant="secondary">
          {items.length} item{items.length === 1 ? "" : "s"}
        </Badge>
      </div>
      <ul
        aria-labelledby="added-items-heading"
        tabIndex={0}
        className="themed-scrollbar max-h-[min(60dvh,30rem)] divide-y divide-border overflow-x-hidden overflow-y-auto rounded-lg border border-border focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {items.map((item, index) => (
          <AddedOrderItemRow
            disabled={disabled}
            key={item.clientId}
            item={item}
            index={index}
            onRemove={onRemove}
            onUpdate={onUpdate}
          />
        ))}
      </ul>
    </section>
  );
}
