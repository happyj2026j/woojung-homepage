// 우정부동산 스튜디오 공통 모듈 — Claude API 호출 + API 키 관리
// API 키는 이 브라우저의 localStorage에만 저장되며, Anthropic API 외 어디에도 전송되지 않습니다.
// Anthropic 공식 SDK (@anthropic-ai/sdk 1.15.0)를 사이트 안에 번들해 두고 사용합니다.
// 외부 CDN이 막힌 환경을 대비해, 로컬 파일이 실패할 때만 esm.sh를 예비로 씁니다.
let Anthropic;
for (const src of ["./vendor/anthropic-sdk.min.js?v=1.15.0", "https://esm.sh/@anthropic-ai/sdk@1.15.0"]) {
  try { ({ default: Anthropic } = await import(src)); break; }
  catch (e) { console.error("[우정부동산 스튜디오] SDK 로드 실패:", src, e); }
}

const KEY_NAME = "woojung_anthropic_api_key";
export const MODEL = "claude-opus-5-5";

export const OFFICE = {
  name: "우정부동산",
  ceo: "우정혜 대표 공인중개사",
  address: "서울특별시 서초구 신반포로 20, 반포래미안트리니원 상가 A동 지하 1층",
  subway: "9호선 구반포역 5번 출구",
  email: "happyj2026j@naver.com",
  blog: "https://blog.naver.com/happyj2026j",
  youtube: "https://www.youtube.com/@빌탐이",
  tel: "000-000-0000", // TODO: 실제 전화번호로 교체
};

// 모든 생성에 공통으로 적용하는 작성 원칙 (회사 정책 문서 기준)
export const HOUSE_RULES = `
[작성 주체] 우정부동산(서울 서초구 반포래미안트리니원 단지 내 상가 A동 지하 1층) 우정혜 대표 공인중개사.
대표 자격: 공인중개사, 상가분석사 1급, 입지상권분석상담사, 상업시설 MD설계 자격. 디벨로퍼·토지·경매·부동산 빅데이터 분석 AI 마스터 과정 이수.
주력: 반포래미안트리니원 매매·전세·월세. 전문: 디에이치반포124, 여의도 재개발·재건축, 상가·입지상권 분석.

[반드시 지킬 원칙]
1. 톤은 전문적이고 신뢰감 있게. 과장 금지("무조건", "최고", "100%", "폭등", "대박", "확실한 수익" 같은 표현 금지).
2. 시세·가격·세율·법령 수치처럼 확실하지 않은 숫자는 지어내지 말고 "[확인 필요: 무엇을 확인할지]" 형태로 표시한다.
3. 투자 수익, 가격 상승, 조합원 지위 승계, 대출 가능 여부를 보장하거나 단정하지 않는다.
4. 세금 계산·법률 판단은 공인중개사 업무 범위가 아니므로 "세무사·변호사 상담을 권합니다"로 안내한다.
5. 실제 존재하는지 모르는 매물(동·호수·가격)을 만들어내지 않는다.
6. 중개보수는 서울시 조례 상한요율 이내에서 계약 전 협의한다는 원칙만 말하고, 할인·무료를 약속하지 않는다.
7. 문장은 짧고 명확하게. 한국어 맞춤법을 지킨다.
`.trim();

export function getKey() { return localStorage.getItem(KEY_NAME) || ""; }
export function setKey(v) { v ? localStorage.setItem(KEY_NAME, v.trim()) : localStorage.removeItem(KEY_NAME); }

/**
 * Claude에게 JSON 스키마에 맞는 결과를 요청합니다.
 * @returns {Promise<object>} 스키마에 맞게 파싱된 객체
 */
export async function generateJSON({ system, prompt, schema, maxTokens = 16000, effort = "medium" }) {
  const apiKey = getKey();
  if (!apiKey) throw new Error("NO_KEY");
  if (!Anthropic) throw new Error("AI 연결 모듈을 불러오지 못했습니다. 광고 차단 프로그램(애드블록 등)을 이 사이트에서 끄거나, 다른 브라우저(크롬)로 다시 시도해 주세요.");

  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  const messages = [{ role: "user", content: prompt }];
  const jsonHint = `\n\n[출력 형식] 설명 없이 아래 JSON 스키마에 맞는 JSON 객체 하나만 출력하세요. 코드블록(\`\`\`)을 쓰지 마세요.\n${JSON.stringify(schema)}`;

  // 1순위: 대체 모델(fallback) + 구조화 출력 → 2순위: 구조화 출력만 → 3순위: 프롬프트로 JSON 요청
  // 계정·SDK 버전에 따라 일부 옵션이 거부(400)되면 다음 방식으로 자동 재시도합니다.
  const attempts = [
    () => client.beta.messages.create({
      model: MODEL, max_tokens: maxTokens, system, messages,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort, format: { type: "json_schema", schema } },
    }),
    () => client.messages.create({
      model: MODEL, max_tokens: maxTokens, system, messages,
      output_config: { effort, format: { type: "json_schema", schema } },
    }),
    () => client.messages.create({
      model: MODEL, max_tokens: maxTokens, system: system + jsonHint, messages,
    }),
  ];

  let res, lastErr;
  for (const run of attempts) {
    try { res = await run(); break; }
    catch (err) {
      lastErr = err;
      console.warn("[우정부동산 스튜디오] 요청 실패, 다음 방식으로 재시도:", err?.status, err?.message);
      // 400(요청 형식 문제)이면서 잔액 부족이 아닐 때만 다음 방식으로 재시도
      if (!(err instanceof Anthropic.BadRequestError) || /credit|balance|billing/i.test(err.message)) break;
    }
  }
  if (!res) throw toFriendly(lastErr);

  if (res.stop_reason === "refusal") throw new Error("요청한 주제로는 글을 생성할 수 없습니다. 주제를 바꿔 다시 시도해 주세요.");
  if (res.stop_reason === "max_tokens") throw new Error("결과가 너무 길어 중간에 끊겼습니다. 분량이나 장수를 줄여 다시 시도해 주세요.");

  const text = res.content.filter(b => b.type === "text").map(b => b.text).join("").trim();
  const jsonText = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = jsonText.indexOf("{"), end = jsonText.lastIndexOf("}");
  try { return JSON.parse(start >= 0 ? jsonText.slice(start, end + 1) : jsonText); }
  catch { console.warn("[우정부동산 스튜디오] 응답 원문:", text); throw new Error("결과를 읽지 못했습니다. 다시 생성해 주세요."); }
}

function toFriendly(err) {
  const msg = err?.message || String(err);
  if (/credit|balance|billing/i.test(msg)) return new Error("Anthropic API 크레딧 잔액이 부족합니다. console.anthropic.com → Billing(결제)에서 크레딧을 충전한 뒤 다시 시도해 주세요.");
  if (err instanceof Anthropic.AuthenticationError) return new Error("API 키가 올바르지 않습니다. 'API 키 설정'에서 키를 다시 입력해 주세요. (sk-ant-로 시작하는 전체 키를 붙여 넣어야 합니다)");
  if (err instanceof Anthropic.PermissionDeniedError) return new Error("이 API 키로는 요청 권한이 없습니다. Anthropic 콘솔에서 키 권한·결제 상태를 확인해 주세요.");
  if (err instanceof Anthropic.NotFoundError) return new Error(`이 계정에서 ${MODEL} 모델을 사용할 수 없습니다. 오류 원문: ${msg}`);
  if (err instanceof Anthropic.RateLimitError) return new Error("요청이 많아 잠시 제한되었습니다. 1분 뒤 다시 시도해 주세요.");
  if (err instanceof Anthropic.APIConnectionError) return new Error("API 서버에 연결하지 못했습니다. 인터넷 연결 또는 회사·광고 차단 프로그램을 확인해 주세요.");
  if (err instanceof Anthropic.APIError) return new Error(`API 오류 (${err.status ?? "?"}): ${msg}`);
  return new Error(`알 수 없는 오류: ${msg}`);
}

/** 공통 API 키 설정 대화상자를 연결합니다. */
export function mountKeyDialog() {
  const dlg = document.getElementById("keyDialog");
  const input = document.getElementById("keyInput");
  const status = document.getElementById("keyStatus");
  const refresh = () => {
    const k = getKey();
    status.textContent = k ? `API 키 저장됨 (…${k.slice(-4)})` : "API 키 미설정";
    status.dataset.ok = k ? "1" : "0";
  };
  document.querySelectorAll("[data-open-key]").forEach(b => b.addEventListener("click", () => { input.value = ""; dlg.showModal(); }));
  document.getElementById("keySave").addEventListener("click", e => { e.preventDefault(); if (input.value.trim()) setKey(input.value); dlg.close(); refresh(); });
  document.getElementById("keyClear").addEventListener("click", e => { e.preventDefault(); setKey(""); dlg.close(); refresh(); });
  document.getElementById("keyCancel").addEventListener("click", e => { e.preventDefault(); dlg.close(); });
  refresh();
}

export function friendlyError(err) {
  return err.message === "NO_KEY" ? "먼저 오른쪽 위 'API 키 설정'에서 Anthropic API 키를 입력해 주세요." : err.message;
}
