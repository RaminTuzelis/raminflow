import { getCurrentUser } from "@/lib/current-user";
import { MAX_ORDER_ATTACHMENT_BYTES } from "@/lib/order-constants";
import { canCreateOrder } from "@/lib/permissions";
import { reserveSecurityBudget } from "@/lib/security-limits";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";

const uploadBudgetBytes = 2_000_000_000;
const minimumUploadBudgetCost = 5_000_000;
const uploadWindowSeconds = 24 * 60 * 60;
const uploadTokenLifetimeMs = 30 * 60 * 1000;
const attachmentIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export async function POST(request: Request) {
  const user = await getCurrentUser({ allowMustChangePassword: true });

  if (!user) {
    return Response.json(
      { error: "Sign in to upload files." },
      { status: 401 },
    );
  }

  if (user.mustChangePassword || !canCreateOrder(user.role)) {
    return Response.json(
      { error: "You cannot upload files." },
      { status: 403 },
    );
  }

  let body: HandleUploadBody;

  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (body?.type !== "blob.generate-client-token") {
    return Response.json({ error: "Invalid upload request." }, { status: 400 });
  }

  const pathname = body.payload?.pathname;

  if (typeof pathname !== "string" || pathname.trim() === "") {
    return Response.json(
      { error: "Invalid attachment path." },
      { status: 400 },
    );
  }

  const allowedPrefix = `order-attachments/drafts/${user.id}/`;

  if (!pathname.startsWith(allowedPrefix)) {
    return Response.json(
      { error: "You cannot upload to this path." },
      { status: 403 },
    );
  }

  if (!attachmentIdPattern.test(pathname.slice(allowedPrefix.length))) {
    return Response.json(
      { error: "Invalid attachment path." },
      { status: 400 },
    );
  }

  const declaredSize = body.payload.clientPayload;
  if (
    typeof declaredSize !== "string" ||
    !/^\d{1,9}$/.test(declaredSize) ||
    Number(declaredSize) > MAX_ORDER_ATTACHMENT_BYTES
  ) {
    return Response.json(
      { error: "Invalid attachment size." },
      { status: 400 },
    );
  }

  const size = Number(declaredSize);

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return Response.json(
      { error: "Attachment storage is not configured." },
      { status: 503 },
    );
  }

  try {
    const reserved = await reserveSecurityBudget(
      `order-upload:${user.id}`,
      Math.max(size, minimumUploadBudgetCost),
      uploadBudgetBytes,
      uploadWindowSeconds,
    );

    if (!reserved) {
      return Response.json(
        {
          error:
            "Your attachment upload allowance is used up. Try again later.",
        },
        { status: 429 },
      );
    }

    const uploadResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async () => ({
        maximumSizeInBytes: Math.max(size, 1),
        validUntil: Date.now() + uploadTokenLifetimeMs,
        addRandomSuffix: false,
        allowOverwrite: false,
      }),
    });
    return Response.json(uploadResponse);
  } catch {
    return Response.json(
      { error: "Could not prepare the attachment upload." },
      { status: 500 },
    );
  }
}
