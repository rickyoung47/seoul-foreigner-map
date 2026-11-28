# 서울 단기체류외국인 지도

최신 일별 자치구 데이터로 서울시 25개 구의 단기체류외국인 수를 지도와 순위로 보여줍니다. 시간대별 API의 최근 날짜 자료는 자치구별로 합산해 주간(09–18시)·야간(19–08시) 값을 별도로 제공합니다.

## 데이터

- 일별 지도·순위: `aiSe250MSpopLocalResd`의 `SRTPD_STAY_FRGNR_CO`만 사용합니다.
- 주간·야간 합계: `SPOP_FORN_TEMP_RESD_DONG`의 `TOT_LVPOP_CO`를 시간대 범위별로 합산하고 행정동 코드의 자치구 부분으로 묶습니다.
- 지도 경계: 제공된 행정동 geometry를 자치구 코드별로 합쳐 25개 자치구 경계를 만들었습니다. SVG로 렌더링하며 베이스맵은 사용하지 않습니다.
- 출처: 서울특별시·KT, 서울시 통신데이터. [자치구별 일별 집계](https://data.seoul.go.kr/dataList/OA-15379/A/1/datasetView.do) · [행정동별 단기체류외국인 자료](https://data.seoul.go.kr/dataList/OA-14993/A/1/datasetView.do)
- API 키는 Cloudflare Pages의 `SEOUL_API_KEY` secret에 보관하며, 브라우저 코드와 GitHub 저장소에는 포함하지 않습니다.

일별 API와 시간대별 API는 공개 가능한 최신 기준일이 다를 수 있어 화면에서 각각의 기준일을 표시합니다. 시간대별 값은 지정된 시간별 추정 인구 수를 그대로 더한 합계입니다.

## 배포

- GitHub: [rickyoung47/seoul-foreigner-map](https://github.com/rickyoung47/seoul-foreigner-map)
- Cloudflare Pages: [seoul-foreigner-map.pages.dev](https://seoul-foreigner-map.pages.dev/)
