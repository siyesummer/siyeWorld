const assert = require('assert');
const { once } = require('events');
const http = require('http');
const io = require('socket.io-client');
const logger = require('../logger');

async function run() {
  process.env.PORT = '0';
  process.env.CORS_ALLOW_ORIGIN = 'http://localhost';
  const records = [];
  for (const method of ['info', 'warn', 'error']) {
    logger[method] = text => records.push(text);
  }
  const createServer = http.createServer;
  let server;
  let socket;
  http.createServer = (...args) => {
    server = createServer(...args);
    const listen = server.listen.bind(server);
    server.listen = (port, cb) => listen(0, '127.0.0.1', cb);
    return server;
  };
  const timer = setTimeout(() => {
    console.error('Socket log test timed out');
    process.exit(1);
  }, 10000);
  try {
    require('../server');
    await once(server, 'listening');
    assert.match(records[0], /\[startup\]/);
    socket = io(`http://127.0.0.1:${server.address().port}`, {
      transports: ['websocket'], reconnection: false,
    });
    await once(socket, 'connect');
    for (const [request, response] of [['linkStart', 'linkSuccess'], ['clientMsg', 'backClientMsg']]) {
      const payload = { content: 'test-message' };
      const delivered = once(socket, response);
      socket.emit(request, payload);
      assert.deepStrictEqual((await delivered)[0], payload);
    }
    socket.close();
    await new Promise(resolve => server.close(resolve));
    assert.strictEqual(records.length, 1);
    console.log('[OK] Socket broadcasts work without routine logs');
  } finally {
    clearTimeout(timer);
    http.createServer = createServer;
    if (socket) socket.close();
    if (server && server.listening) server.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
