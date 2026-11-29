import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import LoginForm from "@/components/LoginForm";

export const dynamic = "force-dynamic";

// 이미 로그인돼 있으면 로그인 화면 대신 대시보드로 보낸다(로그인 직후도 LoginForm이 대시보드로 보낸다)
export default async function LoginPage() {
  const session = await getServerSession(authOptions);
  if (session) redirect("/dashboard");
  return <LoginForm />;
}
