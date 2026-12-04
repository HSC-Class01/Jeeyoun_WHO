# WHO 영유아 보건 데이터

WHO 정기 예방접종 권고, 미국·프랑스·독일·호주·중국·일본·한국의 접종 일정, 세계·대륙·국가별 영유아 사망률을 비교합니다.

| 화면 | 구성 | 데이터 폴더 |
| --- | --- | --- |
| 영유아 사망률 | 세계 수치와 연간 추세, 대륙별 비교, 국가 표와 개별 국가 추세 | [data/mortality](data/mortality/) |
| 예방접종 | WHO 권고와 연령별 흐름, 7개국의 백신별 시기 비교 | [data/vaccination](data/vaccination/) |

## 영유아 사망률

1990~2024년 연간 자료로 5세 미만, 영아(1세 미만), 신생아(생후 28일 미만) 사망률을 제공합니다. 단위는 출생아 1,000명당 사망 확률입니다. 세계와 200개 국가·지역은 [UN IGME](https://childmortality.org/)의 2025년 보고서 추정판에 수록된 양성 합계 연간 추정치입니다. UN IGME에는 WHO, UNICEF, 세계은행, 유엔 인구국이 참여합니다. 세계·국가 추정치의 원자료와 정의는 [UNICEF SDMX](https://data.unicef.org/sdmx-api-documentation/)와 [WHO GHO](https://www.who.int/data/gho/data/themes/topics/sdg-target-3_2-newborn-and-child-mortality)에서 확인할 수 있습니다.

대륙별 수치는 [UN M49](https://unstats.un.org/unsd/methodology/m49/overview/) 지리 분류와 [UN World Population Prospects 2024](https://population.un.org/wpp/)의 같은 해 출생아 수를 이용해 계산했습니다. 2024년 가중치에는 WPP 중위 전망을 사용했고, 토고에는 WPP 2024의 2026년 1월 개정치를 적용했습니다. 북아메리카에는 멕시코·중앙아메리카·카리브해가 포함됩니다. 코소보는 UN IGME의 코드 RKS와 WPP의 코드 XKX를 연결해 유럽에 넣었습니다. 지표와 출생아 수가 모두 있는 관측치의 가중 평균이며, 화면에서 대륙별 가중치 포함 범위를 확인할 수 있습니다.

[세계·대륙 전체 CSV](data/mortality/summary.csv)와 대륙별 CSV는 1990~2024년 자료를 포함합니다. CSV 값은 소수점 셋째 자리, 화면은 첫째 자리까지 표시합니다.

## 예방접종

소아·청소년의 일반 일정과 주요 조건부 권고를 비교했습니다. WHO 권고는 2025년 12월판을, 7개국 일정은 2026년 12월 5일 확인한 각국 공식 자료를 사용했습니다. 국가별 원문, 기준 판본, 대상은 데이터와 화면에 표시됩니다. [WHO 권고 CSV](data/vaccination/who-recommendations.csv)와 [7개국 일정 CSV](data/vaccination/country-schedules.csv)를 내려받을 수 있습니다.

## 갱신과 배포

- 사망률은 `python3 scripts/build_mortality.py`로 다시 수집·집계합니다. GitHub Actions의 **Rebuild the mortality data**에서도 갱신 자료를 받을 수 있습니다. 기본 종료 연도는 2024년이고, 새 추정판은 종료 연도와 보고서 판본을 함께 변경합니다. 원자료 파일을 따로 확보한 경우 `--source-dir`로 지정할 수 있습니다.
- 예방접종은 WHO 및 국가기관이 발표한 개정표에 맞춰 해당 JSON을 수정한 뒤 `python3 scripts/export_vaccination.py`로 CSV를 갱신합니다.
- 저장소 폴더에서 `python3 -m http.server 8000`을 실행하면 [localhost](http://localhost:8000)에서 대시보드를 볼 수 있습니다.
- GitHub Pages의 게시 소스는 **GitHub Actions**입니다. 설정 후 **Deploy WHO dashboard to GitHub Pages** 워크플로를 실행하면 사이트가 게시됩니다.
