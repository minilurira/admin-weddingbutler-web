import assert from "node:assert";
import { detect, type LoginRow } from "./intrusion";

const t = (min: number) => new Date(Date.UTC(2026, 11, 15, 3, min)); // 12:00 KST
const row = (min: number, ok: boolean, ip = "1.1.1.1"): LoginRow => ({ username: "u", ok, ip, ua: "", createdAt: t(min) });

assert.deepEqual(detect([row(0, true), row(1, false), row(2, true)]), []);
const attack = detect([row(0, true), ...[1, 2, 3, 4, 5].map((m) => row(m, false, "9.9.9.9")), row(6, true, "9.9.9.9")]).map((a) => a.title).sort();
assert.deepEqual(attack, ["로그인 반복 실패", "실패 반복 뒤 로그인 성공", "처음 보는 위치에서 로그인"]);
assert.equal(detect([{ ...row(0, true), createdAt: new Date(Date.UTC(2026, 11, 15, 18, 0)) }])[0].title, "새벽(0~6시) 로그인");
console.log("intrusion check OK");
