# 서울 단기체류외국인 지도

서울 열린데이터광장의 최신 일별 집계로 서울시 전체와 25개 자치구의 단기체류외국인 수를 비교하는 지도입니다. 지도에서 자치구를 선택하면 해당 구의 값과 서울시 전체 대비 비율을 확인할 수 있으며, 아래에 최신 값 기준 상위 5개 자치구를 표시합니다.

## 데이터

- 인구: `aiSe250MSpopLocalResd`의 `SRTPD_STAY_FRGNR_CO`만 사용합니다.
- 공간 단위: 서울시 및 자치구별 일별 집계입니다. 행정동·시간대별 외국인 값은 이 API에서 제공되지 않습니다.
- 경계: 워크스페이스의 행정동 경계 파일을 자치구 코드별로 합쳐 자치구 경계로 만들었습니다.
- 출처: 서울특별시·KT, 서울시 통신데이터. [서울 열린데이터광장 자료 설명](https://data.seoul.go.kr/dataList/OA-15379/A/1/datasetView.do)
- API 키는 Cloudflare Pages Function의 `SEOUL_API_KEY` secret으로 보관하며, 브라우저 코드와 GitHub 저장소에는 포함하지 않습니다.

## 실행 및 배포

정적 웹 파일과 Cloudflare Pages Function으로 구성되어 있습니다. 함수는 API에서 가장 최근 기준일의 서울시 및 자치구 데이터를 조회합니다. 로컬 실행 시 `SEOUL_API_KEY` 환경변수를 설정하세요.

- GitHub: [rickyoung47/seoul-foreigner-map](https://github.com/rickyoung47/seoul-foreigner-map)
- Cloudflare Pages: [seoul-foreigner-map.pages.dev](https://seoul-foreigner-map.pages.dev/)
