import { listMessages, toFilter } from "@/lib/messageList";
import { markFailuresSeen } from "@/lib/sidebarBadges";
import MessagesView from "@/components/MessagesView";

export const dynamic = "force-dynamic";

// 알림톡·문자 내역 (2026-12-06): 모든 예약의 발송 기록. 행을 누르면 예약으로 옮기지 않고 그 자리에서 예식 요약·발송 내용을 연다.
export default async function MessagesPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const filter = toFilter(searchParams);
  const [data] = await Promise.all([listMessages(filter), markFailuresSeen()]);
  return (
    <main style={{ flex: 1, minWidth: 0, padding: "4px clamp(16px, 4vw, 28px) 48px" }}>
      <h1 style={{ margin: "0 0 6px", fontSize: 27, fontWeight: 800, letterSpacing: "-0.7px" }}>알림톡·문자 내역</h1>
      <p style={{ margin: "0 0 16px", fontSize: 13, color: "#8C8188" }}>고객·버틀러·하객에게 나간 알림톡과 문자입니다. 줄을 누르면 예식 요약과 보낸 내용을 볼 수 있어요.</p>
      <MessagesView filter={filter} {...data} />
    </main>
  );
}
