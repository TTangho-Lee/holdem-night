# 플레이어 10종 굽기

`client/avatars/<이름>/` 의 파일은 모두 여기서 만듦.

    bash tools/players/setup.sh                       # 한 번: 원본과 도구 받기 (약 0.9GB, /tmp)
    python3 tools/players/bake.py Male_Adult_02       # 한 명. all 이면 전부. 뒤에 mesh·tex·strands 를 붙이면 그것만
    python3 tools/players/retouch.py <구운 폴더> client/avatars   # 구운 뒤 한 번: 입술·볼 혈색, 피부 결, 눈 (두 번 돌리면 진해짐)

| 파일 | 쓰는 곳 |
|---|---|
| `hi.bin` | PC 화질 높음의 몸 (얼굴·손·어깨 윤곽을 둥글게 나눔) |
| `lo.bin` | 휴대폰, 화질 낮음의 몸 (원래 면 수 + 손만 둥글게) |
| `head·body·hair.webp` / `_m` / `_s` | 색 그림: PC / 휴대폰 / 화질 낮음 |
| `head_n·body_n.webp` | 노멀 (PC 만) |
| `head_k·body_k.webp` / `_m` | 자리 지도: R 윤기, G 머리카락(머리)·살(몸), B 눈(머리)·윗옷(몸). 캐릭터 만들기 색도 이걸로 바꿈 |
| `thumb.jpg` | 고르는 화면의 작은 그림 |

- 사람마다 다른 값(머리 모양·색, 맨살 자리, 기본 표정)은 `people.py`
- 읽기와 재질은 `client/js/player-look.js`

## 출처
- 몸·그림: Microsoft Rocketbox Avatar Library, MIT License, Copyright (c) 2020 Microsoft (https://github.com/microsoft/Microsoft-Rocketbox)
- 머리카락 가닥(모양·그림)과 손톱: 이 폴더의 코드로 새로 만듦
