import Link from "next/link";
import { getViewer, safeNextPath } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { BuyButtons } from "@/components/credits/buy-buttons";
import { LoginButtons } from "@/components/login-buttons";
import { SiteFooter } from "@/components/site-footer";
import { PRD_PREVIEW_SECTIONS, REWRITES_PER_CREDIT, SIGNUP_CREDITS } from "@/lib/domain";
import { PRIVATE_ROBOTS } from "@/lib/site";
import { payappConfigured } from "@/lib/env";

export const metadata = { title: "크레딧", robots: PRIVATE_ROBOTS };

type PaymentRow = { order_id: string; amount: number; credits_added: number; status: string; created_at: string };
type DatedLotRow = { remaining: number; expires_at: string };

// 가장 빠른 만료일: 기한이 가장 가까운 유료 크레딧이 몇 건이고 언제까지인지 (supabase/migrations/20261208000000_credit_lots.sql)
// expires_at 은 다음 날 0시(한국 시간)라, 바로 그 전 순간의 날짜가 마지막으로 쓸 수 있는 날이다.
function soonestExpiry(lots: DatedLotRow[] | null) {
  if (!lots || lots.length === 0) return null;
  const at = lots[0].expires_at;
  const count = lots.filter((l) => l.expires_at === at).reduce((sum, l) => sum + l.remaining, 0);
  const lastDay = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "long" }).format(
    new Date(Date.parse(at) - 1),
  );
  return { count, lastDay };
}

const PAYMENT_STATUS: Record<string, string> = {
  ready: "결제 대기",
  done: "완료",
  failed: "실패",
  canceled: "취소",
  partially_canceled: "부분 취소",
};

export default async function CreditsPage(props: PageProps<"/credits">) {
  const searchParams = await props.searchParams;
  const next = safeNextPath(typeof searchParams.next === "string" ? searchParams.next : null, "/credits");
  const viewer = await getViewer();

  if (!viewer.userId) {
    return (
      <main className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="w-full max-w-sm rounded-[20px] border px-7 pb-7 pt-8 text-center">
          <p className="mono-label text-muted-foreground">Credits</p>
          <h1 className="display-title mt-2 text-[40px]">크레딧</h1>
          <p className="mt-3 text-sm text-muted-foreground">크레딧을 확인하고 충전하려면 로그인해 주세요.</p>
          <LoginButtons
            next={`/credits${next !== "/credits" ? `?next=${encodeURIComponent(next)}` : ""}`}
            className="mt-6"
          />
        </div>
      </main>
    );
  }

  const supabase = await createClient();
  const [{ data: profile }, { data: payments }, { data: datedLots }] = await Promise.all([
    supabase.from("profiles").select("credits, is_admin").eq("id", viewer.userId).maybeSingle(),
    supabase
      .from("payments")
      .select("order_id, amount, credits_added, status, created_at")
      .in("status", ["done", "canceled", "partially_canceled"])
      .order("created_at", { ascending: false })
      .limit(10),
    // 사용 기한이 있는 남은 크레딧 (기한 없는 크레딧은 expires_at 이 비어 있어 빠진다)
    supabase
      .from("credit_lots")
      .select("remaining, expires_at")
      .gt("remaining", 0)
      .gt("expires_at", new Date().toISOString())
      .order("expires_at", { ascending: true })
      .limit(50),
  ]);
  const credits = profile?.credits ?? 0;
  const expiry = profile?.is_admin ? null : soonestExpiry(datedLots as DatedLotRow[] | null);

  return (
    <>
      <main className="mx-auto w-full max-w-[880px] px-4 pb-24 pt-10 sm:px-8">
        <p className="mono-label text-muted-foreground">Credits</p>
        <h1 className="display-title mt-3 text-[clamp(36px,5vw,56px)]">크레딧</h1>

        <div className="mt-8 flex flex-wrap items-end justify-between gap-4 border-y py-7">
          <div>
            <p className="mono-label text-muted-foreground">남은 크레딧</p>
            {profile?.is_admin ? (
              <>
                <p className="mt-2 font-display text-7xl font-extralight leading-none tracking-[-0.05em]">무제한</p>
                <p className="mt-3 text-sm text-muted-foreground">개발자 계정은 크레딧 없이 모든 기능을 쓸 수 있어요.</p>
              </>
            ) : (
              <>
                <p className="mt-2 font-display text-7xl font-extralight leading-none tracking-[-0.05em]">
                  {credits}
                  <span className="ml-2 font-sans text-lg font-normal tracking-normal text-muted-foreground">건</span>
                </p>
                {expiry && (
                  <div className="mt-3 text-sm text-muted-foreground">
                    <p>
                      가장 빠른 만료일: <b className="font-medium text-foreground">{expiry.lastDay}</b>
                      {expiry.count < credits && ` (${expiry.count}건)`} · 이날까지 쓸 수 있어요
                    </p>
                    <p className="mt-0.5">만료일이 가까운 크레딧부터 먼저 쓰고, 만료일이 지난 크레딧은 쓸 수 없어요.</p>
                  </div>
                )}
              </>
            )}
          </div>
          {next !== "/credits" && (
            <Link href={next} className="text-sm font-medium underline-offset-4 hover:underline">
              프로젝트로 돌아가기 →
            </Link>
          )}
        </div>

        <h2 className="mb-4 mt-12 font-display text-[26px] font-light tracking-[-0.03em]">충전하기</h2>
        <BuyButtons next={next} ready={payappConfigured()} />

        <div className="mt-8 space-y-1 border-t pt-5 text-sm leading-6 text-muted-foreground">
          <p>
            <b className="text-foreground">크레딧 1건</b> = 프로젝트 1개의 PRD 전체 + 작업 단계 + CLAUDE.md 열람, 세 파일 zip
            다운로드, 섹션 다시 쓰기 {REWRITES_PER_CREDIT}회. 한 번 연 프로젝트는 계속 볼 수 있어요.
          </p>
          <p className="mt-1">
            <b className="text-foreground">화면 미리보기</b>: 프로젝트의 홈·요금·기능·결과 화면을 직접 눌러 볼 수 있는 웹앱과 HTML
            파일로 만드는 데 1건을 따로 써요. 디자인이 마음에 들지 않으면 한 번은 크레딧 없이 바꿀 수 있어요.
          </p>
          <p className="mt-1">
            <b className="text-foreground">무료</b>: MOMO와의 인터뷰는 무제한이고, PRD 앞부분(1~{PRD_PREVIEW_SECTIONS}장)은 바로 볼 수
            있어요. 처음 가입하면 크레딧 {SIGNUP_CREDITS}건을 드려요.
          </p>
          <p className="mt-1">결제는 결제대행사 페이앱으로 안전하게 처리돼요. 카드·카카오페이·네이버페이·토스페이로 결제할 수 있고, 카드 번호 같은 결제 정보는 dot.PRD가 받거나 저장하지 않아요.</p>
          <p className="mt-1">
            쓰지 않은 크레딧은 결제 후 7일 이내면 수수료 없이, 그 뒤에도 사용 기한 안이면 10% 수수료를 빼고 환불돼요. 이미 쓴
            크레딧은 환불되지 않아요.{" "}
            <Link href="/refund" className="underline underline-offset-4 hover:text-foreground">
              환불정책 보기
            </Link>
          </p>
        </div>

        {payments && payments.length > 0 && (
          <>
            <h2 className="mb-4 mt-12 font-display text-[26px] font-light tracking-[-0.03em]">결제 내역</h2>
            <ul className="border-t text-sm">
              {(payments as PaymentRow[]).map((p) => (
                <li key={p.order_id} className="flex items-center justify-between gap-3 border-b py-3.5">
                  <span className="text-muted-foreground">
                    {new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium" }).format(
                      new Date(p.created_at),
                    )}
                  </span>
                  <span>크레딧 {p.credits_added}건</span>
                  <span>{p.amount.toLocaleString()}원</span>
                  <span className="text-muted-foreground">{PAYMENT_STATUS[p.status] ?? p.status}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
