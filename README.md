# 서울 외국인 생활인구 지도

서울시 행정동별 단기체류 외국인 생활인구를 시간대별 지도에서 확인하는 정적 웹 앱입니다. 동을 선택하면 해당 시간의 추정 인구와 서울 전체 대비 비율을 보여줍니다.

## 데이터

- 인구: 서울 열린데이터광장 `SPOP_FORN_TEMP_RESD_DONG` (서울특별시·KT, 서울시 통신데이터), 페이지 요청 때 최신 공개 날짜를 확인해 불러옵니다.
- 경계 코드·명칭: 서울 열린데이터광장 행정동 경계 정보 `TbgisAdstrdRelmW`
- 경계 geometry: 워크스페이스에 제공된 행정동 경계 자료를 사용하고, 현재 행정동 이름과 코드에 맞춰 정리했습니다.
- API 키는 Cloudflare Pages Function의 `SEOUL_API_KEY` secret으로 보관하며, 브라우저 코드나 GitHub 저장소에는 포함하지 않습니다.
- 지도 배경: © OpenStreetMap contributors

단기체류 외국인 데이터 원본은 [서울 열린데이터광장](https://data.seoul.go.kr/dataList/OA-14993/A/1/datasetView.do)에서 확인할 수 있습니다. 행정동 경계 정보는 [서울 열린데이터광장](https://data.seoul.go.kr/dataList/OA-22160/S/1/datasetView.do)을 참고했습니다. 데이터의 이용 조건에 따라 출처를 표시하며, 값은 추정 생활인구로 개인 식별 정보가 아닙니다.

## 실행

Cloudflare Pages Functions를 포함해 배포합니다. 로컬에서 API를 사용하려면 환경변수 `SEOUL_API_KEY`를 설정해야 합니다. 키를 정적 파일, 커밋, 브라우저 응답에 포함하지 마세요.

## 게시

GitHub 저장소: `seoul-foreigner-map`  
Cloudflare Pages: `seoul-foreigner-map.pages.dev`
