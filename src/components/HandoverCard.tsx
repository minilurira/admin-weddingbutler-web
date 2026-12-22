"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveHandoverByAdmin, sendHandoverRequestNow } from "@/lib/guestbookActions";
import type { HandoverPerson } from "@/lib/handover";
import { useToast } from "./ToastContext";

const input: React.CSSProperties = { border: 0, background: "#F6F3F5", borderRadius: 10, padding: "9px 12px", fontSize: 14, color: "#1E1A1C", minWidth: 0, width: "100%", boxSizing: "border-box" };
const btn: React.CSSProperties = { border: "1px solid #E4DCE0", background: "#fff", color: "#5E5459", borderRadius: 10, padding: "7px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer" };

function phoneLabel(d: string) {
  return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d;
}

/** 예약 상세의 "축의금 인계받을 분" 카드. 신랑신부가 축의 기록 주소에서 입력한 값을 보여 주고, 관리자가 고칠 수 있다. */
export default function HandoverCard({ reservationId, people, savedAt, card }: { reservationId: string; people: HandoverPerson[]; savedAt: string; card: React.CSSProperties }) {
  const toast = useToast();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(people);
  const filled = people.some((p) => p.name);

  async function sendRequest() {
    if (!window.confirm("고객에게 인계받을 분 입력 안내를 보낼까요?")) return;
    setBusy(true);
    try {
      toast((await sendHandoverRequestNow(reservationId)).message);
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "보내지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function set(i: number, key: "name" | "relation" | "phone", value: string) {
    setDraft((d) => d.map((p, j) => (j === i ? { ...p, [key]: value } : p)));
  }

  async function save() {
    setBusy(true);
    try {
      const res = await saveHandoverByAdmin(reservationId, draft);
      toast(res.message);
      setEditing(false);
      router.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={card}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, flex: 1 }}>축의금 인계받을 분</h2>
        {!editing && !people.every((p) => p.name) && (
          <button type="button" style={btn} disabled={busy} onClick={sendRequest}>입력 안내 보내기</button>
        )}
        {!editing && (
          <button type="button" style={btn} onClick={() => { setDraft(people); setEditing(true); }}>
            {filled ? "고치기" : "직접 입력"}
          </button>
        )}
      </div>
      <p style={{ margin: "0 0 12px", fontSize: 12.5, color: "#A79BA1" }}>
        신랑신부가 축의 기록 주소에서 예식 시작 전까지 입력해요. 예식 7일 전에 미입력이면 입력 안내가 자동으로 가요.{savedAt ? ` 마지막 저장 ${savedAt}` : ""}
      </p>

      {!editing && (
        <div style={{ display: "grid", gap: 8 }}>
          {people.map((p, i) => (
            <div key={i} style={{ padding: "10px 12px", borderRadius: 12, background: "#F8F6F7", fontSize: 13.5, color: "#413A3E" }}>
              {p.side && <b style={{ marginRight: 8, color: "#8A3F61" }}>{p.side}</b>}
              {p.name ? (
                <>
                  <b>{p.name}</b>
                  {p.relation && <span style={{ color: "#6E646A" }}> ({p.relation})</span>}
                  {p.phone && <a href={`tel:${p.phone}`} style={{ marginLeft: 8, color: "#B0567E", textDecoration: "none" }}>{phoneLabel(p.phone)}</a>}
                </>
              ) : (
                <span style={{ color: "#A8416C", fontWeight: 700 }}>미입력</span>
              )}
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div style={{ display: "grid", gap: 12 }}>
          {draft.map((p, i) => (
            <div key={i} style={{ display: "grid", gap: 6 }}>
              {p.side && <div style={{ fontSize: 13, fontWeight: 800, color: "#8A3F61" }}>{p.side}</div>}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 6 }}>
                <input value={p.name} onChange={(e) => set(i, "name", e.target.value)} placeholder="이름" maxLength={20} style={input} />
                <input value={p.relation} onChange={(e) => set(i, "relation", e.target.value)} placeholder="관계 (예: 신랑 부친)" maxLength={20} style={input} />
                <input value={p.phone} onChange={(e) => set(i, "phone", e.target.value.replace(/[^0-9-]/g, ""))} inputMode="tel" placeholder="휴대폰 번호" style={input} />
              </div>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" disabled={busy} onClick={save} style={{ ...btn, background: "#B0567E", borderColor: "#B0567E", color: "#fff" }}>{busy ? "저장 중…" : "저장"}</button>
            <button type="button" disabled={busy} onClick={() => setEditing(false)} style={btn}>취소</button>
          </div>
        </div>
      )}
    </section>
  );
}
