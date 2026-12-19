"use client";

import { Fragment } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

const navItems = [
  {
    href: "/dashboard",
    label: "대시보드",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <rect x="2.6" y="2.6" width="6.4" height="6.4" rx="2" fill="currentColor" />
        <rect x="11" y="2.6" width="6.4" height="6.4" rx="2" stroke="currentColor" strokeWidth="1.7" />
        <rect x="2.6" y="11" width="6.4" height="6.4" rx="2" stroke="currentColor" strokeWidth="1.7" />
        <rect x="11" y="11" width="6.4" height="6.4" rx="2" fill="currentColor" />
      </svg>
    ),
  },
  {
    href: "/analytics",
    label: "유입·검색",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <path d="M3 16.6h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <rect x="4.2" y="10" width="2.6" height="5" rx="1.1" fill="currentColor" />
        <rect x="8.7" y="6.6" width="2.6" height="8.4" rx="1.1" fill="currentColor" />
        <rect x="13.2" y="3.4" width="2.6" height="11.6" rx="1.1" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    href: "/reservations",
    label: "예약 리스트",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <rect x="2.5" y="4" width="15" height="2.4" rx="1.2" fill="currentColor" />
        <rect x="2.5" y="8.8" width="15" height="2.4" rx="1.2" fill="currentColor" />
        <rect x="2.5" y="13.6" width="15" height="2.4" rx="1.2" fill="currentColor" />
      </svg>
    ),
  },
  {
    href: "/invitation-orders",
    label: "청첩장 결제",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <rect x="3.2" y="3" width="13.6" height="14" rx="3" stroke="currentColor" strokeWidth="1.7" />
        <path d="M6.6 8h6.8M6.6 11.4h4.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    href: "/calendar",
    label: "캘린더",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <rect x="2.6" y="4" width="14.8" height="13.4" rx="3.4" stroke="currentColor" strokeWidth="1.7" />
        <rect x="2.6" y="7.6" width="14.8" height="1.7" fill="currentColor" />
        <rect x="5.6" y="1.9" width="1.8" height="3.6" rx="0.9" fill="currentColor" />
        <rect x="12.6" y="1.9" width="1.8" height="3.6" rx="0.9" fill="currentColor" />
      </svg>
    ),
  },
  {
    href: "/butlers",
    label: "버틀러 관리",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <circle cx="7.6" cy="6.8" r="3" stroke="currentColor" strokeWidth="1.7" />
        <path d="M2.4 16.4c.4-2.9 2.6-4.6 5.2-4.6s4.8 1.7 5.2 4.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="14.2" cy="7.6" r="2.3" fill="currentColor" />
        <path d="M13.6 12.2c2.2.1 3.6 1.5 4 3.9h-3.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    href: "/admins",
    label: "관리자 관리",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <circle cx="10" cy="7" r="3.2" stroke="currentColor" strokeWidth="1.7" />
        <path d="M3.8 16.4c.8-3 3.2-4.4 6.2-4.4s5.4 1.4 6.2 4.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    href: "/finance",
    label: "손익관리",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <rect x="2.6" y="3.4" width="14.8" height="13.2" rx="3.4" stroke="currentColor" strokeWidth="1.7" />
        <path d="M6.6 8.2 10 12.2l3.4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="9.15" y="11" width="1.7" height="3.4" rx="0.85" fill="currentColor" />
      </svg>
    ),
  },
  {
    href: "/security",
    label: "침입탐지",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <path d="M10 2.6l6 2.4v4.4c0 3.8-2.5 6.6-6 8-3.5-1.4-6-4.2-6-8V5l6-2.4z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M7.4 9.8l1.9 1.9 3.4-3.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    href: "/errors",
    label: "오류 기록",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <path d="M10 3.2l7.2 12.6H2.8L10 3.2z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M10 8.4v3.4M10 13.9v.1" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    href: "/records",
    label: "축의기록·방명록",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <path d="M4 3.4h8.6l3.4 3.4v9.8a1.4 1.4 0 0 1-1.4 1.4H4a1.4 1.4 0 0 1-1.4-1.4V4.8A1.4 1.4 0 0 1 4 3.4Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M6 9.4h7.6M6 12.6h5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    href: "/messages",
    label: "알림톡·문자 내역",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <path d="M10 3.2c4.2 0 7.4 2.6 7.4 5.9S14.2 15 10 15c-.6 0-1.2 0-1.7-.1L4.6 17.2l.9-3.1C3.6 13 2.6 11.2 2.6 9.1c0-3.3 3.2-5.9 7.4-5.9Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    href: "/reviews",
    label: "고객 후기",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <path d="m10 2.9 2.1 4.4 4.8.6-3.5 3.3.9 4.8L10 13.7 5.7 16l.9-4.8L3.1 7.9l4.8-.6L10 2.9Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    href: "/ads",
    label: "광고",
    icon: (
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none">
        <path d="M3 8.2v3.6a1 1 0 0 0 1 1h2.2l6.4 3.6V3.6L6.2 7.2H4a1 1 0 0 0-1 1Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M15.4 7.4c.8.7 1.2 1.6 1.2 2.6s-.4 1.9-1.2 2.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    ),
  },
];

// 메뉴 그룹 (2026-12-06 개편). 그룹 이름은 작은 회색 글씨로만 두고 접지 않는다.
const GROUPS: { title: string; hrefs: string[] }[] = [
  { title: "", hrefs: ["/dashboard"] },
  { title: "예약", hrefs: ["/reservations", "/calendar", "/invitation-orders"] },
  { title: "예식 운영", hrefs: ["/butlers", "/records", "/messages"] },
  { title: "마케팅", hrefs: ["/ads", "/analytics", "/reviews"] },
  { title: "경영·설정", hrefs: ["/finance", "/admins", "/errors"] },
  { title: "보안관리", hrefs: ["/security"] },
];

const byHref = new Map(navItems.map((it) => [it.href, it]));

export default function Sidebar({
  mobile, onNavigate, totalCount, confirmedCount, monthAmount, failedMessages = 0, adsOff = 0,
}: {
  mobile: boolean;
  onNavigate: () => void;
  totalCount: number;
  confirmedCount: number;
  monthAmount: string;
  failedMessages?: number;
  adsOff?: number;
}) {
  const pathname = usePathname();

  return (
    <aside
      style={{
        width: mobile ? 272 : 268,
        flex: mobile ? "0 0 272px" : "0 0 268px",
        boxSizing: "border-box",
        borderRight: "1px solid var(--wb-line)",
        display: "flex",
        flexDirection: "column",
        padding: "18px 18px 0",
        position: mobile ? "fixed" : "sticky",
        top: 0, left: 0,
        // PC도 화면 높이에 고정해 메뉴가 길어지면 메뉴 영역만 스크롤한다
        height: mobile ? "100%" : "100vh",
        alignSelf: "flex-start",
        zIndex: mobile ? 50 : "auto",
        background: "#FFFFFF",
        boxShadow: mobile ? "0 18px 46px rgba(60,30,45,0.22)" : "none",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 8px 12px", flexShrink: 0 }}>
        <Image src="/wb-logo.png" alt="웨딩버틀러" width={34} height={34} style={{ borderRadius: 11, display: "block" }} />
        <span style={{ fontSize: 19, fontWeight: 800, letterSpacing: "-0.5px" }}>웨딩버틀러</span>
      </div>

      <nav style={{ display: "flex", flexDirection: "column", gap: 2, overflowY: "auto", minHeight: 0, flex: "1 1 auto", margin: "0 -6px", padding: "0 6px 8px" }}>
        {GROUPS.map((g) => (
          <Fragment key={g.title || "top"}>
            {g.title && <div style={{ fontSize: 11.5, fontWeight: 700, color: "#A79CA2", letterSpacing: "0.3px", padding: "14px 14px 4px" }}>{g.title}</div>}
        {g.hrefs.map((href) => byHref.get(href)!).map((item) => {
          // 예약 리스트는 /reservations 에서만 켜고, 하위 화면(미결제 예약)은 따로 켠다
          const unpaidOpen = pathname?.startsWith("/reservations/unpaid") ?? false;
          const active = item.href === "/reservations" ? Boolean(pathname?.startsWith("/reservations")) && !unpaidOpen : pathname?.startsWith(item.href);
          return (
            <Fragment key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              style={{
                display: "flex", alignItems: "center", gap: 12, height: 42, padding: "0 14px", flexShrink: 0,
                borderRadius: 12, fontSize: 14.5, fontWeight: 600, textAlign: "left",
                background: active ? "#F9EFF4" : "transparent",
                color: active ? "#B0567E" : "#6E646A",
              }}
            >
              {item.icon}
              {item.label}
              {item.href === "/reservations" && (
                <span style={{ marginLeft: "auto", fontSize: 13, fontWeight: 700, color: "#B0567E" }}>{totalCount}</span>
              )}
              {item.href === "/messages" && failedMessages > 0 && (
                <span title="확인하지 않은 발송 실패 (최근 7일)" style={{ marginLeft: "auto", fontSize: 11, fontWeight: 800, color: "#fff", background: "#D9534F", borderRadius: 99, padding: "1px 7px" }}>{failedMessages}</span>
              )}
              {item.href === "/ads" && adsOff > 0 && (
                <span title={`꺼진 광고 매체 ${adsOff}곳`} style={{ marginLeft: "auto", width: 8, height: 8, borderRadius: 99, background: "#D9534F" }} />
              )}
            </Link>
              {item.href === "/reservations" && (
                <Link
                  href="/reservations/unpaid"
                  onClick={onNavigate}
                  style={{
                    display: "flex", alignItems: "center", gap: 8, height: 34, padding: "0 14px 0 45px", flexShrink: 0,
                    borderRadius: 12, fontSize: 13.5, fontWeight: 600,
                    background: unpaidOpen ? "#F9EFF4" : "transparent",
                    color: unpaidOpen ? "#B0567E" : "#8C8188",
                  }}
                >
                  미결제 예약
                </Link>
              )}
            </Fragment>
          );
        })}
          </Fragment>
        ))}
      </nav>

      <div
        style={{
          marginTop: "auto", borderTop: "1px solid var(--wb-line)", padding: "14px 6px 16px", flexShrink: 0,
          display: "flex", flexDirection: "column", flexWrap: "wrap", gap: "10px 24px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "#8C8188" }}>
          <span>이번 달 결제 확정</span>
          <span style={{ color: "#B0567E", fontWeight: 700 }}>{confirmedCount}건</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "#8C8188" }}>
          <span>확정 금액</span>
          <span style={{ color: "#B0567E", fontWeight: 700 }}>{monthAmount}</span>
        </div>
      </div>
    </aside>
  );
}
