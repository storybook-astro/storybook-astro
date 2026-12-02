// Serves a Storybook under `/sb/` for the subpath browser tests, the way a
// reverse proxy does (nginx `location /sb/ { proxy_pass http://storybook/; }`):
// it forwards `/sb/*` to the target without the prefix and answers 404 for
// any other path, so a root-relative URL in a story fails the test.
//
//   node scripts/subpath-proxy.mjs <port> <target origin>
import { request as httpRequest, createServer } from 'node:http';

const [port, target] = [Number(process.argv[2]), new URL(process.argv[3])];
const PREFIX = '/sb/';

createServer((req, res) => {
  if (!req.url?.startsWith(PREFIX)) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end(`Not under ${PREFIX}: ${req.url}`);

    return;
  }

  const upstream = httpRequest(
    {
      hostname: target.hostname,
      port: target.port,
      method: req.method,
      path: `/${req.url.slice(PREFIX.length)}`,
      headers: { ...req.headers, host: target.host }
    },
    (response) => {
      res.writeHead(response.statusCode ?? 502, response.headers);
      response.on('error', (error) => res.destroy(error));
      response.pipe(res);
    }
  );

  upstream.on('error', (error) => {
    // A failure after the response started can only cut it short.
    if (res.headersSent) {
      res.destroy(error);
    } else {
      res.writeHead(502, { 'content-type': 'text/plain' }).end(String(error));
    }
  });
  req.pipe(upstream);
}).listen(port, '127.0.0.1');
