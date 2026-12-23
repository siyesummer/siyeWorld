const assert = require('assert');
const { once } = require('events');
const http = require('http');
const io = require('socket.io-client');
const { accessSource } = require('../accessSource');
const logger = require('../logger');

async function run() {
  process.env.PORT = '0';
  process.env.CORS_ALLOW_ORIGIN = 'http://localhost';
  const headers = {
    'x-real-ip': '203.0.113.7',
    'x-forwarded-for': '192.0.2.10, 203.0.113.7',
    referer: 'https://music.siyes.cn/path?key=private',
    'user-agent': 'Mozilla/5.0 Chrome/123.0',
  };
  const trusted = new Set(['192.0.2.1']);
  assert.deepStrictEqual(accessSource('::ffff:192.0.2.1', headers, trusted), {
    clientIp: '203.0.113.7',
    via: 'edge',
    site: 'https://music.siyes.cn',
    client: 'Chrome',
  });
  assert.strictEqual(accessSource('192.0.2.10', headers, trusted).clientIp, '192.0.2.10');
  assert.strictEqual(accessSource('192.0.2.1', {
    'x-real-ip': 'bad', origin: 'malformed',
  }, trusted).via, 'peer');
  assert.strictEqual(accessSource('192.0.2.1', {
    'x-real-ip': '2001:db8::1',
  }, trusted).clientIp, '2001:db8::1');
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
      query: { token: 'secret-value' },
      extraHeaders: { Origin: 'http://localhost', 'X-Real-IP': '192.0.2.1' },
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
    assert.strictEqual(records.length, 2);
    assert.match(records[1], /\[INFO\] \[socket\] \[connect\]/);
    const details = JSON.parse(records[1].slice(records[1].indexOf('{')));
    assert.strictEqual(details.clientIp, '127.0.0.1');
    assert.strictEqual(details.transport, 'websocket');
    assert.strictEqual(details.site, 'http://localhost');
    assert.doesNotMatch(records.join(' '), /socketId|test-message|secret-value/);
    console.log('[OK] Socket broadcasts and one access event per connection');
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
