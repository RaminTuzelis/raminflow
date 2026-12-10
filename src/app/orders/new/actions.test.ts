import { head } from "@vercel/blob";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { getCurrentUser } from "@/lib/current-user";
import { MAX_ORDER_ATTACHMENT_BYTES } from "@/lib/order-constants";
import type { OrderDraft } from "@/types/order";
import { createOrderDraft } from "./actions";

vi.mock("@/db/client", () => ({ db: { transaction: vi.fn() } }));
vi.mock("@/lib/current-user", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@vercel/blob", () => ({ head: vi.fn() }));

const pathname =
  "order-attachments/drafts/7/df861cb9-7666-4efb-8615-8af59b693151";
const attachment = { storageKey: pathname, originalFilename: "sample.pdf" };
const validDraft: OrderDraft = {
  projectName: "Test draft",
  productionNotes: "",
  deadline: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
  items: [
    {
      name: "Sample part",
      quantity: 1,
      unit: "PCS",
      materialType: "PP",
      thicknessMm: 5,
    },
  ],
  attachments: [attachment],
};

const user = {
  id: 7,
  role: "PRODUCTION_MANAGER",
} as NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

describe("order draft validation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getCurrentUser).mockResolvedValue(user);
  });

  it.each([
    { label: "a missing draft", input: null },
    {
      label: "a non-text project name",
      input: { ...validDraft, projectName: 14 },
    },
    {
      label: "oversized notes",
      input: { ...validDraft, productionNotes: "a".repeat(10_001) },
    },
    {
      label: "a non-existent calendar date",
      input: { ...validDraft, deadline: "2099-02-29" },
    },
    { label: "a malformed item", input: { ...validDraft, items: [null] } },
    {
      label: "a quantity outside PostgreSQL integer range",
      input: {
        ...validDraft,
        items: [{ ...validDraft.items[0], quantity: 2_147_483_648 }],
      },
    },
    {
      label: "too many items",
      input: { ...validDraft, items: Array(1_001).fill(validDraft.items[0]) },
    },
    {
      label: "too many attachments",
      input: {
        ...validDraft,
        attachments: Array.from({ length: 21 }, () => ({
          ...attachment,
          storageKey: `order-attachments/drafts/7/${crypto.randomUUID()}`,
        })),
      },
    },
    {
      label: "a malformed attachment after a valid one",
      input: {
        ...validDraft,
        attachments: [
          attachment,
          { ...attachment, storageKey: `${pathname}.pdf` },
        ],
      },
    },
    {
      label: "a duplicated attachment",
      input: { ...validDraft, attachments: [attachment, attachment] },
    },
  ])("rejects $label before DB or Blob access", async ({ input }) => {
    expect(await createOrderDraft(input)).toMatchObject({ success: false });
    expect(getCurrentUser).not.toHaveBeenCalled();
    expect(head).not.toHaveBeenCalled();
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("checks ownership of all attachments before looking up any Blob metadata", async () => {
    const result = await createOrderDraft({
      ...validDraft,
      attachments: [
        attachment,
        { ...attachment, storageKey: pathname.replace("/7/", "/8/") },
      ],
    });
    expect(result).toMatchObject({
      success: false,
      error: expect.stringContaining("does not belong"),
    });
    expect(head).not.toHaveBeenCalled();
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: "a different pathname",
      returnedPath: `${pathname}.pdf`,
      size: 37,
    },
    { label: "an invalid size", returnedPath: pathname, size: -1 },
    {
      label: "an oversized object",
      returnedPath: pathname,
      size: MAX_ORDER_ATTACHMENT_BYTES + 1,
    },
  ])(
    "stops before the order transaction when Blob reports $label",
    async ({ returnedPath, size }) => {
      vi.mocked(head).mockResolvedValueOnce({
        url: `https://example.test/${returnedPath}`,
        downloadUrl: `https://example.test/${returnedPath}`,
        pathname: returnedPath,
        size,
        contentType: "application/pdf",
        contentDisposition: "attachment",
        cacheControl: "private",
        uploadedAt: new Date(),
        etag: "synthetic-etag",
      });

      expect(await createOrderDraft(validDraft)).toMatchObject({
        success: false,
      });
      expect(head).toHaveBeenCalledWith(pathname);
      expect(db.transaction).not.toHaveBeenCalled();
    },
  );
});
