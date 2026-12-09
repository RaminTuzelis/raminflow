import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import argon2 from "argon2";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { reserveSecurityBudget } from "@/lib/security-limits";
import type { UserRole } from "@/types/user";

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
      },
      async authorize(credentials) {
        const email = credentials?.email;
        const password = credentials?.password;

        if (
          typeof email !== "string" ||
          email.length === 0 ||
          typeof password !== "string" ||
          password.length === 0
        ) {
          return null;
        }

        const currentUser = await db.query.users.findFirst({
          where: eq(users.email, email),
        });

        if (
          !currentUser?.isActive ||
          !(await reserveSecurityBudget(
            `login:${currentUser.id}`,
            1,
            10,
            15 * 60,
          ))
        ) {
          return null;
        }

        const passwordIsValid = await argon2.verify(
          currentUser.passwordHash,
          password,
        );

        if (!passwordIsValid) {
          return null;
        }

        return {
          id: String(currentUser.id),
          email: currentUser.email,
          name: currentUser.name,
          role: currentUser.role,
          sessionVersion: currentUser.sessionVersion,
          mustChangePassword: currentUser.mustChangePassword,
        };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role as UserRole;
        token.sessionVersion = user.sessionVersion;
        token.mustChangePassword = user.mustChangePassword;
      }

      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = String(token.id);
        session.user.role = token.role as UserRole;
        if (typeof token.sessionVersion === "number") {
          session.user.sessionVersion = token.sessionVersion;
        }
        session.user.mustChangePassword = Boolean(token.mustChangePassword);
      }

      return session;
    },
  },
});
