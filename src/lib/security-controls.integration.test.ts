import argon2 from "argon2";
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { orders, orderStatusHistory, securityLimits, users } from "@/db/schema";

type TestSession = { user: { id: string; sessionVersion?: number } } | null;
type CredentialsProvider = {
  authorize: (credentials: { email: string; password: string }) => Promise<{
    id: string;
    sessionVersion: number;
  } | null>;
};

const authState = vi.hoisted(() => ({
  session: null as TestSession,
  provider: null as CredentialsProvider | null,
  signOut: vi.fn(),
}));

vi.mock("next-auth", () => ({
  default: (config: { providers: CredentialsProvider[] }) => {
    authState.provider = config.providers[0];
    return {
      auth: async () => authState.session,
      signOut: authState.signOut,
    };
  },
}));
vi.mock("next-auth/providers/credentials", () => ({
  default: (provider: CredentialsProvider) => provider,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const databaseUrl = process.env.SECURITY_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("security controls with PostgreSQL", () => {
  const suffix = crypto.randomUUID();
  const originalPassword = "a temporary integration-test password";
  const email = `security-${suffix}@example.test`;
  const testUserIds: number[] = [];
  const testOrderIds: number[] = [];
  const budgetKeys = [`test:${suffix}`, `expired:${suffix}`];
  let database: typeof import("@/db/client");
  let getCurrentUser: typeof import("@/lib/current-user").getCurrentUser;
  let reserveBudget: typeof import("@/lib/security-limits").reserveSecurityBudget;
  let changePassword: typeof import("@/app/change-password/actions").changePassword;
  let resetPassword: typeof import("@/app/admin/users/[id]/actions").resetUserPassword;
  let setActive: typeof import("@/app/admin/users/[id]/actions").setUserActiveState;
  let updateStatus: typeof import("@/app/orders/[id]/actions").updateOrderStatus;
  let userId: number;
  let adminId: number;

  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", databaseUrl);
    database = await import("@/db/client");
    ({ getCurrentUser } = await import("@/lib/current-user"));
    ({ reserveSecurityBudget: reserveBudget } =
      await import("@/lib/security-limits"));
    ({ changePassword } = await import("@/app/change-password/actions"));
    ({ resetUserPassword: resetPassword, setUserActiveState: setActive } =
      await import("@/app/admin/users/[id]/actions"));
    ({ updateOrderStatus: updateStatus } =
      await import("@/app/orders/[id]/actions"));

    const passwordHash = await argon2.hash(originalPassword);
    const createdUsers = await database.db
      .insert(users)
      .values([
        {
          email,
          name: "Test staff",
          role: "PRODUCTION_MANAGER",
          passwordHash,
          mustChangePassword: false,
        },
        {
          email: `admin-${email}`,
          name: "Test admin",
          role: "ADMIN",
          passwordHash,
          mustChangePassword: false,
        },
      ])
      .returning({ id: users.id });
    [userId, adminId] = createdUsers.map(({ id }) => id);
    testUserIds.push(userId, adminId);
    budgetKeys.push(`login:${userId}`);
  });

  afterAll(async () => {
    if (!database) return;
    try {
      await database.db.delete(orders).where(inArray(orders.id, testOrderIds));
      await database.db
        .delete(securityLimits)
        .where(inArray(securityLimits.key, budgetKeys));
      await database.db.delete(users).where(inArray(users.id, testUserIds));
    } finally {
      await database.queryClient.end();
      vi.unstubAllEnvs();
    }
  });

  function form(fields: Record<string, string>) {
    const data = new FormData();
    for (const [name, value] of Object.entries(fields)) data.set(name, value);
    return data;
  }

  it("makes concurrent reservations atomic and reopens an expired window", async () => {
    const reservations = await Promise.all(
      Array.from({ length: 8 }, () => reserveBudget(budgetKeys[0], 4, 10, 900)),
    );
    expect(reservations.filter(Boolean)).toHaveLength(2);
    await database.db.insert(securityLimits).values({
      key: budgetKeys[1],
      used: 10,
      expiresAt: sql`now() - interval '1 minute'`,
    });
    expect(await reserveBudget(budgetKeys[1], 10, 10, 900)).toBe(true);
    expect(await reserveBudget(budgetKeys[1], 1, 10, 900)).toBe(false);
  });

  it("revokes pre-reset sessions and allows only one of two password changes from the same credential version", async () => {
    const originalSession = await authState.provider!.authorize({
      email,
      password: originalPassword,
    });
    expect(originalSession).toMatchObject({
      id: String(userId),
      sessionVersion: 0,
    });
    authState.session = { user: originalSession! };
    expect(await getCurrentUser()).toMatchObject({ id: userId });

    authState.session = { user: { id: String(adminId), sessionVersion: 0 } };
    const temporaryPassword = "a newly assigned temporary password";
    const state = { success: false, error: null };
    expect(
      await resetPassword(
        state,
        form({
          userId: String(userId),
          temporaryPassword,
          confirmPassword: temporaryPassword,
        }),
      ),
    ).toMatchObject({ success: true });
    authState.session = { user: originalSession! };
    expect(await getCurrentUser({ allowMustChangePassword: true })).toBeNull();

    const temporarySession = await authState.provider!.authorize({
      email,
      password: temporaryPassword,
    });
    expect(temporarySession).toMatchObject({ sessionVersion: 1 });
    authState.session = { user: temporarySession! };
    const update = (newPassword: string) =>
      changePassword(
        { error: null },
        form({
          currentPassword: temporaryPassword,
          newPassword,
          confirmPassword: newPassword,
        }),
      );
    const outcomes = await Promise.allSettled([
      update("a new password from request one"),
      update("a new password from request two"),
    ]);
    expect(outcomes).toContainEqual({
      status: "fulfilled",
      value: { error: null },
    });
    expect(authState.signOut).toHaveBeenCalledTimes(1);
    expect(await getCurrentUser({ allowMustChangePassword: true })).toBeNull();
    const [updatedUser] = await database.db
      .select()
      .from(users)
      .where(eq(users.id, userId));
    expect(updatedUser).toMatchObject({
      sessionVersion: 2,
      mustChangePassword: false,
    });

    authState.session = { user: { id: String(adminId), sessionVersion: 0 } };
    for (const isActive of ["false", "true"]) {
      expect(
        await setActive(state, form({ userId: String(userId), isActive })),
      ).toMatchObject({ success: true });
    }
    authState.session = { user: { id: String(userId), sessionVersion: 2 } };
    expect(await getCurrentUser()).toBeNull();
  });

  it("keeps the recorded status transitions consistent across concurrent updates", async () => {
    authState.session = { user: { id: String(adminId), sessionVersion: 0 } };
    const [order] = await database.db
      .insert(orders)
      .values({
        orderNumber: `test-${suffix}`,
        projectName: "Concurrent updates",
        createdByUserId: adminId,
        deadline: new Date(),
      })
      .returning({ id: orders.id });
    testOrderIds.push(order.id);

    await Promise.all(
      ["APPROVED_FOR_PRODUCTION", "IN_PRODUCTION"].map((status) =>
        updateStatus(form({ orderId: String(order.id), status })),
      ),
    );

    const history = await database.db
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, order.id))
      .orderBy(orderStatusHistory.id);
    const [updatedOrder] = await database.db
      .select()
      .from(orders)
      .where(eq(orders.id, order.id));
    expect(history).toHaveLength(2);
    expect(history[0].fromStatus).toBe("DRAFT");
    expect(history[1].fromStatus).toBe(history[0].toStatus);
    expect(history[1].toStatus).toBe(updatedOrder.status);
  });

  it("applies the persisted attempt limit in the shared credentials provider", async () => {
    const key = `login:${adminId}`;
    budgetKeys.push(key);
    await database.db.insert(securityLimits).values({
      key,
      used: 9,
      expiresAt: sql`now() + interval '15 minutes'`,
    });

    const credentials = { email: `admin-${email}`, password: originalPassword };
    expect(await authState.provider!.authorize(credentials)).toMatchObject({
      id: String(adminId),
    });
    expect(await authState.provider!.authorize(credentials)).toBeNull();
  });
});
