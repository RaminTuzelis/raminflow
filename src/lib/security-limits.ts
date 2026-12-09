import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { securityLimits } from "@/db/schema";

export async function reserveSecurityBudget(
  key: string,
  cost: number,
  limit: number,
  windowSeconds: number,
) {
  if (cost > limit) return false;

  const isExpired = sql`${securityLimits.expiresAt} <= now()`;
  const expiresAt = sql`now() + make_interval(secs => ${windowSeconds})`;
  const [reservation] = await db
    .insert(securityLimits)
    .values({ key, used: cost, expiresAt })
    .onConflictDoUpdate({
      target: securityLimits.key,
      set: {
        used: sql`case when ${isExpired} then ${cost}::integer else ${securityLimits.used} + ${cost}::integer end`,
        expiresAt: sql`case when ${isExpired} then ${expiresAt} else ${securityLimits.expiresAt} end`,
      },
      setWhere: sql`${isExpired} or ${securityLimits.used} <= ${limit - cost}`,
    })
    .returning({ key: securityLimits.key });

  return reservation !== undefined;
}
