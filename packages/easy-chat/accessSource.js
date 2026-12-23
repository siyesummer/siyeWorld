const dns = require('dns');
const { isIP } = require('net');

// Only the edge replaces X-Real-IP with the TCP client address. Docker
// may assign a different address to the edge when it is recreated.
let edgeAddresses = new Set();
if (process.env.NODE_ENV === 'production') {
  const refresh = () => {
    dns.lookup('siye-prod-edge-nginx', { all: true }, (err, entries) => {
      edgeAddresses = new Set(err ? [] : entries.map((entry) => entry.address));
    });
  };
  refresh();
  setInterval(refresh, 10000).unref();
}

function normalizeIp(value) {
  if (typeof value !== 'string' || value.includes('%') || !isIP(value)) {
    return undefined;
  }
  return value.replace(/^::ffff:(?=\d+\.)/i, '');
}

function site(value) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return url.origin.slice(0, 160);
    }
  } catch (error) {
    // A malformed client header must not affect a request.
  }
  return undefined;
}

function accessSource(address, headers = {}, trusted = edgeAddresses) {
  const peer = normalizeIp(address);
  const real = peer && trusted.has(peer) && normalizeIp(headers['x-real-ip']);
  const agent = headers['user-agent'] || '';
  const family = /(?:Edg|Firefox|Chrome|Safari|curl|PostmanRuntime|python-requests|axios|okhttp)\//i.exec(agent);
  return {
    clientIp: real || peer,
    via: real ? 'edge' : 'peer',
    site: site(headers.origin) || site(headers.referer),
    client: family ? family[0].slice(0, -1) : 'unknown',
  };
}

module.exports = { accessSource };
