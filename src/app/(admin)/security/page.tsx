import { detect } from "@/lib/intrusion";
import { listLogins, otpStats } from "@/lib/loginLog";

export const dynamic = "force-dynamic";

const when = (d: Date) => d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
const box: React.CSSProperties = { background: "#F8F6F7", borderRadius: 18, padding: "14px 16px", marginBottom: 18 };
const line: React.CSSProperties = { display: "flex", gap: 10, flexWrap: "wrap", padding: "8px 0", borderBottom: "1px solid #ECE8EA", fontSize: 13.5 };
const h2: React.CSSProperties = { fontSize: 16, margin: "0 0 8px" };

export default async function SecurityPage() {
  const [logins, otp] = await Promise.all([listLogins(), otpStats()]);
  const alerts = detect(logins);
  return (
    <main style={{ flex: 1, minWidth: 0, padding: "4px clamp(16px, 4vw, 28px) 48px" }}>
      <h1 style={{ margin: "0 0 10px", fontSize: 27, fontWeight: 800, letterSpacing: "-0.7px" }}>침입탐지</h1>
      <p style={{ margin: "0 0 18px", fontSize: 13.5, lineHeight: 1.7, color: "#6E646A" }}>
        어드민 로그인 시도와 인증번호 요청에서 이상 징후를 찾습니다. 로그인 기록은 이 화면이 생긴 뒤부터 90일간 남습니다. 모르는 징후가 있으면 바로 비밀번호를 바꿔 주세요.
      </p>

      <section style={box}>
        <h2 style={h2}>이상 징후 {alerts.length}건</h2>
        {alerts.length === 0 && <p style={{ fontSize: 14, color: "#8C8188" }}>발견된 징후가 없습니다.</p>}
        {alerts.slice(0, 50).map((a, i) => (
          <div key={i} style={line}>
            <b style={{ color: a.level === "위험" ? "#B4234A" : "#8A5A00" }}>{a.level}</b>
            <span>{when(a.at)}</span>
            <b>{a.title}</b>
            <span style={{ color: "#6E646A" }}>{a.detail}</span>
          </div>
        ))}
      </section>

      <section style={box}>
        <h2 style={h2}>최근 로그인 시도</h2>
        {logins.length === 0 && <p style={{ fontSize: 14, color: "#8C8188" }}>아직 기록이 없습니다.</p>}
        {logins.slice(-50).reverse().map((r, i) => (
          <div key={i} style={line}>
            <b style={{ color: r.ok ? "#2F7D4F" : "#B4234A" }}>{r.ok ? "성공" : "실패"}</b>
            <span>{when(r.createdAt)}</span>
            <b>{r.username}</b>
            <span>{r.ip}</span>
            <span style={{ color: "#8C8188", overflowWrap: "anywhere" }}>{r.ua}</span>
          </div>
        ))}
      </section>

      <section style={box}>
        <h2 style={h2}>어드민 비밀번호 찾기 요청 (최근 30일) {otp.resets.length}건</h2>
        {otp.resets.slice(0, 20).map((r, i) => (
          <div key={i} style={line}>
            <span>{when(r.at)}</span>
            <b>{r.id}</b>
            <span>인증번호 틀림 {r.wrong}번</span>
          </div>
        ))}
      </section>

      <section style={box}>
        <h2 style={h2}>고객 인증번호 (최근 30일)</h2>
        <p style={{ fontSize: 13.5, color: "#6E646A" }}>전체 {otp.total}건 · 한 번호에서 10번 이상 요청했거나 5번 이상 틀린 경우 {otp.heavy.length}곳</p>
        {otp.heavy.map((x, i) => (
          <div key={i} style={line}>
            <b>{x.phone}</b>
            <span>요청 {x.sends}번 · 틀림 {x.wrong}번</span>
          </div>
        ))}
      </section>
    </main>
  );
}
