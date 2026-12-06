"use client";

import { useEffect, useState } from "react";
import { useIsMobile } from "@/lib/useIsMobile";

/** PC(≥900)에서는 펼치고 휴대폰·폴드에서는 접어 둔 채로 시작하는 접이식 영역 */
export default function CollapseOnPhone({ title, children }: { title: string; children: React.ReactNode }) {
  const mobile = useIsMobile();
  const [open, setOpen] = useState(true);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched) setOpen(!mobile);
  }, [mobile, touched]);
  return (
    <section>
      <button
        type="button"
        onClick={() => { setTouched(true); setOpen((v) => !v); }}
        aria-expanded={open}
        style={{ display: "flex", alignItems: "center", gap: 6, border: 0, background: "transparent", padding: 0, margin: "6px 0 12px", fontSize: 15, fontWeight: 800, color: "#1E1A1C", cursor: "pointer" }}
      >
        {title} <span style={{ fontSize: 11, color: "#8C8188" }}>{open ? "▲ 접기" : "▼ 펼치기"}</span>
      </button>
      {open && children}
    </section>
  );
}
