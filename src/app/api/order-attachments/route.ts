import { getCurrentUser } from "@/lib/current-user";
import { MAX_ORDER_ATTACHMENT_BYTES } from "@/lib/order-constants";
import { canCreateOrder } from "@/lib/permissions";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";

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

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return Response.json(
      { error: "Attachment storage is not configured." },
      { status: 503 },
    );
  }

  const uploadOptions = {
    body,
    request,
    onBeforeGenerateToken: async () => {
      return {
        maximumSizeInBytes: MAX_ORDER_ATTACHMENT_BYTES,
        addRandomSuffix: true,
      };
    },
  };

  try {
    const uploadResponse = await handleUpload(uploadOptions);
    return Response.json(uploadResponse);
  } catch {
    return Response.json(
      { error: "Could not prepare the attachment upload." },
      { status: 500 },
    );
  }
}
