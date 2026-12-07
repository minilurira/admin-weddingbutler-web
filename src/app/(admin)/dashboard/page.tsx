import Link from "next/link";
import { Suspense } from "react";
import { prisma } from "@/lib/prisma";
import { won } from "@/lib/pricing";
import { loadDashboard, type UpcomingWedding } from "@/lib/dashboardData";
import { ga4Configured, ga4Summary } from "@/lib/ga4";
import { kstStartOf, resolvePeriod } from "@/lib/analyticsData";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { loadFinanceData } from "@/lib/financeData";
import { partnerOf } from "@/lib/financeCalc";
import { mySettlement } from "@/lib/settlementCalc";

export const dynamic = "force-dynamic";

// 대시보드 (2026-12-06 개편): 지금 할 일 3개 · 다가오는 예식 2주 · 이번 달 숫자(+광고·유입) · 예식 후 할 일. 캘린더는 캘린더 메뉴에서 본다
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const card: React.CSSProperties = { background: "#FFFFFF", border: "1px solid var(--wb-line-2, #EEE7EB)", borderRadius: 18, padding: "18px 20px", minWidth: 0 };
const h2: React.CSSProperties = { margin: "0 0 12px", fontSize: 15, fontWeight: 800, display: "flex", alignItems: "baseline", gap: 8 };
const sub: React.CSSProperties = { marginLeft: "auto", fontSize: 12, fontWeight: 600, color: "#8C8188" };
const pill = (bg: string, color: string): React.CSSProperties => ({ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: bg, color, whiteSpace: "nowrap" });
const OK = pill("#E3F1E8", "#2B6A45");
const WARN = pill("#FFF4D6", "#8A6200");
const BAD = pill("#FBE7EC", "#B4234A");
const MUTED = pill("#EEECED", "#8A8487");

function md(d: string) {
  const [y, m, day] = d.split("-").map(Number);
  return { short: `${String(m).padStart(2, "0")}.${String(day).padStart(2, "0")}`, week: y ? WEEK[new Date(Date.UTC(y, m - 1, day)).getUTCDay()] : "" };
}

function Todo({ href, n, label, desc, tone }: { href: string; n: number; label: string; desc: string; tone: "pink" | "blue" | "red" }) {
  const t = { pink: ["#F7EDF2", "#7E3855", "#9E7286"], blue: ["#EDF0F4", "#3E4C5C", "#7A8794"], red: ["#FDECEC", "#A33A36", "#B4746F"] }[tone];
  const zero = n === 0;
  return (
    <Link href={href} style={{ background: zero ? "#F6F3F5" : t[0], borderRadius: 18, padding: "clamp(14px, 3vw, 18px) clamp(12px, 3vw, 22px)", minHeight: 104, display: "block", minWidth: 0 }}>
      <div style={{ fontSize: 28, fontWeight: 800, color: zero ? "#A79BA1" : t[1], lineHeight: 1.1 }}>{n}</div>
      <div style={{ fontSize: 14.5, fontWeight: 800, color: zero ? "#6E646A" : t[1], marginTop: 6 }}>{label}</div>
      <div style={{ fontSize: 12.5, color: zero ? "#A79BA1" : t[2], marginTop: 4 }}>{desc}</div>
    </Link>
  );
}

function WeddingRow({ w, today }: { w: UpcomingWedding; today: string }) {
  const d = md(w.date);
  const butler = w.need === 0 ? MUTED : w.assigned >= w.need ? OK : w.assigned === 0 ? BAD : WARN;
  const remind = { delivered: [OK, "7일 전 안내 수신"], sent: [OK, "7일 전 안내"], failed: [BAD, "7일 전 안내 실패"], none: [MUTED, "7일 전 안내 전"] }[w.remind] ?? [MUTED, "7일 전 안내 전"];
  return (
    <Link href={`/reservations?id=${w.id}`} style={{ color: "#1E1A1C", display: "flex", flexWrap: "wrap", gap: "6px 12px", padding: "11px 0", borderTop: "1px solid #F3EEF1", alignItems: "center" }}>
      <div style={{ width: 62, flex: "0 0 62px" }}>
        <div style={{ fontSize: 14, fontWeight: 800 }}>{d.short}</div>
        <div style={{ fontSize: 11.5, color: "#8C8188", fontWeight: 600 }}>{w.date === today ? "오늘" : d.week} {w.time}</div>
      </div>
      <div style={{ flex: "1 1 180px", minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>{w.couple || w.customer} · {w.plan}</div>
        <div style={{ fontSize: 12, color: "#8C8188", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{w.venue}{w.side ? ` · ${w.side}` : ""}</div>
      </div>
      <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
        <span style={butler}>버틀러 {w.assigned}/{w.need}</span>
        <span style={w.guestbook ? OK : WARN}>{w.guestbook ? "방명록 QR" : "QR 미설정"}</span>
        <span style={remind[0] as React.CSSProperties}>{remind[1] as string}</span>
      </div>
    </Link>
  );
}

function Delta({ cur, prev }: { cur: number; prev: number }) {
  const diff = cur - prev;
  if (diff === 0) return <span style={{ fontSize: 11.5, color: "#8C8188", fontWeight: 700 }}>지난달 같은 날과 같음</span>;
  return <span style={{ fontSize: 11.5, color: diff > 0 ? "#2E7048" : "#B4234A", fontWeight: 700 }}>지난달 같은 날보다 {diff > 0 ? "+" : ""}{diff}</span>;
}

/** 최근 7일 유입 요약 (GA4, 10분 캐시라 유입·검색 화면과 같은 조회를 다시 쓴다) */
async function Traffic() {
  if (!ga4Configured()) return null;
  const p = resolvePeriod("7d");
  try {
    const [g, requested] = await Promise.all([
      ga4Summary({ startDate: p.start, endDate: p.end }, { startDate: p.prevStart, endDate: p.prevEnd }),
      prisma.reservation.count({ where: { requestedAt: { gte: kstStartOf(p.start) } } }),
    ]);
    const opens = g.funnel.filter((f) => f.event === "reservation_open").reduce((s, f) => s + f.count, 0);
    const n = (v: number) => v.toLocaleString("ko-KR");
    return (
      <Link href="/analytics" style={{ display: "block", fontSize: 12.5, color: "#6E646A", marginTop: 10, lineHeight: 1.6 }}>
        최근 7일 방문 {n(g.current.users)} · 카카오 문의 클릭 {n(g.kakaoClicks?.current ?? 0)} · 예약창 열기 {n(opens)} · 예약 신청 {n(requested)}
      </Link>
    );
  } catch {
    return null;
  }
}

/** 내 정산: 로그인한 대표(이강·최소연) 본인 몫만 보여 준다. 다른 관리자 계정에는 보이지 않는다. */
async function MySettlement() {
  const session = await getServerSession(authOptions);
  const me = partnerOf(session?.user?.name);
  if (!me) return null;
  let s: ReturnType<typeof mySettlement>;
  try {
    s = mySettlement(await loadFinanceData(), me);
  } catch (e) {
    console.error("[dashboard] my settlement failed", e);
    return <section style={card}><h2 style={h2}>내 정산</h2><div style={{ fontSize: 13, color: "#B4234A" }}>정산 금액을 불러오지 못했어요. 새로고침해 주세요.</div></section>;
  }
  const m = Number(s.month.month.slice(5)), mayM = Number(s.may.month.slice(5)), mayY = s.may.month.slice(0, 4);
  const label: React.CSSProperties = { fontSize: 12, color: "#8C8188" };
  const big: React.CSSProperties = { fontSize: 22, fontWeight: 800, color: "#7E3855", letterSpacing: "-0.4px" };
  const small: React.CSSProperties = { fontSize: 11.5, color: "#8C8188", marginTop: 3, lineHeight: 1.5 };
  return (
    <section style={card}>
      <h2 style={h2}>내 정산 <span style={sub}>{s.me} · 지분 {s.ratio}%</span></h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(180px, 100%), 1fr))", gap: 14 }}>
        <Link href="/butlers" style={{ color: "#1E1A1C", minWidth: 0 }}>
          <div style={label}>{m}월 말 정산 예정</div>
          <div style={big}>{won(s.month.total)}</div>
          <div style={small}>
            오너 몫 {won(s.month.ownerShare)} ({s.month.count}건){s.month.gift ? ` − 떼주는 돈 ${won(s.month.gift)}` : ""}{s.month.extra ? ` + 스페셜 차지 ${won(s.month.extra)}` : ""}
            {s.month.records > 0 && <><br />{s.month.paid === s.month.records ? "모두 지급 완료" : `지급 완료 ${s.month.paid}/${s.month.records}건`}</>}
          </div>
        </Link>
        <Link href="/finance?tab=bank" style={{ color: "#1E1A1C", minWidth: 0 }}>
          <div style={label}>{mayY}년 {mayM}월 말 배분 예상 ({s.may.incomeYear}년분)</div>
          <div style={big}>{won(s.may.share)}</div>
          <div style={small}>
            {s.may.incomeYear}년 순이익 {won(s.may.balance)} − 종소세 {won(s.may.tax)}{s.may.entered === null ? "(자동 추정)" : ""}<br />
            {s.may.afterTax < 0 ? "순이익이 종소세보다 적어 배분할 돈이 없어요" : `= ${won(s.may.afterTax)} × ${s.ratio}%`}
          </div>
        </Link>
      </div>
      <div style={{ fontSize: 11.5, color: "#A79BA1", marginTop: 12, lineHeight: 1.5 }}>지금 잡힌 예약·비용 기준 예상이에요. 종소세 금액은 손익관리 &gt; 통장 잔액에서 입력할 수 있어요.</div>
    </section>
  );
}

export default async function DashboardPage() {
  const d = await loadDashboard();
  const month = Number(d.today.slice(5, 7));

  const adOff = d.ads.filter((a) => a.state === "off").length;
  const adStyle = { on: OK, off: BAD, error: WARN, unknown: MUTED } as const;
  const adText = { on: "켜짐", off: "꺼짐", error: "확인 실패", unknown: "확인 전" } as const;
  const shortFirst = d.short.firstDate ? md(d.short.firstDate).short : "";

  return (
    <main style={{ flex: 1, minWidth: 0, padding: "4px clamp(16px, 4vw, 28px) 48px" }}>
      <h1 style={{ margin: "0 0 18px", fontSize: 27, fontWeight: 800, letterSpacing: "-0.7px" }}>대시보드</h1>

      <h2 style={h2}>지금 할 일</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "clamp(8px, 2vw, 12px)", marginBottom: 22 }}>
        <Todo href="/reservations?filter=신규요청" n={d.newCount} label="신규 예약" desc={d.newCount ? "확인 후 확정해 주세요" : "새로 들어온 예약이 없어요"} tone="pink" />
        <Todo href="/reservations?filter=확정" n={d.confirmedUpcoming} label="확정 예약" desc="예식 전 확정 예약" tone="blue" />
        <Todo
          href={d.short.firstId ? `/reservations?id=${d.short.firstId}` : "/reservations?filter=확정"}
          n={d.short.count}
          label="버틀러 인원 부족"
          desc={d.short.count ? `가장 가까운 예식 ${shortFirst}` : "모든 확정 예약 배정 완료"}
          tone="red"
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(380px, 100%), 1fr))", gap: 18, marginBottom: 18, alignItems: "start" }}>
        <section style={card}>
          <h2 style={h2}>다가오는 예식 <span style={sub}>2주 · {d.week.length}건</span></h2>
          {d.week.length === 0 && <div style={{ fontSize: 13, color: "#8C8188" }}>2주 안에 확정된 예식이 없어요.</div>}
          {d.week.map((w) => <WeddingRow key={w.id} w={w} today={d.today} />)}
        </section>

        <div style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
          <Suspense fallback={null}>
            <MySettlement />
          </Suspense>
          <section style={card}>
            <h2 style={h2}>이번 달 숫자 <span style={sub}>{month}월</span></h2>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
              <div>
                <div style={{ fontSize: 12, color: "#8C8188" }}>결제 확정</div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>{d.month.paidCount}건</div>
                <Delta cur={d.month.paidCount} prev={d.month.prevPaidCount} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: "#8C8188" }}>결제 확정 금액</div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>{won(d.month.paidAmount)}</div>
                <div style={{ fontSize: 11.5, color: "#8C8188" }}>지난달 같은 날 {won(d.month.prevPaidAmount)}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "#8C8188" }}>이번 달 예식</div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>{d.month.weddings}건</div>
                <div style={{ fontSize: 11.5, color: "#8C8188" }}>버틀러 투입 {d.month.staff}명</div>
              </div>
              <Link href="/finance" style={{ color: "#1E1A1C" }}>
                <div style={{ fontSize: 12, color: "#8C8188" }}>이번 달 예식 매출</div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>{won(d.month.weddingAmount)}</div>
                <div style={{ fontSize: 11.5, color: "#8C8188" }}>손익관리 수입 기준(예식 달)</div>
              </Link>
            </div>
            <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid #F3EEF1" }}>
              <Link href="/ads" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                {d.ads.map((a) => <span key={a.key} style={{ ...adStyle[a.state], fontSize: 12, padding: "4px 10px" }}>{a.label.replace(" 검색광고", "").replace("(메타)", "")} {adText[a.state]}</span>)}
                {adOff > 0 && <span style={{ fontSize: 12, color: "#B4234A", fontWeight: 700 }}>꺼진 광고 {adOff}곳</span>}
              </Link>
              <Suspense fallback={<div style={{ fontSize: 12.5, color: "#A79BA1", marginTop: 10 }}>유입 불러오는 중…</div>}>
                <Traffic />
              </Suspense>
            </div>
          </section>

          <section style={card}>
            <h2 style={h2}>예식 후 할 일 <span style={sub}>최근 30일</span></h2>
            {[
              { label: "축의 기록 영상 올리기", n: d.after.videos, href: "/records" },
              { label: "하객 감사 인사 안 보냄", n: d.after.thanks, href: "/records" },
              { label: "추가 하객 차액 미결제", n: d.after.claims, href: "/reservations?filter=확정" },
            ].map((x, i) => (
              <Link key={x.label} href={x.href} style={{ color: "#1E1A1C", display: "flex", justifyContent: "space-between", fontSize: 13.5, padding: "9px 0", borderTop: i ? "1px solid #F3EEF1" : "none" }}>
                <b style={{ fontWeight: 700 }}>{x.label}</b>
                <span style={{ fontWeight: 800, color: x.n ? "#B0567E" : "#A79BA1" }}>{x.n}건</span>
              </Link>
            ))}
          </section>
        </div>
      </div>
    </main>
  );
}
