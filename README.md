# 서울 행정동별 단기외국인 생활인구 지도

서울시 행정동 경계 위에 시간대별 단기외국인 생활인구를 표시합니다. 좌클릭으로 행정동을 선택하고, 우클릭 드래그로 지도를 이동하며, Ctrl+휠로 확대·축소할 수 있습니다. 전체 행정동 도형의 SVG 경계를 측정해 지도 프레임 안에 자동으로 맞춥니다. 시간대별 상위 20개 행정동과 00~23시 생활인구 합계 상위 20개 행정동은 각각 처음에 약 5개씩 보이며 목록을 스크롤해 나머지를 확인할 수 있습니다. 주간인구는 09~18시, 야간인구는 19~08시 생활인구를 행정동별로 합산해 각각 상위 5개를 보여줍니다. 아래 비교 차트는 야간인구에서 주간인구를 뺀 차이의 절대값이 큰 행정동 5개를 표시합니다. 행정동을 선택하면 오른쪽에서 해당 시간의 인구를 확인할 수 있습니다.

## 데이터

- 생활인구 Open API: `Spop250mFornTempDong` ([서울 열린데이터광장 데이터셋](https://data.seoul.go.kr/dataList/OA-23018/S/1/datasetView.do))
- 관광숙박업 Open API: `LOCALDATA_031101` ([서울 열린데이터광장 데이터셋](https://data.seoul.go.kr/dataList/OA-16043/S/1/datasetView.do)); `TRDSTATEGBN=01`, `DTLSTATEGBN=13`인 영업중 업소만 포함하고 폐업일·취소일이 있는 행은 제외합니다. EPSG:5174 좌표를 WGS 84로 변환한 뒤 행정동 경계 안의 업소를 세어 선택한 동의 개수만 제공합니다. 좌표가 없는 영업중 업소는 행정동을 특정할 수 없어 집계에서 제외합니다.
- 기준일: API가 제공하는 가장 최근 일자
- 집계: API의 `SPOP` 전체 합계만 사용합니다. 국적별 항목을 더하지 않습니다. 응답에 별도 시간 열이 없어, 동일한 행정동 코드 순서로 반환되는 24개 시간 블록을 검사한 뒤 시간대에 배정합니다.
- 경계: `data/boundaries.json`은 2026-10-01 기준 서울시 행정동 경계입니다. API의 `H_DNG_CD` 코드와 일치하도록 `adm_cd2`에서 코드를 가져왔습니다.
- 출처 표시: 생활인구는 서울특별시·KT, 서울시 통신데이터. 행정동 경계는 [통계청 SGIS 경계자료를 정리한 vuski/admdongkor](https://github.com/vuski/admdongkor)입니다.

## API 키 설정

키는 서버에서만 환경 변수로 사용합니다. `SEOUL_API_KEY` 또는 `seoul_api_key` 이름을 읽으며, 브라우저 코드나 공개 저장소에 키를 넣지 마세요.

- Cloudflare Pages 배포: 프로젝트 설정의 **Settings → Variables and Secrets**에서 `SEOUL_API_KEY`를 secret으로 추가합니다.
- Wrangler 로컬 실행: `.env` 파일에 `SEOUL_API_KEY=실제키`를 설정한 뒤 `npx wrangler pages dev --env-file .env`로 실행합니다. `.env`는 Git과 배포 정적 자산에서 제외됩니다.
