import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "..", ".agent-token");

/** 처음 실행할 때 접속 토큰을 만들어 이 폴더에 저장한다. 웹 설정 화면에 이 값을 붙여 넣는다. */
export function loadToken() {
  if (process.env.AGENT_TOKEN) return process.env.AGENT_TOKEN;
  if (existsSync(FILE)) {
    const t = readFileSync(FILE, "utf8").trim();
    if (t.length >= 16) return t;
  }
  const t = randomBytes(18).toString("base64url");
  writeFileSync(FILE, t + "\n", { mode: 0o600 });
  return t;
}
