import Link from "next/link";

export function Nav() {
  return (
    <nav className="nav">
      <strong>소싱레이더</strong>
      <Link href="/collect">수집</Link>
      <Link href="/work">작업</Link>
      <Link href="/settings">설정</Link>
    </nav>
  );
}
