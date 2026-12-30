# 방 다시 만들기
1. 글꼴: `npm i @fontsource/{rye,limelight,bebas-neue,playfair-display,cinzel,oswald,special-elite,pinyon-script,cabin-sketch,abril-fatface}` 뒤 woff2 를 ttf 로 바꿔 한 폴더에 (이름 `rye-400.ttf` 처럼)
2. `python3 tools/room/art.py <글꼴> <그림>` 상표·포스터
3. `pip install bpy` (Blender 5.3) 뒤 `ROOM_ART=<그림> EXPO=1.0 python tools/room/make.py <굽기> geo` 와 `front front_b left right right_b back ceil` 을 하나씩 (`make.py` 머리말)
4. `python3 tools/room/pack.py <굽기> client/avatars/room` 벽 그림 + 입체
5. `python3 tools/room/tex.py client/avatars/room` 바닥·나무·의자 그림
