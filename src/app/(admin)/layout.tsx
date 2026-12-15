import { redirect } from "next/navigation";
import { waitUntil } from "@vercel/functions";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { won } from "@/lib/pricing";
import { monthPaidConfirmed } from "@/lib/monthStats";
import { sidebarBadges } from "@/lib/sidebarBadges";
import AdminShell from "@/components/AdminShell";
import { autoBackfillConfirmedEvents } from "@/lib/googleCalendar";
import { autoRefreshMessageResults } from "@/lib/messageResult";
import { migrateHoldStatus } from "@/lib/statusMigration";
import { encryptLegacyFields } from "@/lib/fieldCryptoMigrate";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");

  // 예식 전인데 구글 캘린더에 없는 확정 예약을 화면을 막지 않고 뒤에서 채운다 (10분에 한 번)
  waitUntil(autoBackfillConfirmedEvents());
  // 알림톡 카카오 최종 결과(수신 완료/실패)를 솔라피에서 확인해 발송 내역에 반영한다 (10분에 한 번)
  waitUntil(autoRefreshMessageResults());
  // 없앤 "협의중" 상태가 남아 있으면 신규요청으로 옮긴다 (인스턴스당 한 번)
  waitUntil(migrateHoldStatus());
  // 암호화 전에 평문으로 저장된 계좌번호·현금영수증 번호를 암호화한다 (인스턴스당 한 번, 키가 있을 때만)
  waitUntil(encryptLegacyFields());

  const [totalCount, month, badges] = await Promise.all([prisma.reservation.count(), monthPaidConfirmed(), sidebarBadges()]);

  return (
    <AdminShell
      userName={session.user?.name ?? "관리자"}
      totalCount={totalCount}
      confirmedCount={month.count}
      monthAmount={won(month.amount)}
      failedMessages={badges.failedMessages}
      adsOff={badges.adsOff}
    >
      {children}
    </AdminShell>
  );
}
