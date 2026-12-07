# 소싱레이더 개발 계획서

최종 갱신: 2026-12-07 · 브랜치 `claude/determined-bohr-4bvxdk` · PR #1(초안, 대상 `main`)

## 1. 한 줄 요약

쇼피(Shopee) 셀러 샵의 인기·신규 상품을 골라, 한국 최저가로 소싱했을 때 마진이 남는지 계산하고, 통과한 상품을 SKU와 **마진차트 형식 Excel**로 내보내는 반자동 도구. 대상 시장은 TW·MY·SG·PH 4개국.

흐름: `셀러 샵 → Top Sales/Latest 상품 → 한국 최저가 → 마진 판정 → SKU 부여 → Excel`

## 2. 현재 상태

| 영역 | 상태 | 비고 |
| --- | --- | --- |
| 입력·설정·작업 화면 | 완료 | `/settings`, `/work`. 데이터는 브라우저 localStorage |
| 마진 엔진 | 완료 | 사용자 `★ 마진차트` 시트 공식과 일치(원본 369셀 대조) |
| 설정 가져오기 | 완료 | 사용자의 마진차트 xlsx를 올려 수수료·환율·배송비 읽기 |
| Excel 내보내기 | 완료 | 원본과 같은 시트명·열·수식·서식. 선택한 시장 1개의 노출가만 채움 |
| SKU 부여 | 완료 | 브랜드 코드 충돌 시 건너뛰고 안내 |
| 최저가 자동 조회(네이버) | 구현 완료, **실조회 미검증** | 키 없이 가짜 응답으로만 시험 |
| **쇼피 상품 수집·잘 팔리는 상품 선별** | **미구현(수동 입력)** | 쇼피 공식 API 없음. 제3자 서비스 비교는 `docs/shopee-data-providers.md` |
| 신규(Latest) 인기상품 기준·구분별 결과 | 완료(임시 기본값) | 등록 30일 이내·하루 0.5개 이상. 설정에서 변경, 구분별 보기·Excel |
| 다나와·에누리·개별 몰 | 미착수 | 공식 API 없음, 약관·차단 위험 → 승인 후 |
| 배포 | 미리보기만 | Vercel 미리보기(SSO 보호). 운영 alias 미조정 |

테스트: `npm test` 55개 통과, 1개 건너뜀. `next build` 통과.

## 3. 구조

```
src/lib/
  template.ts        마진차트 공식·배치(LAYOUT), 배송비 조회, computeSheetMargin
  importTemplate.ts  사용자 xlsx에서 수수료·환율·배송비 읽기(exceljs)
  margin.ts          구매가 계산, 판정(judge)
  evaluate.ts        행 평가: 제외 브랜드 → 최소 sold → 마진 계산
  xlsx.ts            마진차트 형식 통합문서 생성
  sku.ts             SKU·브랜드 코드 발급
  priceSources/      최저가 출처 어댑터 (types.ts, naver.ts)
src/app/
  work/page.tsx      작업 화면(상품 입력·최저가 조회·판정·SKU·내보내기)
  settings/page.tsx  설정(마진차트 파일 가져오기, 구매처, 카테고리)
  api/export         POST 판정 행 → xlsx
  api/import-template POST xlsx → 수수료·배송비 설정(저장 안 함)
  api/lowest-price   POST 검색어들 → 네이버 후보
tests/               margin, evaluate, fixture(원본 대조), sku, naver
```

## 4. 핵심 규칙 (바꾸기 전에 읽을 것)

- **마진 공식**: `마진 = ((GST제외가 − GST제외가×총수수료율 − PG기준가×PG율 − 배송비) × 환율) − 최종구매가/1.1`, `마진율 = 마진/(노출가×환율)`.
  - GST제외가 = `ROUND(노출가/(1+GST), 2)` (SG·MY·VN·TH·MX). PH·TW·BR은 GST 없음.
  - PG기준가: SG는 노출가+1.99, 나머지는 노출가.
  - 배송비 = 무게표에서 무게 이상인 첫 구간(없으면 "알 수 없음" → 확인 필요).
  - 반올림은 Excel 방식(0에서 먼 쪽). JS `Math.round`를 쓰지 말 것.
- **판정 순서**: 제외 브랜드 → 판매량 기준 → 마진 계산. 판매량 기준은 구분별로 다르다: Top Sales는 총 sold ≥ `minSold`, Latest는 등록 `maxAgeDays`일 이내이고 하루 평균 sold(총 sold ÷ 경과일, 최소 1일) ≥ `minSoldPerDay`. Latest에 등록일·sold가 없으면 확인 필요. 계산 불가는 "확인 필요"이며 0으로 처리하지 않는다.
- **제작자 데이터 비내장**: 마진차트 시트에 저작권 문구가 있어 수수료·배송비는 앱에 넣지 않고 사용자가 올린 파일에서만 읽는다.
- **비밀값**: 네이버 키는 서버 환경변수(`NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`)에서만 읽고 응답·로그·Git에 넣지 않는다.
- **최저가 적용은 사람이 확정**: 조회는 후보만 보여 주고, "적용"을 눌러야 값이 들어간다(다른 용량·구성 오매칭 방지).

## 5. 알려진 한계

1. 내보내기는 한 번에 시장 1개의 노출가만 채운다.
2. 수수료 세부 항목(판매·트래픽·CCB)은 가져오지 않고 총수수료율만 쓴다.
3. 실제 Excel에서 XLOOKUP 동작은 미검증(LibreOffice 24.2는 XLOOKUP 미지원이라 INDEX/MATCH 대체로 위치만 검증).
4. 데이터는 브라우저별 localStorage. 기기 간 공유·백업 없음.
5. Vercel 배포에 `package-lock.json`이 빠져 있고, 불완전했던 이전 배포 `dpl_GvAziVqPDEEBiY7HqF2MUjUYj8Fj`가 남아 있다(실패 예상, 정리 필요). 첫 배포가 production으로 잡힌 점도 확인 필요.
6. 쇼피 4개국 상품·sold 수집은 아직 자동화되지 않았다(단계 S).
7. 네이버 API는 일일 한도(약 25,000회)가 있고, 상품명 일치도는 단어 포함 비율이라 정확하지 않다.

## 6. 앞으로의 방향

### 단계 S — 쇼피 상품 수집 자동화 (현재 가장 큰 빈칸)
상품 카드의 URL·sold·등록일·현지 판매가를 지금은 손으로 입력한다. 후보와 비교는 `docs/shopee-data-providers.md`.
- [ ] 후보 2~3개(Apify 앱, Decodo 등)로 TW·MY·SG·PH 각 1개 샵 시험 조회(sold 정확도가 핵심)
- [ ] 사용자: 서비스 계정·API 키 발급, 서버 환경변수로 입력, 약관 확인
- [ ] 통과 시 `src/lib/shopeeSources/` 어댑터 + `/api/shop-products`: 샵 URL → Top Sales/Latest 상품 카드 자동 생성(sold 기준 필터는 기존 판정 사용)
- [ ] 실패 시 대안: CSV·붙여넣기 가져오기 → 브라우저 확장
- 주의: 자동 생성 값은 출처·수집 시각을 표시하고, sold가 비정상(0, 가림)이면 "확인 필요"로 처리한다.

### 완료: 신규(Latest) 인기상품 분리
- `Settings.latest {maxAgeDays: 30, minSoldPerDay: 0.5}`는 **임시 기본값**이다. 설정 화면에서 바꾸고 "기본값으로 되돌리기"가 있다.
- `evaluate.ts`의 `salesGate`가 구분별 기준을 적용한다(시험 7개).
- 작업 화면에서 전체/Top Sales/Latest 보기를 고르고, 선택한 구분만 Excel로 내보낸다(파일명에 구분 표시).
- 남은 일: 실제 잘 팔린 신규 상품 사례로 기준값 보정. 시장·카테고리별 기준이 필요하면 `perMarket`으로 확장.

### 단계 A — 즉시 (사용자 조치 필요)
- [ ] 네이버 개발자센터에서 앱 등록 → Client ID/Secret 발급(사용자 직접)
- [ ] Vercel 환경변수에 두 키 입력 후 새 미리보기 배포
- [ ] 실제 조회 1건으로 검증(응답 형식, 한도 오류 문구, 일치도 표시)
- [ ] PR #1 검토·병합 여부 결정

### 단계 B — 품질 보강
- [ ] 검색어 개선: 한글 상품명 + 옵션명 조합, 검색어 직접 수정 칸
- [ ] 일치도 개선: 용량·수량 숫자 토큰 비교(예: 20g vs 100g)
- [ ] 여러 시장 노출가를 한 번에 내보내기
- [ ] 배포 정리: lock 파일 포함, 실패 배포 정리, production 설정 점검
- [ ] 실제 Excel에서 XLOOKUP 수식 확인

### 단계 C — 출처 확장 (승인 후)
- 다나와·에누리·올리브영·무신사: `PriceSource` 형태의 비공식 어댑터로 분리해 하나씩 추가.
- 먼저 사용자와 허용 범위(약관, 호출 빈도)를 합의. 차단·실패 시 사유를 표시하고 가격을 0으로 넣지 않는다.
- Vercel 서버리스 시간 제한 때문에 요청당 조회 수를 제한한다.

### 단계 D — 운영화 (요구가 생기면)
- 상품 등록 + 매일 자동 갱신: DB와 스케줄러 필요(현재는 서버 저장 없음).
- 기기 간 데이터 공유를 위한 서버 저장과 로그인.

## 7. 개발 방법

```bash
npm install
npm test                 # vitest
npx tsc --noEmit         # 타입 검사
npx next build           # 빌드
cp .env.example .env.local   # 네이버 키 입력 후 npm run dev
```

- 커밋·PR 설명은 한국어. 새 출처를 추가할 때는 `src/lib/priceSources/`에 어댑터와 변환 함수 시험을 함께 넣는다.
- 마진 공식을 바꾸면 `tests/fixture.test.ts`(원본 대조)가 깨지는지 먼저 확인한다.
