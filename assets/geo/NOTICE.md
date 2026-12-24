# 지도 자료

Natural Earth 1:50m Admin 0 Map Units 및 Populated Places의 지오메트리와 지명 필드를 추려 좌표를 소수 넷째 자리로 반올림했다. 국가·지역 이름은 한국어 지역 이름을 사용한다. [원자료 버전](https://github.com/nvkelso/natural-earth-vector/tree/ca96624a56bd078437bca8184e78163e5039ad19/geojson) · [Public domain](https://www.naturalearthdata.com/about/terms-of-use/)

`cities.json`은 같은 버전의 1:50m Populated Places에서 영어·일본어·중국어·프랑스어·스페인어 이름을 원자료 순서로 추린 표다. [생성기](../../tools/prepare-geo.mjs)에서 중국어 간체 표기와 지역별 관용명, 일본어 행정 단위, 잘못 연결된 도시 이름 등을 교정했다. 한국어 이름 교정은 `labels.geojson`에 반영했다. [국가 자료](../data/NOTICE.md)

바티칸은 1:50m 도형이 실제 위치에서 서쪽으로 벗어나 같은 버전의 Natural Earth 1:10m Admin 0 Map Units 도형을 쓴다. `units.json`은 지도 단위 GU_A3와 앱 지역 코드 ISO_A2_EH의 대응표다. 코드가 없는 단위는 null로 두며 국가로 집계하지 않는다.

상세 벡터 타일은 [OpenFreeMap](https://openfreemap.org/) · © [OpenMapTiles](https://openmaptiles.org/) · Data from [OpenStreetMap](https://www.openstreetmap.org/copyright)에서 가져온다.
