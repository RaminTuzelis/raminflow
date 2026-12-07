import { getCurrentUser } from "@/lib/current-user";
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

  try {
    const body = (await request.json()) as HandleUploadBody;
    const uploadOptions = {
      body,
      request,
      onBeforeGenerateToken: async () => {
        return {
          maximumSizeInBytes: 5_000_000,
          addRandomSuffix: true,
        };
      },
    };
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  return Response.json({ error: "Upload is not ready yet." }, { status: 501 });
}
