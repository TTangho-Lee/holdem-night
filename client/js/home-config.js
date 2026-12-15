// 앱을 켜면 바로 들어갈 집 서버의 주소 알림판 번호 (고정 링크 페이지가 읽는 것과 같은 GitHub Gist 번호)
// 저장소에는 비워 두고, Actions 가 PC 앱·안드로이드 앱을 만들 때 저장소 변수 HN_BOARD_ID 를 넣음 (scripts/set-home.cjs)
// 비어 있어도 앱은 고정 링크 페이지(board.json)에서 번호를 먼저 읽어 봄. 이 번호는 그 페이지를 못 읽을 때 씀
export const HOME_BOARD = '';
