import { Check } from "lucide-react";
import { CopyButton, PromptBox } from "@/components/results/doc-body";
import {
  BUILD_PROMPTS,
  BUILD_TARGETS,
  BUILD_TARGET_DESCRIPTIONS,
  BUILD_TARGET_LABELS,
  SUPABASE_MCP_URL,
  toolName,
  toolStopHint,
  type BuildTarget,
} from "@/lib/domain";
import { cn } from "@/lib/utils";

const FOLDER_TREE = `내-프로젝트/
├── CLAUDE.md
└── docs/
    ├── PRD.md
    └── TASKS.md`;

// 프롬프트 탭 맨 위의 Supabase/Cloudflare 선택과 빌드 프롬프트. "확인 없이 끝까지"가 겁나지 않게 안전장치를 함께 보여 준다.
export function BuildPromptCard({
  tool,
  target,
  onTarget,
}: {
  tool: string;
  target: BuildTarget;
  onTarget: (next: BuildTarget) => void;
}) {
  const safeguards = [
    {
      title: "언제든 멈출 수 있어요",
      desc: `${toolStopHint(tool)} "이어서 진행해"라고 하면 다시 시작해요.`,
    },
    {
      title: "가짜로 채우지 않아요",
      desc: 'API 키(외부 서비스를 쓸 때 필요한 비밀번호)가 없어 못 만든 부분은 마지막에 "키 필요" 목록으로 알려 줘요.',
    },
    target === "supabase"
      ? {
          title: "AI가 정한 건 기록에 남아요",
          desc: "정해지지 않았던 부분을 어떻게 정했는지 DECISIONS.md에 적어요. 마음에 안 들면 바꿔 달라고 하면 돼요.",
        }
      : {
          title: "바꾼 내용을 알려 줘요",
          desc: "문서에 Supabase로 적힌 부분은 Cloudflare 방식으로 바꿔 만들고, 무엇을 바꿨는지 마지막에 보고해요.",
        },
    {
      title: "허락 요청은 그대로예요",
      desc: `파일을 고치거나 명령을 실행할 때 ${toolName(tool)}가 허락을 묻는 건 설정에 따라 그대로 떠요.`,
    },
  ];

  return (
    <section aria-labelledby="build-prompt-title">
      <h2
        id="build-prompt-title"
        className="break-keep font-display text-[30px] font-light leading-[1.3] tracking-[-0.03em]"
      >
        어디에 만들까요?
      </h2>
      <p className="mt-2 text-[14.5px] leading-[1.75] text-ink-2">
        하나를 고르고 아래 프롬프트를 복사해 붙여 넣으세요. 처음이면 &ldquo;이렇게 넣으세요&rdquo;대로 준비를 먼저 해
        주세요.
      </p>
      <div role="group" aria-label="빌드 프롬프트 선택" className="mt-5 grid grid-cols-2 gap-2.5">
        {BUILD_TARGETS.map((t) => {
          const on = target === t;
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => onTarget(t)}
              className={cn(
                "rounded-2xl border px-4 py-4 text-left sm:px-6 sm:py-5",
                on ? "border-foreground bg-foreground text-background" : "border-line-strong bg-background hover:border-foreground",
              )}
            >
              <span className="flex items-center justify-between gap-2 text-[18px] font-semibold tracking-[-0.02em] sm:text-[21px]">
                {BUILD_TARGET_LABELS[t]}
                <span
                  aria-hidden
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full border",
                    on ? "border-background bg-background text-foreground" : "border-line-strong",
                  )}
                >
                  {on && <Check className="size-3" strokeWidth={3} />}
                </span>
              </span>
              <span
                className={cn(
                  "mt-1.5 block break-keep text-[13px] leading-[1.6]",
                  on ? "text-background/70" : "text-muted-foreground",
                )}
              >
                {BUILD_TARGET_DESCRIPTIONS[t]}
              </span>
            </button>
          );
        })}
      </div>
      <PromptBox key={target} text={BUILD_PROMPTS[target]} fullHeight />

      <ul aria-label="안전장치" className="mt-[18px] grid gap-2 sm:grid-cols-2">
        {safeguards.map((s) => (
          <li key={s.title} className="rounded-xl border px-4 py-3.5">
            <b className="block text-sm font-semibold tracking-[-0.01em]">{s.title}</b>
            <p className="mt-1 text-[13px] leading-[1.65] text-muted-foreground">{s.desc}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const inlineCode = "rounded bg-muted px-1.5 py-px font-mono text-[0.86em] text-foreground";

// 터미널 명령·설정 파일처럼 그대로 붙여 넣을 글 (밝은 상자 + 복사)
function CodeBlock({ code }: { code: string }) {
  return (
    <div className="relative mt-2.5">
      <pre className="whitespace-pre-wrap break-words rounded-xl border bg-muted py-3.5 pl-[18px] pr-20 font-mono text-[12.5px] leading-[1.85] text-ink-2">
        {code}
      </pre>
      <CopyButton text={code} size="xs" className="absolute right-2 top-2 bg-background" />
    </div>
  );
}

// 도구마다 폴더를 여는 법과 MCP 를 붙이는 곳이 달라서 3번 안내만 도구에 맞춘다.
// 클로드 코드의 --scope project 연결은 폴더 안(.mcp.json)에 저장되므로 폴더를 만든 다음에 해야 한다.
function openAndConnectSteps(tool: string): React.ReactNode[] {
  if (tool === "cursor") {
    return [
      <>커서를 켜고 파일 &gt; 폴더 열기로 2번에서 만든 폴더를 골라요.</>,
      <>
        그 폴더에 <code className={inlineCode}>.cursor/mcp.json</code> 파일을 만들고 아래 내용을 넣어요.
        <CodeBlock code={JSON.stringify({ mcpServers: { supabase: { url: SUPABASE_MCP_URL } } }, null, 2)} />
      </>,
      <>커서 설정 &gt; Tools &amp; MCP에 supabase가 보이면 안내에 따라 브라우저에서 Supabase에 로그인해요.</>,
      <>1번에서 만든 조직을 고르고 허용하면 연결이 끝나요.</>,
    ];
  }
  if (tool === "other") {
    return [
      <>쓰는 도구에서 2번에서 만든 폴더를 열어요.</>,
      <>
        도구의 MCP 설정에 아래 주소를 추가해요.
        <CodeBlock code={SUPABASE_MCP_URL} />
      </>,
      <>브라우저에 로그인 창이 뜨면 Supabase에 로그인하고, 1번에서 만든 조직을 고르고 허용하면 연결이 끝나요.</>,
    ];
  }
  return [
    <>
      2번에서 만든 폴더를 열고 빈 곳을 오른쪽 클릭해 &ldquo;터미널에서 열기&rdquo;를 눌러요. (맥은 폴더를 오른쪽 클릭 &gt;
      서비스 &gt; &ldquo;폴더에서 새로운 터미널 열기&rdquo;)
    </>,
    <>
      터미널에 아래 명령을 붙여 넣고 실행해요. 이 폴더에서만 쓰는 Supabase 연결이 저장돼요.
      <CodeBlock code={`claude mcp add --scope project --transport http supabase "${SUPABASE_MCP_URL}"`} />
    </>,
    <>
      같은 터미널에서 <code className={inlineCode}>claude</code>를 입력해 클로드 코드를 켜요. 이 폴더를 쓸지 물으면
      허용해요.
    </>,
    <>
      <code className={inlineCode}>/mcp</code>를 입력하고 supabase를 고른 뒤 Authenticate를 누르면 브라우저가 열려요.
      Supabase에 로그인하고 1번에서 만든 조직을 고르고 허용하면 연결이 끝나요.
    </>,
  ];
}

const link = "underline underline-offset-4";

type GuideStep = { title: string; items: React.ReactNode[] };

function folderTree(folder: string) {
  return (
    <pre className="mt-2.5 overflow-x-auto rounded-xl border bg-muted px-[18px] py-3.5 font-mono text-[12.5px] leading-[1.85] text-ink-2">
      {FOLDER_TREE.replace("내-프로젝트", folder)}
    </pre>
  );
}

// Supabase 프로젝트 → 같은 이름의 폴더에 문서 넣기 → 도구에서 폴더 열고 MCP 연결 → 프롬프트 순서.
function supabaseGuide(tool: string): GuideStep[] {
  const name = toolName(tool);
  return [
    {
      title: "Supabase에서 프로젝트 만들기",
      items: [
        <>
          <a href="https://supabase.com" target="_blank" rel="noreferrer" className={link}>
            supabase.com
          </a>
          에서 Start your project를 누르고 GitHub나 이메일로 가입해요. 조직(Organization) 이름은 아무거나, 플랜은
          Free를 골라요.
        </>,
        <>
          New project를 눌러 프로젝트를 만들어요. 이름은 영어 소문자와 - 만 써요(예:{" "}
          <code className={inlineCode}>gym-check</code>). 2번에서 만들 폴더 이름과 똑같이 써야 AI가 이 프로젝트를 찾아요.
        </>,
        <>Database Password는 Generate로 만들고 따로 적어 두세요. Region은 Northeast Asia (Seoul)를 골라요.</>,
        <>프로젝트가 준비되기까지 1~2분 걸려요. 준비 중 표시가 사라지면 다음으로 넘어가요.</>,
      ],
    },
    {
      title: "프로젝트 폴더 만들고 문서 넣기",
      items: [
        <>
          파일 탐색기(맥은 Finder)에서 새 폴더를 만들어요. 이름은 1번 Supabase 프로젝트와 똑같이 써요(예:{" "}
          <code className={inlineCode}>gym-check</code>). 한글이나 띄어쓰기가 있으면 프로젝트를 만들 때 오류가 나요.
        </>,
        <>받은 zip 파일을 풀어 나온 CLAUDE.md와 docs 폴더를 그대로 넣어요.{folderTree("gym-check")}</>,
      ],
    },
    {
      title: `${name}에서 폴더 열고 Supabase MCP 연결하기`,
      items: openAndConnectSteps(tool),
    },
    {
      title: "프롬프트 넣기",
      items: [
        <>
          위의 빌드 프롬프트를 복사해 {name}에 붙여 넣어요.{" "}
          <CopyButton text={BUILD_PROMPTS.supabase} label="프롬프트 복사" size="xs" variant="outline" />
        </>,
        <>
          다 끝나면 &ldquo;키 필요&rdquo; 목록대로 키를 받아 <code className={inlineCode}>.env.local</code>에 넣어요.
        </>,
      ],
    },
  ];
}

// Cloudflare 가입 → 폴더에 문서 넣기 → 터미널에서 wrangler 로그인 → 프롬프트 순서.
// 프롬프트가 "이미 wrangler login 해놨어"를 전제로 하므로 로그인을 먼저 끝내게 한다.
function cloudflareGuide(tool: string): GuideStep[] {
  const name = toolName(tool);
  return [
    {
      title: "Cloudflare 가입하고 Node.js 설치하기",
      items: [
        <>
          <a href="https://dash.cloudflare.com/sign-up" target="_blank" rel="noreferrer" className={link}>
            dash.cloudflare.com
          </a>
          에서 무료로 가입하고, 메일로 온 이메일 확인까지 마쳐요.
        </>,
        <>
          <a href="https://nodejs.org" target="_blank" rel="noreferrer" className={link}>
            nodejs.org
          </a>
          에서 LTS 버전을 받아 설치해요. 프롬프트에 나오는 npm, npx 명령을 쓰는 데 필요해요. 이미 있으면 넘어가요.
        </>,
      ],
    },
    {
      title: "프로젝트 폴더 만들고 문서 넣기",
      items: [
        <>
          파일 탐색기(맥은 Finder)에서 새 폴더를 만들어요. 이름은 영어 소문자와 - 만 써요(예:{" "}
          <code className={inlineCode}>gym-check</code>).
        </>,
        <>받은 zip 파일을 풀어 나온 CLAUDE.md와 docs 폴더를 그대로 넣어요.{folderTree("gym-check")}</>,
      ],
    },
    {
      title: "이 컴퓨터에서 Cloudflare 로그인하기",
      items: [
        <>
          터미널을 열고 아래 명령을 실행해요. wrangler는 Cloudflare를 명령어로 다루는 도구예요.
          <CodeBlock code="npx wrangler login" />
        </>,
        <>설치할지 물으면 y를 눌러요. 브라우저가 열리면 1번에서 만든 계정으로 로그인하고 허용해요.</>,
      ],
    },
    {
      title: "프롬프트 넣기",
      items: [
        <>{name}에서 2번에서 만든 폴더를 열어요.</>,
        <>
          위의 빌드 프롬프트를 복사해 붙여 넣어요.{" "}
          <CopyButton text={BUILD_PROMPTS.cloudflare} label="프롬프트 복사" size="xs" variant="outline" />
        </>,
        <>
          보내기 전에 <code className={inlineCode}>[프로젝트이름]</code>을 영어 이름으로 바꿔요(예:{" "}
          <code className={inlineCode}>gym-check</code>).
        </>,
        <>
          다 끝나면 &ldquo;키 필요&rdquo; 목록대로 키를 받고, 함께 알려 준{" "}
          <code className={inlineCode}>wrangler secret put</code> 명령으로 넣어요.
        </>,
      ],
    },
  ];
}

const GUIDE_INTRO: Record<BuildTarget, string> = {
  supabase:
    "Supabase에서 프로젝트를 만들고, 같은 이름의 폴더에 문서를 넣고, MCP(AI가 Supabase를 직접 다루게 해 주는 연결)를 붙인 뒤 프롬프트를 넣으면 돼요.",
  cloudflare:
    "Cloudflare에 가입하고, 폴더에 문서를 넣고, 이 컴퓨터에서 한 번 로그인한 뒤 프롬프트를 넣으면 돼요.",
};

// 빌드 프롬프트 아래의 "이렇게 넣으세요" 가이드
export function BuildGuide({ tool, target }: { tool: string; target: BuildTarget }) {
  const guide = target === "supabase" ? supabaseGuide(tool) : cloudflareGuide(tool);

  return (
    <section aria-labelledby="build-guide-title" className="mt-12">
      <p className="mono-label flex items-center gap-3.5 text-[10px] text-ink-4 after:h-px after:flex-1 after:bg-border">
        Guide
      </p>
      <h2
        id="build-guide-title"
        className="mt-6 font-display text-[26px] font-light leading-[1.3] tracking-[-0.03em]"
      >
        이렇게 넣으세요
      </h2>
      <p className="mt-2 text-[14.5px] leading-[1.75] text-ink-2">
        {GUIDE_INTRO[target]}
      </p>
      <div className="mt-7">
        {guide.map((g, i) => (
          <div key={g.title} className="grid gap-2.5 border-t py-9 sm:grid-cols-[96px_minmax(0,1fr)] sm:gap-5">
            <div className="font-display text-[44px] font-extralight leading-[0.85] tracking-[-0.05em] sm:text-[60px]">
              {String(i + 1).padStart(2, "0")}
            </div>
            <div className="min-w-0">
              <h3 className="text-[19px] font-semibold leading-[1.45] tracking-[-0.02em]">{g.title}</h3>
              <ul className="mt-2.5 space-y-2">
                {g.items.map((item, j) => (
                  <li
                    key={j}
                    className={cn(
                      "text-[14.5px] leading-[1.75] text-ink-2",
                      g.items.length > 1 &&
                        "relative pl-4 before:absolute before:left-0 before:top-[0.8em] before:size-1 before:rounded-full before:bg-ink-4",
                    )}
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
