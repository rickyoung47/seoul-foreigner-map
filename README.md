# 서울 단기외국인 생활인구 지도

## 페이지 구성

- **01 생활인구**: 서울시 전체를 250m 격자로 나눠 최근 30일의 시간대별 단기외국인 생활인구 평균을 표시합니다. 인구가 많을수록 진한 파랑이며, 시간 조절 바와 재생 기능을 제공합니다.
- **02 숙박·관광 비교**: 행정동별 비교 지도에 250m 격자 전환 스위치를 추가했습니다. 격자 보기에서는 첫 화면과 같은 최근 30일 평균 자료로 새벽 4시와 낮 2시를 비교하며, 숙박 위주·관광 위주 격자를 각각 켜고 끌 수 있습니다.
- **03 중심지 분석**: 행정동 중심지 분석과 250m 격자 보기를 전환할 수 있습니다. 두 지도 모두 숙박 중심지는 파랑, 관광 중심지는 주황, 중첩 지역은 초록으로 표시합니다.
- **04 관광숙박업**: 행정동 지도와 250m 격자 지도 사이를 전환할 수 있습니다. 격자별 업소 수가 많을수록 진한 파랑으로 표시합니다.
- **05 활성화지역 (관광숙박업)**: 최근 한 달 새벽 4시 생활인구와 관광숙박업소 수의 피어슨 상관계수 r을 계산해 화면에 표시합니다. 두 지표가 모두 중앙값을 넘는 격자만 파란색으로 표시하고, 상대 순위가 높을수록 진하게 표시합니다.
- **06 도시민박업 밀도**: 외국인관광도시민박업의 영업 중 업소를 250m 격자별 개수로 표시합니다. 주소와 개별 좌표는 저장하지 않고 격자 ID와 개수만 data/homestay-grid.json에 기록합니다.
- **07 활성화지역 (도시민박업)**: 최근 한 달 새벽 4시 생활인구와 도시민박업소 수의 피어슨 상관계수 r을 계산해 화면에 표시합니다. 두 지표가 모두 중앙값을 넘는 격자만 파란색으로 표시하고, 상대 순위가 높을수록 진하게 표시합니다.
- **08 빈 지도**: 서울시 행정동 경계만 표시합니다.

모든 지도 오른쪽의 ‘격자 정보’ 탭에서 격자를 선택하면 기존 행정동 경계와 겹치는 행정동 이름, 겹친 면적 비율, 해당 지도의 격자 값을 확인할 수 있습니다. 겹침 자료는 data/grid-districts.json에 저장합니다.

## 데이터 갱신

- 첫 화면의 최근 30일 평균 자료는 data/population-grid.json에 저장합니다. 갱신할 때는 node scripts/update_population_grid.mjs를 실행합니다. 서울 OpenAPI에서 최신 날짜를 확인하고, 이전 날짜는 같은 데이터셋의 일별·월별 ZIP 자료에서 읽습니다. 비식별 처리된 별표(*)는 0으로 처리합니다.
- 도시민박업 격자 자료는 node scripts/update_homestay_grid.mjs로 갱신합니다. 행정안전부 외국인관광도시민박업 API에서 서울시 영업 중 업소를 가져와 EPSG:5174 좌표를 250m 격자로 연결한 뒤, 격자별 개수만 저장합니다.
- 관광숙박업 격자 자료는 node scripts/update_lodging_grid.mjs로 갱신합니다. 기존 04페이지와 같은 서울시 관광숙박업 API를 사용하고, 서울시 OpenAPI의 SEOUL_API_KEY를 읽어 EPSG:5174 좌표를 250m 격자로 연결합니다. 저장 파일은 data/lodging-grid.json입니다.
- 격자-행정동 교차 자료는 node scripts/update_grid_districts.mjs로 갱신합니다. 기존 data/boundaries.json을 이용해 각 250m 격자와 행정동의 겹친 면적을 계산하며, 관광숙박업 격자 파일도 격자별 집계값만 포함하도록 맞춥니다.
- 집계 자료 파일은 앱이 열릴 때 정적 파일로 읽습니다. 자료를 새로 생성한 뒤 함께 배포하면 됩니다.

## API 키 설정

키는 서버 또는 로컬 생성 스크립트에서만 사용하며 브라우저 코드나 저장소에는 넣지 않습니다.

- Cloudflare Pages의 Settings → Variables and Secrets에서 SEOUL_API_KEY와 FOREIGNER_HOMESTAY_API_KEY를 secret으로 설정합니다.
- 로컬 .env에 같은 이름으로 설정합니다. .env는 Git과 정적 배포 파일에서 제외됩니다.
- 서울시 생활인구 자료 갱신: node scripts/update_population_grid.mjs
- 도시민박업 격자 자료 갱신: node scripts/update_homestay_grid.mjs
- 관광숙박업 격자 자료 갱신: node scripts/update_lodging_grid.mjs

## 데이터 출처

- 단기외국인 250m 생활인구: [서울 열린데이터광장](https://data.seoul.go.kr/dataList/OA-22786/S/1/datasetView.do)
- 외국인관광도시민박업 인허가 자료: [공공데이터포털 API](https://apis.data.go.kr/1741000/foreigner_city_homestays)
- 행정동 경계: [통계청 SGIS 경계자료를 정리한 vuski/admdongkor](https://github.com/vuski/admdongkor)
