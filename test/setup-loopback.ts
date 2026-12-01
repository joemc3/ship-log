/**
 * Server test setup: make every supertest request reach the app under test.
 *
 * Why: supertest starts the app with `server.listen(0)` and then sends the
 * request to `http://127.0.0.1:<port>`. With no host, Node binds the IPv6
 * wildcard `::`, and macOS lets that bind succeed on a port another program
 * already holds on 127.0.0.1 (LM Studio, SteelSeries, Parallels, ... on a
 * desktop Mac). The request then goes to THAT program: a stray 426, 401 or empty
 * 400, about one full run in fifteen. Linux refuses the double bind, so CI never
 * saw it.
 *
 * Binding 127.0.0.1 up front is not possible: supertest reads the port
 * synchronously right after `listen(0)`, and Node binds asynchronously whenever a
 * host is given. So instead, just before supertest sends a request (its `end`,
 * which `.then`/`await` also go through), probe the port on 127.0.0.1: if the
 * connection does not arrive at the test's own server, rebind it to a fresh port
 * and point the request there. Test-only; no app code is involved.
 */
import { appendFileSync } from 'node:fs';
import { connect, type Server, type Socket } from 'node:net';
import Test from 'supertest/lib/test.js';

const PROBE_WAIT_MS = 200;
const MAX_REBINDS = 10;

/** Does a connection to 127.0.0.1:<port> arrive at `server`? */
function reachesServer(server: Server, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const client = connect(port, '127.0.0.1');
    const finish = (ours: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      server.off('connection', onConnection);
      client.destroy();
      resolve(ours);
    };
    const onConnection = (socket: Socket) => {
      // Our server accepted the probe: it is the one listening at that address.
      if (socket.remotePort === client.localPort) {
        socket.destroy();
        finish(true);
      }
    };
    server.prependListener('connection', onConnection);
    // Connected but our server never saw it: someone else holds 127.0.0.1:<port>.
    let timer = setTimeout(() => finish(false), PROBE_WAIT_MS);
    client.once('connect', () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(false), PROBE_WAIT_MS);
    });
    client.once('error', () => finish(false));
  });
}

/**
 * Make sure a listening test server is reachable at 127.0.0.1:<its port>,
 * rebinding it to fresh ports until it is. Returns the port to use.
 */
export async function claimLoopback(server: Server, caller = 'direct'): Promise<number> {
  for (let attempt = 0; attempt <= MAX_REBINDS; attempt++) {
    const port = (server.address() as { port: number }).port;
    if (await reachesServer(server, port)) return port;
    // Opt-in trace to a file (SHIPLOG_LOOPBACK_TRACE=<path>), to see the rebind
    // happen in a real run; vitest hides console output of passing tests.
    const trace = process.env.SHIPLOG_LOOPBACK_TRACE;
    if (trace) appendFileSync(trace, `${caller} 127.0.0.1:${port} held by another program; rebound\n`);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    server.listen(0); // same call supertest makes: binds synchronously
  }
  throw new Error('setup-loopback: no port on 127.0.0.1 reached the test server');
}

type TestInternals = {
  _server?: Server;
  url: string;
  end: (fn?: (err: unknown, res: unknown) => void) => unknown;
};

const PATCHED = Symbol.for('ship-log.setup-loopback');
const proto = Test.prototype as unknown as TestInternals & { [PATCHED]?: boolean };

if (!proto[PATCHED]) {
  proto[PATCHED] = true;
  const originalEnd = proto.end;
  proto.end = function patchedEnd(this: TestInternals, fn) {
    const server = this._server;
    // Only servers supertest started itself (an `app` it wrapped); a URL string
    // or a server the test started is left exactly as given.
    if (!server) return originalEnd.call(this, fn);
    claimLoopback(server, 'supertest').then(
      (port) => {
        this.url = this.url.replace(/^(https?:\/\/127\.0\.0\.1:)\d+/, `$1${port}`);
        originalEnd.call(this, fn);
      },
      (err: unknown) => {
        if (fn) fn(err, undefined);
        else throw err;
      },
    );
    return this;
  };
}
