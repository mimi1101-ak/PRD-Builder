import Link from "next/link";
import { getViewer } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { Logo } from "@/components/logo";
import { UserMenu } from "@/components/user-menu";
import { Button } from "@/components/ui/button";

// 좁은 화면에서 글자가 쪼개지지 않게 줄바꿈을 막고, 휴대폰에서는 좌우 여백을 조금 줄인다
const navLink =
  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 transition-colors hover:bg-muted hover:text-foreground sm:px-3";

export async function SiteHeader() {
  const viewer = await getViewer();
  let profile: { nickname: string | null; credits: number; is_admin: boolean } | null = null;
  if (viewer.userId) {
    const supabase = await createClient();
    const { data } = await supabase.from("profiles").select("nickname, credits, is_admin").eq("id", viewer.userId).maybeSingle();
    profile = data ?? { nickname: null, credits: 0, is_admin: false };
  }

  return (
    <header className="sticky top-0 z-40 h-14 shrink-0 bg-background/80 backdrop-blur-md backdrop-saturate-150">
      <div className="flex h-full items-center justify-between gap-2 px-4 sm:px-8 lg:px-12">
        <Link href="/" className="flex items-center gap-3 text-[19px] font-semibold tracking-tight">
          <Logo className="size-7" />
          {/* 360px보다 좁은 화면에서는 점 로고만 보인다 (화면 읽기 프로그램에는 이름이 그대로 읽힌다) */}
          <span className="max-[359px]:sr-only">dot.PRD</span>
        </Link>
        <nav className="flex items-center gap-0.5 text-[13.5px] text-ink-2">
          <Link href="/pricing" className={navLink}>
            요금
          </Link>
          {/* 로그인하면 휴대폰에서는 숨긴다: 프로필 버튼 메뉴에 같은 항목이 있다 */}
          <Link href="/projects" className={profile ? `${navLink} max-sm:hidden` : navLink}>
            내 프로젝트
          </Link>
          {profile ? (
            <>
              <Link href="/credits" className={navLink}>
                크레딧{" "}
                {profile.is_admin ? (
                  <span className="text-xs font-medium text-foreground">무제한</span>
                ) : (
                  <span className="font-mono text-xs font-medium text-foreground">{profile.credits}</span>
                )}
              </Link>
              <UserMenu nickname={profile.nickname ?? "메이커"} isDeveloper={profile.is_admin} />
            </>
          ) : (
            <Button asChild variant="outline" size="sm" className="ml-1.5">
              <Link href="/login">로그인</Link>
            </Button>
          )}
        </nav>
      </div>
    </header>
  );
}
