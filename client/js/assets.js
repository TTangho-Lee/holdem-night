// 캐릭터 파일 주소: 서버가 파일마다 내용 지문을 알려 주면(window.HN_FILES) 주소에 붙임 → 안 바뀐 파일은 다시 묻지도 받지도 않음
// 목록이 없으면(앱에 들어 있는 화면, 예전 서버) 예전처럼 그 주소 그대로
const F = typeof window !== 'undefined' ? window.HN_FILES : null;
export const asset = u => (F && F[u] ? `${u}?v=${F[u]}` : u);
// 그 파일이 있는지: true / false / undefined(모름 → 직접 물어봐야 함)
export const hasFile = u => (F ? u in F : undefined);
