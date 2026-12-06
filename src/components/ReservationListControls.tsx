"use client";

import { useState } from "react";
import SpecialLinkPanel from "./SpecialLinkPanel";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { DEFAULT_PLAN, PAYMENT_TYPES, PLANS, SIDES, SPECIAL_PLAN, eventDiscount, paymentLinkDefaultAmount, won, type PaymentType } from "@/lib/pricing";
import { bookedTimes, createReservation } from "@/lib/actions";
import { TIME_SLOTS, toNum } from "@/lib/format";
import { useToast } from "./ToastContext";
import { useIsMobile } from "@/lib/useIsMobile";

const FILTERS = ["전체", "신규요청", "확정", "취소"];

const EMPTY_FORM = {
  customer: "", couple: "", side: "", phone: "", date: "", time: "", venueLabel: "", guestsLabel: "", memo: "", requestedPlan: DEFAULT_PLAN, paymentType: "",
};

export default function ReservationListControls({ currentFilter, counts }: { currentFilter: string; counts: Record<string, number> }) {
  const mobile = useIsMobile();
  const router = useRouter();
  const searchParams = useSearchParams();
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"normal" | "special">("normal");
  const [saving, setSaving] = useState(false);
  const [sendLink, setSendLink] = useState(false);
  const [linkAmount, setLinkAmount] = useState("");
  const [linkDays, setLinkDays] = useState("3");
  const [form, setForm] = useState<{
    customer: string; couple: string; side: string; phone: string; date: string; time: string; venueLabel: string; guestsLabel: string; memo: string; requestedPlan: string; paymentType: string;
  }>(EMPTY_FORM);
  const [booked, setBooked] = useState<string[]>([]);

  async function onDateChange(date: string) {
    setForm((f) => ({ ...f, date }));
    setBooked(date ? await bookedTimes(date) : []);
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setBooked([]);
    setSendLink(false);
    setLinkAmount("");
    setLinkDays("3");
  }

  function filterHref(label: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("id");
    if (label === "전체") params.delete("filter");
    else params.set("filter", label);
    return `/reservations?${params.toString()}`;
  }

  async function onSubmit() {
    if (!form.customer.trim() || !form.phone.trim()) {
      showToast("고객명과 연락처를 입력해 주세요.");
      return;
    }
    if (!form.date) {
      showToast("예식 날짜를 골라 주세요.");
      return;
    }
    const amount = linkAmount ? toNum(linkAmount) : paymentLinkDefaultAmount(form.requestedPlan, form.paymentType, form.date);
    if (sendLink && !window.confirm(`등록하고 ${form.customer.trim()} 님(${form.phone.trim()})에게 ${won(amount)} 결제 링크를 보낼까요?`)) return;
    setSaving(true);
    const res = await createReservation({
      ...form,
      paymentLink: sendLink ? { amount, days: toNum(linkDays) || 3 } : undefined,
    });
    setSaving(false);
    setOpen(false);
    resetForm();
    showToast(res.linkMessage ? `새 예약을 등록했습니다. ${res.linkMessage}` : "새 예약이 등록되었습니다.");
    router.push(`/reservations?id=${res.id}`);
  }

  const inputStyle: React.CSSProperties = { border: 0, background: "#F6F3F5", borderRadius: 12, padding: "12px 14px", fontSize: 13.5, color: "#1E1A1C", width: "100%", boxSizing: "border-box" };

  return (
    <>
      {/* 제목 줄: 예약 N건 · 새 예약 */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, margin: "6px 0 14px" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.4px" }}>예약</span>
          <span style={{ fontSize: 14, fontWeight: 700, color: "#B0567E" }}>{counts["전체"] ?? 0}건</span>
        </div>
        <button onClick={() => setOpen(true)} style={{ height: 40, padding: "0 16px", border: 0, borderRadius: 12, background: "#B0567E", color: "#fff", fontSize: 13.5, fontWeight: 700, cursor: "pointer", boxShadow: "0 2px 6px rgba(176,86,126,0.25)" }}>
          + 새 예약
        </button>
      </div>

      {/* 상태 필터: 회색 바 안의 탭 */}
      <div style={{ display: "flex", gap: 4, padding: 4, marginBottom: 14, borderRadius: 14, background: "#F4F1F3", overflowX: "auto" }}>
        {FILTERS.map((label) => {
          const active = currentFilter === label;
          return (
            <Link
              key={label}
              href={filterHref(label)}
              style={{
                flex: mobile ? "0 0 auto" : "1 1 0", minWidth: 0, height: 38, padding: "0 12px", borderRadius: 10,
                display: "flex", alignItems: "center", justifyContent: "center", gap: 5, whiteSpace: "nowrap",
                background: active ? "#FFFFFF" : "transparent",
                boxShadow: active ? "0 1px 3px rgba(60,30,45,0.12)" : "none",
                color: active ? "#B0567E" : "#7A6F75",
                fontSize: 13.5, fontWeight: active ? 800 : 600,
              }}
            >
              {label === "신규요청" ? "신규" : label}
              <span style={{ fontSize: 12, fontWeight: 700, color: active ? "#B0567E" : "#A79BA1" }}>{counts[label] ?? 0}</span>
            </Link>
          );
        })}
      </div>

      {open && (
        <div style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(40,26,33,0.32)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }} onClick={() => setOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, maxHeight: "90vh", overflowY: "auto", background: "#FFFFFF", borderRadius: 18, padding: 24 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, margin: "0 0 18px" }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>{mode === "special" ? "스페셜 링크 만들기" : "새 예약 등록"}</h2>
            </div>
            <div style={{ display: "flex", gap: 4, padding: 3, borderRadius: 12, background: "#F4F1F3", marginBottom: 16 }}>
              {([["normal", "일반 예약"], ["special", "스페셜"]] as const).map(([k, t]) => (
                <button key={k} type="button" onClick={() => setMode(k)} style={{ flex: 1, height: 36, border: 0, borderRadius: 10, background: mode === k ? "#FFFFFF" : "transparent", color: mode === k ? "#B0567E" : "#6E646A", fontSize: 13.5, fontWeight: 700, cursor: "pointer", boxShadow: mode === k ? "0 1px 3px rgba(60,30,45,0.12)" : "none" }}>{t}</button>
              ))}
            </div>
            {mode === "special" ? <SpecialLinkPanel /> : (<>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                예약자(신부/신랑) <input style={inputStyle} value={form.couple} onChange={(e) => setForm((f) => ({ ...f, couple: e.target.value }))} placeholder="박준호 · 이서연" />
              </label>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                축의대 구분
                <select style={inputStyle} value={form.side} onChange={(e) => setForm((f) => ({ ...f, side: e.target.value }))}>
                  <option value="">미지정</option>
                  {SIDES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                고객명(대표) <input style={inputStyle} value={form.customer} onChange={(e) => setForm((f) => ({ ...f, customer: e.target.value }))} placeholder="이서연" />
              </label>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                연락처 <input style={inputStyle} value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} placeholder="010-0000-0000" />
              </label>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                예식 일시
                <div style={{ display: "flex", gap: 8 }}>
                  <input type="date" style={{ ...inputStyle, flex: "1.4 1 0" }} value={form.date} onChange={(e) => void onDateChange(e.target.value)} />
                  <select style={{ ...inputStyle, flex: "1 1 0" }} value={form.time} onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))}>
                    <option value="">시간 미정</option>
                    {TIME_SLOTS.map((t) => <option key={t} value={t}>{t}{booked.includes(t) ? " (예약 있음)" : ""}</option>)}
                  </select>
                </div>
                {booked.length > 0 && <span style={{ fontSize: 11.5, fontWeight: 500, color: "#A0632E" }}>이 날 예약: {booked.join(", ")}</span>}
              </label>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                예식장 <input style={inputStyle} value={form.venueLabel} onChange={(e) => setForm((f) => ({ ...f, venueLabel: e.target.value }))} placeholder="더채플앳청담 · 그랜드홀" />
              </label>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                예상 하객 <input style={inputStyle} value={form.guestsLabel} onChange={(e) => setForm((f) => ({ ...f, guestsLabel: e.target.value }))} placeholder="약 300명" />
              </label>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                요금제
                <select style={inputStyle} value={form.requestedPlan} onChange={(e) => setForm((f) => ({ ...f, requestedPlan: e.target.value }))}>
                  {PLANS.filter((p) => p.key !== SPECIAL_PLAN).map((p) => <option key={p.key} value={p.key}>{p.key} ({p.desc})</option>)}
                </select>
              </label>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                결제 방식
                <select style={inputStyle} value={form.paymentType} onChange={(e) => setForm((f) => ({ ...f, paymentType: e.target.value }))}>
                  <option value="">미지정</option>
                  {(Object.keys(PAYMENT_TYPES) as PaymentType[]).map((t) => <option key={t} value={t}>{PAYMENT_TYPES[t].name}</option>)}
                </select>
              </label>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14, borderRadius: 12, background: "#F9F4F7" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 700, color: "#7E3855" }}>
                  <input type="checkbox" checked={sendLink} onChange={(e) => setSendLink(e.target.checked)} />
                  결제 링크 보내기 <span style={{ fontSize: 12, fontWeight: 500, color: "#A79BA1" }}>등록 후 고객에게 알림톡으로</span>
                </label>
                {sendLink && (
                  <div style={{ display: "flex", gap: 10 }}>
                    <label style={{ flex: 2, fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                      청구 금액 (원)
                      <input
                        style={{ ...inputStyle, background: "#FFFFFF" }}
                        inputMode="numeric"
                        value={linkAmount}
                        onChange={(e) => setLinkAmount(e.target.value.replace(/[^0-9]/g, ""))}
                        placeholder={String(paymentLinkDefaultAmount(form.requestedPlan, form.paymentType, form.date))}
                      />
                    </label>
                    <label style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                      유효기간
                      <select style={{ ...inputStyle, background: "#FFFFFF" }} value={linkDays} onChange={(e) => setLinkDays(e.target.value)}>
                        {[1, 2, 3, 5, 7, 14].map((d) => <option key={d} value={d}>{d}일</option>)}
                      </select>
                    </label>
                  </div>
                )}
                {sendLink && (
                  <div style={{ fontSize: 12, color: "#8C8188", lineHeight: 1.5 }}>
                    비워 두면 {won(paymentLinkDefaultAmount(form.requestedPlan, form.paymentType, form.date))} ({form.paymentType === "full" ? "전액결제" : "예약금"}). 고객이 결제하면 결제한 금액에 자동으로 더해집니다.
                  </div>
                )}
              </div>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: "#6E646A", display: "flex", flexDirection: "column", gap: 6 }}>
                요청 사항 <textarea rows={3} style={{ ...inputStyle, resize: "vertical" }} value={form.memo} onChange={(e) => setForm((f) => ({ ...f, memo: e.target.value }))} />
              </label>
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button onClick={() => { setOpen(false); resetForm(); }} style={{ flex: 1, height: 48, border: 0, borderRadius: 12, background: "#F6F3F5", color: "#6E646A", fontSize: 14, fontWeight: 700 }}>취소</button>
              <button disabled={saving} onClick={onSubmit} style={{ flex: 1, height: 48, border: 0, borderRadius: 12, background: "#B0567E", color: "#fff", fontSize: 14, fontWeight: 700, opacity: saving ? 0.7 : 1 }}>등록</button>
            </div>
            </>)}
          </div>
        </div>
      )}
    </>
  );
}
