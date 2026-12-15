/** 계좌번호 가림: 하이픈 첫 묶음과 뒤 4자리만 보이게 (예: 3333-01-1234567 → 3333-**-***4567). 하이픈이 없으면 앞 3자리·뒤 4자리. */
export function maskAccount(v: string): string {
  if (!v || v.startsWith("(")) return v;
  const digits = v.replace(/[^0-9]/g, "").length;
  const keepHead = v.includes("-") ? v.indexOf("-") : Math.min(3, Math.max(0, digits - 4));
  let seen = 0;
  return v.replace(/[0-9]/g, (d, i: number) => {
    seen += 1;
    return i < keepHead || seen > digits - 4 ? d : "*";
  });
}
