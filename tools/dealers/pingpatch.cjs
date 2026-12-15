// 테스트 도구 전용: 헤드리스 브라우저가 오래 멈춰도 방장 연결이 끊기지 않게 ping 시간을 늘림
const sio = require(require.resolve('socket.io', { paths: [process.cwd()] }));
const Orig = sio.Server;
class Patched extends Orig { constructor(srv, o = {}) { super(srv, { pingTimeout: 600000, pingInterval: 60000, ...o }); } }
sio.Server = Patched;
