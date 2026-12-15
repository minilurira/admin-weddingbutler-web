import type { AuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { recordLogin } from "@/lib/loginLog";

export const authOptions: AuthOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        username: { label: "아이디", type: "text" },
        password: { label: "비밀번호", type: "password" },
      },
      async authorize(credentials, req) {
        if (!credentials?.username || !credentials?.password) return null;
        const user = await prisma.adminUser.findUnique({ where: { username: credentials.username } });
        const valid = user ? await bcrypt.compare(credentials.password, user.passwordHash) : false;
        await recordLogin(credentials.username, valid, req?.headers);
        if (!user || !valid) return null;
        return { id: user.id, name: user.name, email: user.username };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) token.name = user.name;
      return token;
    },
    async session({ session, token }) {
      if (session.user) session.user.name = token.name;
      return session;
    },
  },
};
