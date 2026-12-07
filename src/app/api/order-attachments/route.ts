import { getCurrentUser } from "@/lib/current-user";
import { canCreateOrder } from "@/lib/permissions";

export async function POST() {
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

  return Response.json({ error: "Upload is not ready yet." }, { status: 501 });
}
