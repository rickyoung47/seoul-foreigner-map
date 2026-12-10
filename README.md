# 서울 단기외국인 생활인구 지도

첫 화면은 서울시 전체를 250m 격자로 나누고, 시간대별 단기외국인 생활인구의 최근 30일 평균을 표시합니다. 행정동 경계 없이 격자별 값을 색으로 나타내며, 생활인구가 많은 곳은 진한 파랑, 적은 곳은 연한 파랑으로 표시합니다. 아래 시간대 재생·조절 바와 범례는 유지합니다.

상단의 **낮/새벽 인구 비교** 페이지에서는 최근 7개 제공일의 04시·14시 평균을 구하고, 낮/새벽 배율(14시 평균 ÷ 04시 평균)이 1보다 낮은 행정동과 높은 행정동을 지도와 순위 그래프로 비교합니다. 순위 목록은 각 분류의 모든 행정동을 담고 처음 10개 행정동이 보이도록 스크롤 영역을 제공합니다.

상단의 **군집 분석** 페이지에서는 같은 04시 숙박인구·14시 관광인구 평균을 행정동 Queen 인접성에 따라 Moran’s I와 LISA로 분석합니다. 19,999회 순열검정과 FDR 5% 보정으로 유의한 High-High 중심지를 첫 번째 지도에 표시합니다. 두 번째 지도에는 숙박·관광 인구가 각각 상위 20%인 행정동을 표시하고, 두 집합의 교집합 ÷ 합집합으로 계산한 전체 Jaccard 중첩률을 제공합니다.

**야간인구가 몰리는 곳에 관광숙박업도 많을까?** 페이지에서는 행정동별 04시 생활인구와 관광숙박업 밀도를 비교합니다. 두 지표가 모두 행정동 중앙값보다 높은 곳만 색칠하고, 두 값의 상대 순위가 함께 높을수록 진하게 표시합니다. Pearson r은 전체 분석 행정동의 상관계수입니다.

이후의 **외국인관광도시민박업**·**한옥체험업** 페이지는 처음에 행정동별 업소 밀도를 보여줍니다. 지도 상단의 **04시 비교** 스위치를 누르면 해당 업종 밀도와 04시 생활인구의 중첩 지도를 볼 수 있습니다. 업소 수는 영업 중인 행만 좌표로 행정동에 배정하고, 기존 경계의 면적(km²)으로 나눠 100km²당 밀도로 계산합니다.

## 데이터

- 첫 화면 생활인구 Open API: `Se250MSpopFornTempResd` ([서울 열린데이터광장 데이터셋](https://data.seoul.go.kr/dataList/OA-22786/S/1/datasetView.do)); `YMD`, `TT`, `CELL_ID`, `SPOP`을 사용합니다. OpenAPI는 최신 제공일 하루만 반환하므로, 최신일은 API에서 읽고 이전 날짜는 같은 데이터셋의 일별·월별 ZIP 자료에서 읽어 최근 30일 평균을 계산합니다.
- 기존 행정동 분석용 생활인구 API: `Spop250mFornTempDong` ([서울 열린데이터광장 데이터셋](https://data.seoul.go.kr/dataList/OA-23018/S/1/datasetView.do)); 비교·숙박 분석 페이지에서 계속 사용합니다.
- 낮/새벽 비교 API: `Spop250mFornTempDong`의 최근 7개 제공일에서 04시·14시 행정동 단위 전체 외국인 합계를 사용합니다. 응답에 시간 열이 없어 24개 시간 블록의 행 순서를 확인하고, 필요한 두 시간대 블록만 가져와 평균을 계산합니다.
- 관광숙박업 Open API: `LOCALDATA_031101` ([서울 열린데이터광장 데이터셋](https://data.seoul.go.kr/dataList/OA-16043/S/1/datasetView.do)); `TRDSTATEGBN=01`, `DTLSTATEGBN=13`인 영업중 업소만 포함하고 폐업일·취소일이 있는 행은 제외합니다. EPSG:5174 좌표를 WGS 84로 변환한 뒤 행정동 경계 안의 업소를 세어 선택한 동의 개수만 제공합니다. 좌표가 없는 영업중 업소는 행정동을 특정할 수 없어 집계에서 제외합니다.
- 외국인관광도시민박업 Open API: [`foreigner_city_homestays`](https://apis.data.go.kr/1741000/foreigner_city_homestays); 영업 중인 행 중 주소가 서울특별시인 자료만 남기고, EPSG:5174 좌표를 WGS 84로 변환해 행정동별로 집계합니다.
- 한옥체험업 Open API: `LOCALDATA_031106` ([서울 열린데이터광장 데이터셋](https://data.seoul.go.kr/dataList/OA-16047/S/1/datasetView.do)); 영업 중인 행을 EPSG:5174에서 WGS 84로 변환해 행정동별로 집계합니다.
- 첫 화면 기준일·집계: API가 제공하는 가장 최근 날짜부터 30일간 `CELL_ID`와 `TT`별 `SPOP` 평균을 계산합니다. 비식별 처리된 `*`는 0으로 두고 30일로 나눕니다. 국적별 열은 합산하지 않습니다.
- 첫 화면 격자 위치: `CELL_ID`의 국가표준 250m 격자 인덱스를 사용해 정사각형 SVG 셀을 배치합니다. 행정동 경계는 첫 화면에 그리지 않습니다.
- 경계: `data/boundaries.json`은 2026-10-01 기준 서울시 행정동 경계입니다. API의 `H_DNG_CD` 코드와 일치하도록 `adm_cd2`에서 코드를 가져왔습니다.
- 출처 표시: 생활인구는 서울특별시·KT, 서울시 통신데이터. 행정동 경계는 [통계청 SGIS 경계자료를 정리한 vuski/admdongkor](https://github.com/vuski/admdongkor)입니다.

## API 키 설정

키는 서버에서만 환경 변수로 사용하며, 브라우저 코드나 공개 저장소에 넣지 않습니다.

- Cloudflare Pages 배포: **Settings → Variables and Secrets**에서 `SEOUL_API_KEY`와 `FOREIGNER_HOMESTAY_API_KEY`를 secret으로 추가합니다.
- Wrangler 로컬 실행: `.env` 파일에 `SEOUL_API_KEY=실제키`, `FOREIGNER_HOMESTAY_API_KEY=실제키`를 설정한 뒤 `npx wrangler pages dev --env-file .env`로 실행합니다. `.env`는 Git과 배포 정적 자산에서 제외됩니다.
- 최근 30일 평균 데이터를 갱신할 때는 `node scripts/update_population_grid.mjs`를 실행한 뒤 변경된 `data/population-grid.json`을 함께 배포합니다. 이 스크립트는 `.env`의 `SEOUL_API_KEY`를 사용하며 키를 파일에 기록하지 않습니다.
