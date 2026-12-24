import type { DemoWords } from './apply.ts'

// ID → 글. 뒤의 주석은 한국어 원문이다. picture는 그림 파일 이름의 앞말
export default {
  picture:{name:'Sample picture'},
  '00000000-0000-4000-8000-000000000003':{title:'Spring in Kansai',tags:['walking','back streets']}, // 간사이 봄 / 걷기 / 골목
  '00000000-0000-4000-8000-000000000004':{name:'Osaka'}, // 오사카
  '00000000-0000-4000-8000-000000000006':{name:'Gion, Kyoto'}, // 교토 기온
  '00000000-0000-4000-8000-000000000008':{name:'Nara'}, // 나라
  '00000000-0000-4000-8000-000000000005':{text:'Rain on the first day. We bought just one umbrella.'}, // 첫날은 비. 우산을 하나만 샀다.
  '00000000-0000-4000-8000-000000000007':{text:'The rain stopped, and one by one the lanterns lit up along the lane.'}, // 비 그친 골목에 등이 하나씩 켜졌다.
  '00000000-0000-4000-8000-000000000009':{text:'A deer ate the map.'}, // 사슴이 지도를 먹었다.
  '00000000-0000-4000-8000-00000000000a':{title:'Bangkok and Chiang Mai',tags:['river','night market']}, // 방콕과 치앙마이 / 강 / 야시장
  '00000000-0000-4000-8000-00000000000b':{name:'Wat Arun, Bangkok'}, // 방콕 왓아룬
  '00000000-0000-4000-8000-00000000000d':{name:'Chiang Mai'}, // 치앙마이
  '00000000-0000-4000-8000-00000000000c':{text:'The three minutes crossing the river were the coolest of the whole day.'}, // 강을 건너는 삼 분이 하루 중 제일 시원했다.
  '00000000-0000-4000-8000-00000000000e':{text:'Hundreds of lanterns rose all at once.'}, // 등불 수백 개가 한꺼번에 올라갔다.
  '00000000-0000-4000-8000-00000000000f':{title:'From the Alps to the sea',tags:['trains','mountains']}, // 알프스에서 바다까지 / 기차 / 산
  '00000000-0000-4000-8000-000000000010':{name:'Lucerne'}, // 루체른
  '00000000-0000-4000-8000-000000000012':{name:'Lauterbrunnen'}, // 라우터브루넨
  '00000000-0000-4000-8000-000000000014':{name:'Milan'}, // 밀라노
  '00000000-0000-4000-8000-000000000016':{name:'Venice'}, // 베네치아
  '00000000-0000-4000-8000-000000000013':{text:'The sound of the waterfall woke me at five in the morning.'}, // 폭포 소리에 새벽 다섯 시에 깼다.
  '00000000-0000-4000-8000-000000000017':{text:'Every time I got lost, a different bridge turned up.'}, // 길을 잃을 때마다 다른 다리가 나왔다.
  '00000000-0000-4000-8000-000000000018':{title:'Winter in Lisbon',tags:['hills','trams']}, // 리스본의 겨울 / 언덕 / 전차
  '00000000-0000-4000-8000-000000000019':{name:'Seville'}, // 세비야
  '00000000-0000-4000-8000-00000000001b':{name:'Praça do Comércio'}, // 코메르시우 광장
  '00000000-0000-4000-8000-00000000001d':{name:'Lisbon Cathedral'}, // 리스본 대성당
  '00000000-0000-4000-8000-00000000001f':{name:'Alfama, Lisbon'}, // 리스본 알파마
  '00000000-0000-4000-8000-000000000021':{name:'São Jorge Castle'}, // 상 조르즈 성
  '00000000-0000-4000-8000-000000000023':{name:'Rossio Square'}, // 호시우 광장
  '00000000-0000-4000-8000-000000000025':{name:'Porto'}, // 포르투
  '00000000-0000-4000-8000-00000000001a':{text:'The streets were lined with orange trees.'}, // 오렌지 나무가 가로수였다.
  '00000000-0000-4000-8000-00000000001c':{text:'The square opened wide onto the river.'}, // 광장이 강 쪽으로 활짝 열려 있었다.
  '00000000-0000-4000-8000-00000000001e':{text:'The tram swung wide in front of the cathedral.'}, // 전차가 성당 앞에서 크게 휘었다.
  '00000000-0000-4000-8000-000000000020':{text:'At the top of the hill the river suddenly appeared. I stood there for a long while.'}, // 언덕 끝에서 강이 갑자기 나타났다. 한참을 서 있었다.
  '00000000-0000-4000-8000-000000000022':{text:'The peacock on the ramparts was the proudest of us all.'}, // 성벽 위 공작이 제일 당당했다.
  '00000000-0000-4000-8000-000000000024':{text:'The lights spread across the wave-patterned paving.'}, // 물결무늬 바닥에 불빛이 번졌다.
  '00000000-0000-4000-8000-000000000026':{text:'I walked across the upper deck of the bridge.'}, // 다리 위층으로 걸어서 건넜다.
  '00000000-0000-4000-8000-000000000027':{title:'Island of the midnight sun',tags:['road trip']}, // 백야의 섬 / 드라이브
  '00000000-0000-4000-8000-000000000028':{name:'Reykjavík'}, // 레이캬비크
  '00000000-0000-4000-8000-00000000002a':{name:'Black beach, Vík'}, // 비크 검은 해변
  '00000000-0000-4000-8000-000000000029':{text:'I wore sunglasses at midnight.'}, // 자정에 선글라스를 썼다.
  '00000000-0000-4000-8000-00000000002b':{text:'Eleven at night and the sun was still up.'}, // 밤 열한 시인데 아직 해가 있었다.
  '00000000-0000-4000-8000-00000000002c':{title:'Sand and blue doors',tags:['desert']}, // 모래와 푸른 문 / 사막
  '00000000-0000-4000-8000-00000000002d':{name:'Marrakesh'}, // 마라케시
  '00000000-0000-4000-8000-00000000002f':{name:'Merzouga'}, // 메르주가
  '00000000-0000-4000-8000-00000000002e':{text:'I found my way through the market by smell, not by map.'}, // 시장 골목은 지도보다 냄새로 찾았다.
  '00000000-0000-4000-8000-000000000030':{text:'I heard sand cooling for the first time.'}, // 모래가 식는 소리를 처음 들었다.
  '00000000-0000-4000-8000-000000000031':{title:'A month on Jeju',tags:['island','a month away']}, // 제주 한 달 / 섬 / 한 달 살기
  '00000000-0000-4000-8000-000000000032':{name:'Seongsan Ilchulbong'}, // 성산 일출봉
  '00000000-0000-4000-8000-000000000034':{name:'Busan'}, // 부산
  '00000000-0000-4000-8000-000000000033':{text:'It was a different color every morning.'}, // 아침마다 다른 색이었다.
  '00000000-0000-4000-8000-000000000036':{title:'Seongsan again',tags:['island','winter']}, // 다시 성산 / 섬 / 겨울
  '00000000-0000-4000-8000-000000000037':{name:'Seongsan Ilchulbong'}, // 성산 일출봉
  '00000000-0000-4000-8000-000000000038':{text:'The snow blew sideways. We climbed anyway.'}, // 눈이 옆으로 내렸다. 그래도 올라갔다.
  '00000000-0000-4000-8000-000000000039':{title:'Northern Vietnam',tags:['boats','noodles']}, // 북쪽 베트남 / 배 / 국수
  '00000000-0000-4000-8000-00000000003a':{name:'Hanoi'}, // 하노이
  '00000000-0000-4000-8000-00000000003c':{name:'Ha Long Bay'}, // 하롱베이
  '00000000-0000-4000-8000-00000000003e':{name:'Sa Pa'}, // 사파
  '00000000-0000-4000-8000-00000000003b':{text:'The stools at the noodle shop were lower than my knees.'}, // 국숫집 의자가 무릎보다 낮았다.
  '00000000-0000-4000-8000-00000000003d':{text:'I counted islands and gave up at forty.'}, // 섬을 세다가 마흔에서 그만뒀다.
  '00000000-0000-4000-8000-00000000003f':{text:'The rice terraces climbed like stairs into the clouds.'}, // 논이 계단처럼 구름으로 이어졌다.
  '00000000-0000-4000-8000-000000000040':{title:'A city on two continents',tags:['cats']}, // 두 대륙의 도시 / 고양이
  '00000000-0000-4000-8000-000000000041':{name:'Galata, Istanbul'}, // 이스탄불 갈라타
  '00000000-0000-4000-8000-000000000043':{name:'Göreme'}, // 괴레메
  '00000000-0000-4000-8000-000000000042':{text:'The seagull got to the bread before I did.'}, // 갈매기가 빵을 나보다 먼저 먹었다.
  '00000000-0000-4000-8000-000000000044':{text:'The balloons rose before the sun.'}, // 풍선이 해보다 먼저 떴다.
  '00000000-0000-4000-8000-000000000045':{title:'The summer we lived one day twice',tags:['island','year-end']}, // 날짜를 두 번 산 여름 / 섬 / 연말
  '00000000-0000-4000-8000-000000000046':{name:'Sydney'}, // 시드니
  '00000000-0000-4000-8000-000000000048':{name:'Nadi'}, // 난디
  '00000000-0000-4000-8000-00000000004a':{name:'Apia'}, // 아피아
  '00000000-0000-4000-8000-000000000047':{text:'A year-end in midsummer never feels right.'}, // 한여름의 연말은 아무래도 이상하다.
  '00000000-0000-4000-8000-000000000049':{text:'The sea was nine shades of blue.'}, // 바다가 아홉 가지 파랑이었다.
  '00000000-0000-4000-8000-00000000004b':{text:'It felt like I’d gone back to yesterday.'}, // 어제로 돌아온 줄 알았다.
  '00000000-0000-4000-8000-00000000004c':{title:'Snowy Hokkaido',tags:['snow','hot springs']}, // 눈의 홋카이도 / 눈 / 온천
  '00000000-0000-4000-8000-00000000004d':{name:'Sapporo'}, // 삿포로
  '00000000-0000-4000-8000-00000000004f':{name:'Otaru'}, // 오타루
  '00000000-0000-4000-8000-000000000051':{name:'Gion, Kyoto'}, // 교토 기온
  '00000000-0000-4000-8000-00000000004e':{text:'The snow took all the sound away.'}, // 눈이 소리를 다 가져갔다.
  '00000000-0000-4000-8000-000000000050':{text:'We set candles afloat on the canal.'}, // 운하에 촛불을 띄웠다.
  '00000000-0000-4000-8000-000000000052':{text:'The same lane eight years later. Only one shop was unchanged.'}, // 팔 년 만의 같은 골목. 가게 하나만 그대로였다.
  '00000000-0000-4000-8000-000000000053':{title:'Toward the Cape of Good Hope',tags:['wind']}, // 희망봉 쪽으로 / 바람
  '00000000-0000-4000-8000-000000000054':{name:'Doha'}, // 도하
  '00000000-0000-4000-8000-000000000056':{name:'Cape Town'}, // 케이프타운
  '00000000-0000-4000-8000-000000000057':{text:'The clouds lay over the mountain like a tablecloth.'}, // 구름이 산을 식탁보처럼 덮고 있었다.
  '00000000-0000-4000-8000-000000000058':{title:'Rajasthan',tags:['forts']}, // 라자스탄 / 성
  '00000000-0000-4000-8000-000000000059':{name:'Delhi'}, // 델리
  '00000000-0000-4000-8000-00000000005b':{name:'Jaisalmer'}, // 자이살메르
  '00000000-0000-4000-8000-00000000005c':{text:'The fort walls kept changing color until sunset.'}, // 성벽이 해 질 때까지 색을 바꿨다.
  '00000000-0000-4000-8000-00000000005d':{title:'Nights in Tromsø',tags:['aurora']}, // 트롬쇠의 밤 / 오로라
  '00000000-0000-4000-8000-00000000005e':{name:'Tromsø'}, // 트롬쇠
  '00000000-0000-4000-8000-00000000005f':{text:'A green curtain folded and unfolded overhead.'}, // 초록 커튼이 머리 위에서 접혔다 펴졌다.
  '00000000-0000-4000-8000-000000000002':{title:'See the aurora'}, // 오로라 보기
  '00000000-0000-4000-8000-000000000060':{title:'Summer on the steppe',tags:['stars']}, // 초원의 여름 / 별
  '00000000-0000-4000-8000-000000000061':{name:'Ulaanbaatar'}, // 울란바토르
  '00000000-0000-4000-8000-000000000063':{name:'Terelj'}, // 테를지
  '00000000-0000-4000-8000-000000000064':{text:'There were too many stars to find the constellations.'}, // 별이 너무 많아서 별자리를 못 찾았다.
  '00000000-0000-4000-8000-000000000065':{title:'One day on a work trip',tags:['work trip']}, // 출장길 하루 / 출장
  '00000000-0000-4000-8000-000000000066':{name:'Singapore'}, // 싱가포르
  '00000000-0000-4000-8000-000000000067':{text:'All I saw was the rain outside the window.'}, // 창밖 비만 보다 왔다.
  '00000000-0000-4000-8000-000000000068':{title:'The trip missing from the album'}, // 사진첩에 없는 여행
  '00000000-0000-4000-8000-000000000069':{name:'Canada'}, // 캐나다
  '00000000-0000-4000-8000-00000000006a':{text:'All I remember is the autumn leaves.'}, // 단풍이 있었던 것만 기억난다.
  '00000000-0000-4000-8000-00000000006b':{title:'Planning a trip to the Andes',tags:['planning']}, // 안데스 준비 / 계획
  '00000000-0000-4000-8000-00000000006c':{name:'Lima'}, // 리마
  '00000000-0000-4000-8000-00000000006e':{name:'Cusco'}, // 쿠스코
  '00000000-0000-4000-8000-000000000070':{name:'Machu Picchu'}, // 마추픽추
  '00000000-0000-4000-8000-00000000006d':{title:'Lima'}, // 리마
  '00000000-0000-4000-8000-00000000006f':{title:'Cusco'}, // 쿠스코
  '00000000-0000-4000-8000-000000000071':{title:'Machu Picchu'}, // 마추픽추
  '00000000-0000-4000-8000-000000000072':{title:'Look into altitude sickness medicine'}, // 고산병 약 알아보기
  '00000000-0000-4000-8000-000000000073':{title:'Trekking in Patagonia',reason:'I want to walk leaning into the wind.'}, // 파타고니아 트레킹 / 바람에 기대서 걸어 보고 싶다.
  '00000000-0000-4000-8000-000000000074':{title:'Samarkand',reason:'I want to see the blue tiles for myself.'}, // 사마르칸트 / 푸른 타일을 직접 보고 싶다.
  '00000000-0000-4000-8000-000000000075':{title:'Faroe Islands',reason:'Islands said to have more sheep than people.'}, // 페로 제도 / 양이 사람보다 많다는 섬.
  '00000000-0000-4000-8000-000000000001':{title:'See the aurora',reason:'Been there. I want to go again.'}, // 오로라 보기 / 다녀왔다. 또 가고 싶다.
  '00000000-0000-4000-8000-000000000076':{title:'Twenty countries'}, // 스무 나라
  '00000000-0000-4000-8000-000000000077':{title:'Record ten days in 2026'}, // 2026년에 열흘 기록하기
  '00000000-0000-4000-8000-000000000078':{title:'Northern sky wish'}, // 북쪽 하늘 소원
} satisfies DemoWords
