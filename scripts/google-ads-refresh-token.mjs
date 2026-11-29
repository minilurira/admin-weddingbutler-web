// Google 광고 갱신 토큰(refresh token) 발급. 이 컴퓨터에서만 실행한다.
//   node scripts/google-ads-refresh-token.mjs [~/Downloads/client_secret_....json]
// 브라우저에서 광고 계정 사용자로 로그인·동의하면, 토큰을 화면에 찍지 않고 클립보드에 복사한다.
import { createServer } from "node:http";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";

// 경로를 안 넣으면 다운로드 폴더의 가장 최근 client_secret_*.json 을 쓴다
const downloads = join(homedir(), "Downloads");
const file = process.argv[2] ?? readdirSync(downloads).filter((n) => /^client_secret_.*\.json$/.test(n)).map((n) => join(downloads, n)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
if (!file) { console.error("다운로드 폴더에 client_secret_*.json 파일이 없습니다. OAuth 데스크톱 클라이언트 JSON 경로를 넣어 주세요."); process.exit(1); }
console.log("사용할 파일:", file);
const client = JSON.parse(readFileSync(file, "utf8")).installed;
if (!client?.client_id || !client?.client_secret) { console.error("데스크톱 앱 유형의 클라이언트 JSON이 아닙니다."); process.exit(1); }

const state = randomBytes(16).toString("hex");
let redirect = "";
const server = createServer(async (req, res) => {
  const q = new URL(req.url, redirect).searchParams;
  if (q.get("state") !== state) { res.writeHead(404).end(); return; }
  const done = (msg, code) => { res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end(msg); console.log(msg); server.close(); process.exitCode = code; };
  if (!q.get("code")) return done(`동의하지 않았습니다: ${q.get("error") ?? ""}`, 1);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code: q.get("code"), client_id: client.client_id, client_secret: client.client_secret, redirect_uri: redirect }),
  });
  const data = await r.json();
  if (!data.refresh_token) return done(`갱신 토큰을 받지 못했습니다: ${data.error ?? r.status}`, 1);
  execFileSync("pbcopy", { input: data.refresh_token });
  done("완료: 갱신 토큰을 클립보드에 복사했습니다. Vercel의 GOOGLE_ADS_REFRESH_TOKEN 칸에 붙여넣으세요.", 0);
});
server.listen(0, "127.0.0.1", () => {
  redirect = `http://127.0.0.1:${server.address().port}`;
  const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({ client_id: client.client_id, redirect_uri: redirect, response_type: "code", scope: "https://www.googleapis.com/auth/adwords", access_type: "offline", prompt: "consent", state });
  console.log("브라우저에서 로그인하고 허용해 주세요. 창이 안 열리면 아래 주소를 여세요.\n" + url);
  execFileSync("open", [url]);
});
