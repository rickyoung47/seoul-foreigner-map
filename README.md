# 서울 단기외국인 생활인구 지도

## 페이지 구성

- **01 생활인구**: 서울시 전체를 250m 격자로 나눠 최근 30일의 시간대별 단기외국인 생활인구 평균을 표시합니다. 인구가 많을수록 진한 파랑이며, 시간 조절 바와 재생 기능을 제공합니다.
- **02 숙박·관광 비교**: 250m 격자 지도에서 최근 30일 평균 새벽 4시와 낮 2시 생활인구를 비교합니다. 숙박 위주 격자는 주간인구가 많을수록, 관광 위주 격자는 야간인구가 많을수록 진한 색으로 표시합니다. 두 분류를 각각 켜고 끌 수 있습니다.
- **03 중심지 분석**: 250m 격자별로 숙박 중심지는 파랑, 관광 중심지는 주황, 중첩 지역은 초록으로 표시합니다. 연결 중심지 구역은 현재 순위대로 나열하되 순위 숫자는 표시하지 않습니다. 구역을 선택하면 지도 중앙에 확대하고, 지도 바깥 클릭이나 Escape로 원래 화면을 복구합니다. '인기관광지' 스위치를 켜면 데이터랩 1~30위 위치를 검은 별로 겹쳐 표시하며, 해당 격자의 호버 팝업과 구역 목록에 관광지 이름을 표시합니다.
- **04 숙박업 분포 비교**: 기본은 네 숙박업종을 합산한 밀도 지도입니다. “모든 숙박업 종류” 스위치를 끄면 단일 업종을 선택할 수 있습니다. “야간인구 분포 비교” 탭은 야간인구가 전체 격자 평균을 초과하고 선택 업종 수/야간인구 비율이 평균 이상인 격자를 파란색으로 표시하며, 비율이 높을수록 진합니다. 비율 상위 10개 격자는 야간인구 평균 초과 지역에서 고르며, 야간인구가 평균 이상이고 업종 수가 평균 이하인 격자 목록도 제공합니다. 야간인구가 0인 격자는 비율 계산에서 제외합니다.
- **05 빈 지도**: 서울시 행정동 경계만 표시합니다.

격자 위에 마우스를 올리면 해당 지도의 집계값과 겹치는 행정동 이름을 확인할 수 있습니다. 행정동은 격자와 겹친 면적이 큰 순서로 표시하며, 격자 ID와 면적 비율은 표시하지 않습니다. 겹침 자료는 data/grid-districts.json에 저장합니다.

## 데이터 갱신

- 첫 화면의 최근 30일 평균 자료는 data/population-grid.json에 저장합니다. 갱신할 때는 node scripts/update_population_grid.mjs를 실행합니다. 서울 OpenAPI에서 최신 날짜를 확인하고, 이전 날짜는 같은 데이터셋의 일별·월별 ZIP 자료에서 읽습니다. 비식별 처리된 별표(*)는 0으로 처리합니다.
- 도시민박업 격자 자료는 node scripts/update_homestay_grid.mjs로 갱신합니다. 행정안전부 외국인관광도시민박업 API에서 서울시 영업 중 업소를 가져와 EPSG:5174 좌표를 250m 격자로 연결한 뒤, 격자별 개수만 저장합니다.
- 관광숙박업 격자 자료는 node scripts/update_lodging_grid.mjs로 갱신합니다. 기존 04페이지와 같은 서울시 관광숙박업 API를 사용하고, 서울시 OpenAPI의 SEOUL_API_KEY를 읽어 EPSG:5174 좌표를 250m 격자로 연결합니다. 저장 파일은 data/lodging-grid.json입니다.
- 일반 및 생활 숙박업 격자 자료는 node scripts/update_general_lodging_grid.mjs로 갱신합니다. 서울시 LOCALDATA_031103 자료 중 여관업, 여인숙업, 숙박업(생활), 일반호텔, 숙박업 기타를 250m 격자로 연결해 data/general-lodging-grid.json에 저장합니다.
- 한옥체험업 격자 자료는 node scripts/update_hanok_grid.mjs로 갱신합니다. 서울시 LOCALDATA_031106 자료에서 영업 중인 업소를 250m 격자로 연결해 data/hanok-grid.json에 저장합니다.
- 네 숙박업 자료를 합친 격자별 밀도는 node scripts/update_accommodation_density.mjs로 생성하며, data/accommodation-density-grid.json에 업종별 수와 합계를 저장합니다.
- Page 3 hotspot data uses LISA high-high results from `data/population-lisa-hotspots.json`. Regenerate them with `python scripts/generate_population_lisa.py`, then run `node scripts/update_hotspot_analysis.mjs` to refresh connected regions and district labels.
- 인기관광지 1~30위 CSV는 data/popular-tourist-attractions.csv에 두며, `node scripts/update_popular_tourist_attractions.mjs`로 좌표를 서울 250m 격자에 연결해 `data/popular_tourist_attractions.json`을 생성합니다. 장소 좌표 출처는 데이터 파일의 `coordinateSource`와 페이지 하단 표기를 참조합니다.
- 격자-행정동 교차 자료는 node scripts/update_grid_districts.mjs로 갱신합니다. 기존 data/boundaries.json을 이용해 각 250m 격자와 행정동의 겹친 면적을 계산하며, 관광숙박업 격자 파일도 격자별 집계값만 포함하도록 맞춥니다.
- 집계 자료 파일은 앱이 열릴 때 정적 파일로 읽습니다. 자료를 새로 생성한 뒤 함께 배포하면 됩니다.

## API 키 설정

키는 서버 또는 로컬 생성 스크립트에서만 사용하며 브라우저 코드나 저장소에는 넣지 않습니다.

- Cloudflare Pages의 Settings → Variables and Secrets에서 SEOUL_API_KEY와 FOREIGNER_HOMESTAY_API_KEY를 secret으로 설정합니다.
- 로컬 .env에 같은 이름으로 설정합니다. .env는 Git과 정적 배포 파일에서 제외됩니다.
- 서울시 생활인구 자료 갱신: node scripts/update_population_grid.mjs
- 도시민박업 격자 자료 갱신: node scripts/update_homestay_grid.mjs
- 관광숙박업 격자 자료 갱신: node scripts/update_lodging_grid.mjs
- 일반 및 생활 숙박업 격자자료 갱신: node scripts/update_general_lodging_grid.mjs
- 한옥체험업 격자자료 갱신: node scripts/update_hanok_grid.mjs

## 데이터 출처

- 단기외국인 250m 생활인구: [서울 열린데이터광장](https://data.seoul.go.kr/dataList/OA-22786/S/1/datasetView.do)
- 일반 및 생활 숙박업 인허가 자료: [서울 열린데이터광장](https://data.seoul.go.kr/dataList/OA-16044/S/1/datasetView.do)
- 한옥체험업 인허가 자료: [서울 열린데이터광장](https://data.seoul.go.kr/dataList/OA-16047/S/1/datasetView.do)
- 외국인관광도시민박업 인허가 자료: [공공데이터포털 API](https://apis.data.go.kr/1741000/foreigner_city_homestays)
- 행정동 경계: [통계청 SGIS 경계자료를 정리한 vuski/admdongkor](https://github.com/vuski/admdongkor)
