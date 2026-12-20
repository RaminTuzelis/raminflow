import { getCurrentUser } from "@/lib/current-user";
import { getOrderAttachment } from "@/db/queries";
import { get } from "@vercel/blob";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ orderId: string; attachmentId: string }> },
) {
  const { orderId, attachmentId } = await params;
  const parsedOrderId = Number(orderId);
  const parsedAttachmentId = Number(attachmentId);

  if (
    !Number.isInteger(parsedOrderId) ||
    parsedOrderId <= 0 ||
    !Number.isInteger(parsedAttachmentId) ||
    parsedAttachmentId <= 0
  ) {
    return Response.json(
      { error: "Invalid order or attachment ID." },
      { status: 400 },
    );
  }

  const user = await getCurrentUser({ allowMustChangePassword: true });

  if (!user) {
    return Response.json(
      { error: "Sign in to download files." },
      { status: 401 },
    );
  }

  if (user.mustChangePassword) {
    return Response.json(
      { error: "Change your password before downloading files." },
      { status: 403 },
    );
  }

  const attachment = await getOrderAttachment(
    parsedOrderId,
    parsedAttachmentId,
  );

  if (!attachment) {
    return Response.json({ error: "Attachment not found." }, { status: 404 });
  }

  const blob = await get(attachment.storageKey, {
    access: "private",
  });

  if (!blob) {
    return Response.json({ error: "File not found." }, { status: 404 });
  }

  if (blob.statusCode !== 200) {
    return Response.json(
      { error: "Could not retrieve file." },
      { status: 502 },
    );
  }

  const encodedFilename = encodeURIComponent(
    attachment.originalFilename,
  ).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

  return new Response(blob.stream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodedFilename}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
