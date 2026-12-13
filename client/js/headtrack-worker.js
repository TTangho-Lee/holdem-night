// 웹캠 얼굴 인식 작업자 스레드 (게임 화면과 따로 돌아 인식하는 동안 화면이 멈칫하지 않게). 실제 처리는 headtrack-engine.js
import { createEngine } from './headtrack-engine.js';
const handle = createEngine(m => self.postMessage(m));
self.onmessage = async ({ data: m }) => { await handle(m); if (m.type === 'close') self.close(); };
