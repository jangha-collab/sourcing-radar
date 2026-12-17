# 쇼피 4개국 데이터 제공 서비스 비교

조사일: 2026-12-07 · 방법: 웹 검색 결과 요약. **가격·한도·API 지원은 업체의 홍보 문구 기준이며 직접 호출해 확인한 값이 아니다.** "확인 못 함"은 검색 결과에서 찾지 못했다는 뜻이다.

전제: 쇼피에는 남의 샵 상품을 조회하는 공개 API가 없다. 아래는 모두 제3자이고 대부분 스크래핑 기반이다.

| 서비스 | 유형 | TW·MY·SG·PH | 판매량(sold) | 자동화 방식 | 가격 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| [Apify Shopee Scraper](https://apify.com/fatihtahta/shopee-scraper) (제작자별 앱) | 스크래퍼 API | 4개국 지원(해당 앱 기준) | 가격·판매량 제공 표기 | API 호출 | 앱마다 다름. 1,000건당 약 $2~10, 월 $30~50+사용량인 앱도 있음 | 앱마다 지원 국가가 다름. [다른 앱](https://apify.com/gio21/shopee-scraper) |
| [Decodo Shopee Scraper API](https://decodo.com/scraping/shopee) | 스크래퍼 API | 4개국 지원 | 명시 없음(가격·할인·재고·평점·리뷰) | API 호출 | 확인 못 함 | sold 확인 필요 |
| [DataWeBot](https://www.datawebot.com/ecommerce/shopee) | 스크래퍼/데이터 | TW 포함 8개 시장 | 확인 못 함 | 확인 못 함 | 확인 못 함 | |
| [RapidAPI shopee-api](https://rapidapi.com/dataapi/api/shopee-api) | API 마켓 | TW 포함(전체 국가 미확인) | 확인 못 함 | API 호출 | 확인 못 함 | |
| [Rebrowser Shopee Dataset](https://rebrowser.net/products/datasets/shopee) | 과거 데이터셋 | .sg .my .ph .tw 포함 | 확인 못 함 | 파일/데이터셋 | 확인 못 함 | 과거 분석용 |
| [Magpie IQ Data API](https://data.magpieiq.com/data-api/shopee) | 판매 추정 API | **TW 없음** | 월 GMV·판매 수량·점유율(브랜드·카테고리·샵·SKU) | API | 확인 못 함 | 기업용, TW 누락으로 단독 사용 불가 |
| [Bright Data Sales Tracker](https://brightdata.com/products/insights/sales-tracker/shopee) | 판매 추적 서비스 | 확인 못 함 | 판매량 점유율·평균 판매가 | 확인 못 함 | 확인 못 함 | 기업용으로 보임 |
| [Shopdora](https://blog.shopdora.com/en/page/best-shopee-analytics-tools-in-2026-complete-guide-comparison) | 분석 SaaS+크롬 확장 | 확인 못 함 | 베스트셀러 랭킹 | 화면 조회 중심(API·내보내기 미확인) | 확인 못 함 | 제작사 블로그 주장은 걸러서 볼 것 |
| [Zhixia(知虾)](https://blog.shopdora.com/en/page/what-is-zhixia-complete-guide-to-shopee-analytics-tool) | 분석 SaaS | 확인 못 함 | 베스트셀러 랭킹, 판매 추정 | 화면 조회 중심 | 확인 못 함 | 중국어 인터페이스 |

## 읽는 법

- API 자동화가 가능해 보이는 쪽은 스크래퍼 API(Apify, Decodo 등)다.
- **sold가 정확히 오는지가 가장 큰 불확실성이다.** Apify의 한 앱 설명에 데이터센터 IP에서는 쇼피가 정확한 sold를 가린다는 내용이 있었다(그 페이지에는 샘플 표기도 섞여 있어 신뢰도 낮음). 호출로 검증하기 전에는 믿지 않는다.
- 분석 SaaS는 API·내보내기를 못 찾았다. 없으면 수동 옮겨 적기라 자동화 이점이 없다.
- 한국어 검색에서는 쇼피 전용 한국어 분석 서비스를 찾지 못했다.
- 스크래퍼는 쇼피 약관과 충돌할 수 있다. 약관 내용은 확인하지 못했으므로 상업 사용 전에 확인한다.

## 검증 절차 (후보 선정 전)

1. 후보 2~3개(Apify 앱, Decodo)로 TW·MY·SG·PH 각 1개 샵을 실제 조회한다.
2. 확인 항목: 상품 목록, sold 값의 존재·정확도(쇼피 화면과 대조), 가격, 등록일, 상품 URL, 응답 속도, 건당 비용.
3. 통과 기준: 4개국 모두 sold가 실제 값으로 오고 화면과 크게 다르지 않을 것.
4. 통과하면 `src/lib/shopeeSources/`에 어댑터를 추가한다. 실패하면 CSV·붙여넣기 가져오기로 간다.

사용자 조치: 서비스 계정과 API 키 발급(키는 채팅에 붙이지 않고 서버 환경변수로 입력).
