import Link from "next/link";

export default function Home() {
  return (
    <main>
      <h1>소싱레이더</h1>
      <p>쇼피 셀러 샵의 상품을 한국 최저가와 비교해 마진을 계산하고, 기준을 통과한 상품에 SKU를 붙여 Excel로 내보냅니다.</p>
      <ol>
        <li><Link href="/settings">설정</Link>에서 환율·수수료·세금·물류비, 제외 브랜드, 최소 마진율을 입력합니다.</li>
        <li><Link href="/work">작업</Link>에서 샵과 상품·옵션을 입력하면 판정이 바로 나옵니다.</li>
        <li>통과한 상품에 SKU를 부여하고 Excel로 내려받습니다.</li>
      </ol>
    </main>
  );
}
