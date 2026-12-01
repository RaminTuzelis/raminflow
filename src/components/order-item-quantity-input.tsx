"use client";

import type { Dispatch, SetStateAction } from "react";
import { MinusIcon, PlusIcon } from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { POSTGRES_INTEGER_MAX } from "@/lib/order-constants";

type OrderItemQuantityInputProps = {
  id: string;
  quantity: number;
  setQuantity: Dispatch<SetStateAction<number>>;
};

export function OrderItemQuantityInput({
  id,
  quantity,
  setQuantity,
}: OrderItemQuantityInputProps) {
  return (
    <InputGroup className="has-disabled:bg-transparent has-disabled:opacity-100 dark:has-disabled:bg-input/30">
      <InputGroupAddon>
        <InputGroupButton
          size="icon-xs"
          aria-label="Decrease quantity"
          disabled={quantity <= 1}
          onClick={() => setQuantity((current) => Math.max(1, current - 1))}
        >
          <MinusIcon aria-hidden="true" />
        </InputGroupButton>
      </InputGroupAddon>
      <InputGroupInput
        id={id}
        name="quantity"
        type="number"
        min={1}
        max={POSTGRES_INTEGER_MAX}
        step={1}
        required
        value={quantity}
        onChange={(event) => {
          const nextQuantity = event.currentTarget.valueAsNumber;
          if (!Number.isNaN(nextQuantity)) {
            setQuantity(Math.max(1, nextQuantity));
          }
        }}
        className="text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          aria-label="Increase quantity"
          disabled={quantity >= POSTGRES_INTEGER_MAX}
          onClick={() =>
            setQuantity((current) =>
              Math.min(POSTGRES_INTEGER_MAX, current + 1),
            )
          }
        >
          <PlusIcon aria-hidden="true" />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}
