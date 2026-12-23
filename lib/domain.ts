// 화면·서버가 함께 쓰는 도메인 정의 (docs/PRD.md 4·6·8장)

export const AREA_KEYS = [
  "target_users",
  "problem",
  "features",
  "user_flow",
  "data",
  "auth",
  "payment",
  "integrations",
  "design",
] as const;

export type AreaKey = (typeof AREA_KEYS)[number];

export const AREA_LABELS: Record<AreaKey, string> = {
  target_users: "대상 사용자",
  problem: "핵심 문제",
  features: "핵심 기능",
  user_flow: "사용자 흐름",
  data: "저장할 데이터",
  auth: "로그인·권한",
  payment: "결제",
  integrations: "외부 연동",
  design: "디자인 톤",
};

export type CoverageStatus = "empty" | "partial" | "done";
export type Coverage = Record<AreaKey, CoverageStatus>;

export type IdeaSummary = {
  title: string;
  one_liner: string;
  final_changes: string[];
} & Record<AreaKey, string>;

export type ProjectStatus = "interviewing" | "final_check" | "done";
export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  interviewing: "인터뷰 중",
  final_check: "최종 확인 중",
  done: "완료",
};
// 내 프로젝트 보기 방식 (우주 / 목록). 고른 보기는 쿠키에 기억해 새로고침해도 깜빡이지 않게 한다.
export type ProjectsViewMode = "space" | "list";
export const PROJECTS_VIEW_COOKIE = "prd_projects_view";
export type Phase = "interview" | "final_check";
export type DocKind = "prd" | "tasks" | "claude_md";
export type DocStatus = "generating" | "ready" | "failed";

export const DOC_KINDS: DocKind[] = ["prd", "tasks", "claude_md"];

export const DOC_LABELS: Record<DocKind, string> = {
  prd: "PRD",
  tasks: "작업 단계",
  claude_md: "CLAUDE.md",
};

// 내려받을 때의 파일 이름과 zip 안의 위치
export const DOC_FILES: Record<DocKind, { name: string; zipPath: string }> = {
  prd: { name: "PRD.md", zipPath: "docs/PRD.md" },
  tasks: { name: "TASKS.md", zipPath: "docs/TASKS.md" },
  claude_md: { name: "CLAUDE.md", zipPath: "CLAUDE.md" },
};

// 빌드 프롬프트를 어느 서비스 기준으로 쓸지. 문서(PRD·TASKS·CLAUDE.md)는 같고 프롬프트와 준비 안내만 달라진다.
// 잠금 해제(크레딧 1건)하면 둘 다 쓸 수 있다.
export type BuildTarget = "supabase" | "cloudflare";
export const BUILD_TARGETS: BuildTarget[] = ["supabase", "cloudflare"];
export const BUILD_TARGET_LABELS: Record<BuildTarget, string> = { supabase: "Supabase", cloudflare: "Cloudflare" };
export const BUILD_TARGET_DESCRIPTIONS: Record<BuildTarget, string> = {
  supabase: "DB·로그인을 Supabase로 만들어요",
  cloudflare: "서버·DB·파일 저장을 Cloudflare로 만들어요",
};

// 결과 화면에서 복사해 붙여 넣는 빌드 프롬프트.
// Supabase 프로젝트는 사용자가 폴더와 같은 이름으로 미리 만들어 둔다 (components/results/build-prompt.tsx 의 가이드).
export const BUILD_PROMPTS: Record<BuildTarget, string> = {
  supabase: `먼저 CLAUDE.md, docs/PRD.md, docs/TASKS.md를 읽고 만들 서비스를 파악해 줘. 이번 작업은 '한 번에 완성' 방식이야.

[진행 방식]
- docs/TASKS.md의 첫 단계부터 마지막 단계까지 순서대로 쭉 이어서 만들어. 단계가 넘어갈 때 내 확인을 기다리지 마.
- 문서에 "먼저 물어봐", "확인받기"라고 적힌 곳도 이번에는 멈추지 말고 네가 정해서 진행해.
- 아직 정해지지 않은 사항은 무료로 쓸 수 있는 가장 단순한 방법을 골라. 무엇을 왜 골랐는지는 DECISIONS.md에 남겨.

[데이터베이스]
- Supabase MCP로 DB를 직접 만들어. 이 폴더와 이름이 같은 Supabase 프로젝트를 써.
- DB에 적용한 SQL은 supabase/migrations 폴더에도 마이그레이션 파일로 똑같이 저장해.

[검사]
- 한 단계를 마칠 때마다 npm run build를 실행해. 에러가 나면 스스로 원인을 찾아 고치고, 빌드가 통과한 다음에 넘어가.

[API 키]
- API 키가 있어야 동작하는 기능은 가짜 데이터나 가짜 응답으로 흉내 내지 마.
- 키가 없어서 끝내지 못한 부분은 모아 뒀다가, 작업이 다 끝나면 "키 필요" 목록으로 알려 줘.`,
  cloudflare: `docs/PRD.md와 CLAUDE.md를 읽어. 이번엔 '자동 완성 모드'로 진행해.
PRD나 CLAUDE.md에 Supabase 기준으로 적힌 부분(DB, Auth, Storage)은 Cloudflare 기준(D1, Better Auth, R2)으로 바꿔서 진행하고, 바꾼 내용은 마지막에 보고해.

이 컴퓨터는 이미 npx wrangler login 해놨어.

Cloudflare Workers로 docs/PRD.md에 정리된 서비스를 만들어줘.
프로젝트는 아래 명령으로 만들어:
npm create cloudflare@latest -- [프로젝트이름] --type=hello-world --lang=ts --git --no-deploy
npx wrangler dev로 로컬에서 뜨는 것까지 확인해줘.
그래도 명령어 실행 중에 선택지를 묻는 화면이 나와서 진행이 안 되면, 나한테 직접 칠 명령어를 알려줘.

DB는 npx wrangler d1 create로 만들고, binding 이름은 DB로 wrangler.jsonc에 연결해.
테이블은 npx wrangler d1 migrations create로 migrations/ 폴더에 마이그레이션 파일을 만들어서 관리하고,
npx wrangler d1 migrations apply로 local과 remote 둘 다 적용해.
SQL은 D1(SQLite) 문법으로 쓰고, 쿼리는 꼭 prepare().bind() 방식으로 써.

비밀키는 코드에 쓰지 말고 .dev.vars에 이름만 넣어두고, .dev.vars는 .gitignore에 추가해.
API 키가 없어서 못 하는 부분은 가짜로 만들지 말고 "키 필요" 목록으로 마지막에 보고해. 각 키를 어디서 받는지, wrangler secret put 명령어까지 같이 적어줘.

각 단계가 끝나면 검사를 돌리고 에러는 직접 고쳐.
- package.json에 build 스크립트가 있으면 npm run build
- 없으면 npx tsc --noEmit 과 npx wrangler deploy --dry-run`,
};

// Supabase 가 안내하는 MCP 서버 주소 (OAuth 로그인으로 연결)
export const SUPABASE_MCP_URL = "https://mcp.supabase.com/mcp";

export const TOOLS = [
  { value: "claude_code", label: "클로드 코드" },
  { value: "cursor", label: "커서" },
  { value: "other", label: "기타 AI 코딩 도구" },
] as const;
export type ToolValue = (typeof TOOLS)[number]["value"];

export const EXPERIENCES = [
  { value: "first", label: "처음이에요" },
  { value: "some", label: "1~3번 만들어 봤어요" },
  { value: "often", label: "자주 만들어요" },
] as const;
export type ExperienceValue = (typeof EXPERIENCES)[number]["value"];

export function toolLabel(value: string | null | undefined) {
  return TOOLS.find((t) => t.value === value)?.label ?? "클로드 코드";
}

// 문장 안에 넣을 도구 이름 ("기타"는 문장에 어울리게)
export function toolName(value: string | null | undefined) {
  return value === "other" ? "AI 코딩 도구" : toolLabel(value);
}

// 진행 중인 AI 를 멈추는 방법
export function toolStopHint(value: string | null | undefined) {
  if (value === "cursor") return "정지 버튼을 누르면 멈춰요.";
  if (value === "other") return "도구의 정지 버튼을 누르면 멈춰요.";
  return "Esc를 누르면 멈춰요.";
}

export function experienceLabel(value: string | null | undefined) {
  return EXPERIENCES.find((e) => e.value === value)?.label ?? "선택 안 함";
}

// 인터뷰 규칙 (PRD F1)
export const MIN_QUESTIONS = 5;
export const MAX_QUESTIONS = 10;
export const DONT_KNOW_MESSAGE = "잘 모르겠어요. 추천해 주세요.";

// 요금·제한 (PRD 8·9장)
// 인터뷰·PRD 생성은 무료(PRD 는 하루 PRD_PER_DAY 개까지). 잠금 해제(크레딧 1건) 전에는 PRD 앞 3장(개요·대상 사용자·핵심 기능)만 보여 준다.
export const PRD_PREVIEW_SECTIONS = 3;
// 처음 가입하면 주는 크레딧 수 — 화면 안내 문구만 이 값을 읽는다.
// 실제 지급은 DB 기본값(profiles.credits)이 한다(supabase/migrations/20261213000000_signup_credit_1.sql). 수를 바꾸면 둘을 함께 바꾼다.
export const SIGNUP_CREDITS = 1;
export const REWRITES_PER_CREDIT = 3;
export const MESSAGES_PER_MINUTE = 20;
export const MAX_MESSAGES_PER_PROJECT = 80;
export const MAX_INPUT_LENGTH = 2000;

// 남용 방지 (lib/rate-limit.ts). 로그인 안 한 사용자는 쿠키를 지우면 새 사람이 되므로 IP 로 센다.
export const GUEST_PROJECTS_PER_10_MIN = 5;
export const GUEST_TURNS_PER_10_MIN = 30;
// 로그인 계정의 하루(한국 시간) PRD 생성 수. 개발자 계정은 제외
export const PRD_PER_DAY = 10;

// 회원 탈퇴 화면에서 직접 입력해야 하는 글자 (실수로 누르는 것 막기, app/api/account)
export const DELETE_CONFIRM_WORD = "탈퇴";

// 개발자 계정의 다시 쓰기 남은 횟수 (사실상 무제한)
export const UNLIMITED_REWRITES = 9999;
export function rewritesLeftLabel(left: number) {
  return left >= UNLIMITED_REWRITES ? "무제한" : `${left}회 남음`;
}

// 개발자 도구: 한 번에 넣어 줄 수 있는 크레딧 수
export const MAX_GRANT_CREDITS = 100;

export const PRODUCTS = {
  // title: 화면에 보이는 상품 이름, name: 결제창 주문명
  credit_1: { credits: 1, amount: 3900, title: "Spark", name: "dot.PRD Spark · 크레딧 1건" },
  credit_3: { credits: 3, amount: 9900, title: "Glow", name: "dot.PRD Glow · 크레딧 3건" },
  credit_5: { credits: 5, amount: 14900, title: "Burst", name: "dot.PRD Burst · 크레딧 5건" },
} as const;
export type ProductKey = keyof typeof PRODUCTS;
// 요금 안내·구매 화면에서 강조하는 상품
export const BEST_PRODUCT: ProductKey = "credit_3";

export function emptyCoverage(): Coverage {
  return Object.fromEntries(AREA_KEYS.map((k) => [k, "empty"])) as Coverage;
}

export function emptySummary(): IdeaSummary {
  return {
    title: "",
    one_liner: "",
    final_changes: [],
    ...(Object.fromEntries(AREA_KEYS.map((k) => [k, ""])) as Record<AreaKey, string>),
  };
}

// DB의 json 컬럼은 비어 있거나 일부만 있을 수 있어 항상 기본값과 합친다.
export function normalizeCoverage(raw: unknown): Coverage {
  const base = emptyCoverage();
  if (raw && typeof raw === "object") {
    for (const key of AREA_KEYS) {
      const v = (raw as Record<string, unknown>)[key];
      if (v === "empty" || v === "partial" || v === "done") base[key] = v;
    }
  }
  return base;
}

export function normalizeSummary(raw: unknown): IdeaSummary {
  const base = emptySummary();
  if (raw && typeof raw === "object") {
    const r = raw as Record<string, unknown>;
    if (typeof r.title === "string") base.title = r.title;
    if (typeof r.one_liner === "string") base.one_liner = r.one_liner;
    if (Array.isArray(r.final_changes)) {
      base.final_changes = r.final_changes.filter((x): x is string => typeof x === "string");
    }
    for (const key of AREA_KEYS) {
      if (typeof r[key] === "string") base[key] = r[key] as string;
    }
  }
  return base;
}

export function filledAreaCount(coverage: Coverage) {
  return AREA_KEYS.filter((k) => coverage[k] === "done").length;
}

export type ProjectRow = {
  id: string;
  user_id: string | null;
  guest_token: string | null;
  title: string | null;
  idea: string;
  tool: string;
  experience: string | null;
  status: ProjectStatus;
  coverage: unknown;
  summary: unknown;
  unlocked: boolean;
  // PRD 미리보기 전(2026-10-28)에 무료로 받은 PRD: 잠금 해제 없이도 전체를 보여 준다
  prd_free: boolean;
  created_at: string;
  updated_at: string;
};

export type MessageRow = {
  id: number;
  project_id: string;
  role: "ai" | "user";
  content: string;
  options: unknown;
  phase: Phase;
  created_at: string;
};

export type DocumentRow = {
  id: string;
  project_id: string;
  kind: DocKind;
  content: string;
  status: DocStatus;
  rewrite_count: number;
  updated_at: string;
};

// 브라우저로 보내는 형태
export type ChatMessage = {
  id: number;
  role: "ai" | "user";
  content: string;
  options: string[];
  phase: Phase;
};

export function toChatMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    options: Array.isArray(row.options) ? row.options.filter((x): x is string => typeof x === "string") : [],
    phase: row.phase,
  };
}

export type ProjectView = {
  id: string;
  title: string;
  idea: string;
  tool: string;
  experience: string | null;
  status: ProjectStatus;
  coverage: Coverage;
  summary: IdeaSummary;
  unlocked: boolean;
  createdAt: string;
};

export function toProjectView(row: ProjectRow): ProjectView {
  const summary = normalizeSummary(row.summary);
  return {
    id: row.id,
    title: row.title || summary.title || row.idea.slice(0, 40),
    idea: row.idea,
    tool: row.tool,
    experience: row.experience,
    status: row.status,
    coverage: normalizeCoverage(row.coverage),
    summary,
    unlocked: row.unlocked,
    createdAt: row.created_at,
  };
}

// 인터뷰에서 AI가 이미 물어본 질문 수 = interview 단계의 AI 메시지 수
export function countQuestions(messages: Pick<ChatMessage, "role" | "phase">[]) {
  return messages.filter((m) => m.role === "ai" && m.phase === "interview").length;
}

// AI 가 추천 답변을 본문 끝에 목록으로 또 쓰면 버튼과 겹치므로 잘라 낸다 (스트리밍 중·저장 시 모두 사용).
const LIST_LINE = /^\s*(?:[-*•·]|\d+[.)])\s+/;
export function stripTrailingList(text: string) {
  const lines = text.replace(/\s+$/, "").split("\n");
  let end = lines.length;
  while (end > 0 && (LIST_LINE.test(lines[end - 1]) || !lines[end - 1].trim())) end--;
  // 목록만 있는 메시지라면 그대로 둔다
  if (end === 0 || end === lines.length) return text;
  return lines.slice(0, end).join("\n").trimEnd();
}

// 최종 확인 단계에서 "이대로 PRD 만들기" 버튼과 겹치는 추천 답변인지
const DUPLICATE_OF_BUTTON = /이대로|PRD ?만들|더 ?(이상 )?없|없어요|없습니다|좋아요$/;
export function duplicatesFinalButton(option: string) {
  return DUPLICATE_OF_BUTTON.test(option);
}
