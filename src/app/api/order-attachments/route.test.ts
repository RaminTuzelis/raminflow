import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleUpload, type HandleUploadOptions } from "@vercel/blob/client";
import { getCurrentUser } from "@/lib/current-user";
import { reserveSecurityBudget } from "@/lib/security-limits";
import { POST } from "./route";

vi.mock("@vercel/blob/client", () => ({ handleUpload: vi.fn() }));
vi.mock("@/lib/current-user", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/security-limits", () => ({ reserveSecurityBudget: vi.fn() }));

const pathname =
  "order-attachments/drafts/7/df861cb9-7666-4efb-8615-8af59b693151";
const user = {
  id: 7,
  role: "PRODUCTION_MANAGER",
  mustChangePassword: false,
} as NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

function request(path = pathname, size: unknown = "1234") {
  return new Request("http://localhost/api/order-attachments", {
    method: "POST",
    body: JSON.stringify({
      type: "blob.generate-client-token",
      payload: { pathname: path, clientPayload: size },
    }),
  });
}

describe("order attachment upload authorization", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "test-token");
    vi.mocked(getCurrentUser).mockResolvedValue(user);
    vi.mocked(reserveSecurityBudget).mockResolvedValue(true);
    vi.mocked(handleUpload).mockResolvedValue({
      type: "blob.generate-client-token",
      clientToken: "test-client-token",
    });
  });

  it("binds the reserved bytes to an expiring upload without overwrite", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(reserveSecurityBudget).toHaveBeenCalledWith(
      "order-upload:7",
      5_000_000,
      2_000_000_000,
      86_400,
    );
    const [options]: [HandleUploadOptions] =
      vi.mocked(handleUpload).mock.calls[0];
    expect(options.body.payload).toMatchObject({ pathname });
    const rules = await options.onBeforeGenerateToken(pathname, "1234", false);
    expect(rules).toMatchObject({
      maximumSizeInBytes: 1234,
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    expect(rules.validUntil).toBeGreaterThan(Date.now());
    expect(rules.validUntil).toBeLessThanOrEqual(Date.now() + 30 * 60 * 1000);
  });

  it("withholds the upload token when the account budget is exhausted", async () => {
    vi.mocked(reserveSecurityBudget).mockResolvedValue(false);
    expect((await POST(request())).status).toBe(429);
    expect(handleUpload).not.toHaveBeenCalled();
  });

  it("checks authentication, the password gate, and path ownership before reserving", async () => {
    vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
    expect((await POST(request())).status).toBe(401);
    vi.mocked(getCurrentUser).mockResolvedValueOnce({
      ...user,
      mustChangePassword: true,
    });
    expect((await POST(request())).status).toBe(403);
    expect((await POST(request(pathname.replace("/7/", "/8/")))).status).toBe(
      403,
    );
    expect(reserveSecurityBudget).not.toHaveBeenCalled();
  });

  it.each([null, {}, "00e8", "500000001"])(
    "rejects malformed or oversized byte counts (%j)",
    async (size) => {
      expect((await POST(request(pathname, size))).status).toBe(400);
      expect(reserveSecurityBudget).not.toHaveBeenCalled();
    },
  );
});
