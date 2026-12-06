import { NextRequest, NextResponse } from "next/server";
import { requireRecordApiKey } from "@/lib/publicApi";
import { weddingStarted } from "@/lib/guestbook";
import { guestbookForRecord } from "@/lib/guestbookRecord";
import { confirmThanksOrder, createThanksOrder, resendPaidThanks, sendThanksTest, thanksSummary } from "@/lib/guestbookSend";

export const dynamic = "force-dynamic";
// 하객 수백 명에게 보낼 때 시간이 걸린다
export const maxDuration = 60;

// 신랑신부가 축의 기록 방명록 메뉴에서 감사 인사를 직접 보내기 (홈페이지가 문자 인증 쿠키를 확인한 뒤에만 부른다)
//  - test: 예약자 번호로 무료 테스트 발송 (하루 3번)
//  - order: 결제 주문 만들기 (1명당 50원, 최소 1,000원)
//  - confirm: 홈페이지가 포트원에서 확인한 결제 상태·금액을 받아 발송 { paymentId, status, amount }
//  - resend: 결제했는데 못 받은 하객에게 무료로 다시 보내기
const MESSAGES: Record<string, string> = {
  not_started: "감사 인사는 예식이 시작된 뒤에 보낼 수 있어요.",
  no_targets: "보낼 하객이 없어요.",
  test_limit: "테스트 발송은 하루 3번까지예요. 내일 다시 해 주세요.",
  not_configured: "지금은 발송 설정이 준비되지 않았어요. 웨딩버틀러로 문의해 주세요.",
  not_found: "결제 정보를 찾을 수 없어요.",
  not_paid: "결제가 확인되지 않았어요.",
  amount_mismatch: "결제 금액이 맞지 않아요. 웨딩버틀러로 문의해 주세요.",
};

const fail = (code: string, status = 400) => NextResponse.json({ error: code, message: MESSAGES[code] ?? "처리하지 못했어요." }, { status });

export async function POST(req: NextRequest, { params }: { params: { code: string; action: string } }) {
  const denied = requireRecordApiKey(req);
  if (denied) return denied;
  const found = await guestbookForRecord(params.code, "customer");
  if ("error" in found) return found.error;
  const g = found.g;
  if (!weddingStarted(g.reservation)) return fail("not_started", 409);
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

  switch (params.action) {
    case "test": {
      const r = await sendThanksTest(g);
      if ("error" in r) return fail(r.error!, r.error === "test_limit" ? 429 : 503);
      return NextResponse.json({ ...r, thanks: await thanksSummary(g, "customer") });
    }
    case "order": {
      const r = await createThanksOrder(g);
      if ("error" in r) return fail(r.error!, 409);
      return NextResponse.json(r);
    }
    case "confirm": {
      const paymentId = typeof body.paymentId === "string" ? body.paymentId : "";
      if (!/^[A-Za-z0-9_-]{8,80}$/.test(paymentId)) return fail("not_found", 404);
      const r = await confirmThanksOrder(g, paymentId, { status: String(body.status ?? ""), amount: Number(body.amount ?? 0) });
      if ("error" in r) return fail(r.error!, r.error === "not_found" ? 404 : 402);
      return NextResponse.json({ ...r, thanks: await thanksSummary(g, "customer") });
    }
    case "resend": {
      const r = await resendPaidThanks(g);
      if ("error" in r) return fail(r.error!, 409);
      if (!r.configured) return fail("not_configured", 503);
      return NextResponse.json({ ...r, thanks: await thanksSummary(g, "customer") });
    }
    default:
      return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
}
