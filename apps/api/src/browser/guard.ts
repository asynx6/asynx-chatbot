/**
 * A loopback forward proxy that the server's browser must go through. It resolves every
 * destination itself and connects only to public addresses, which also covers redirects,
 * subresources and DNS rebinding.
 */
import { lookup } from "node:dns/promises";
import { createServer, request, type Server } from "node:http";
import { connect, isIP, type AddressInfo } from "node:net";
import { isBlockedAddress } from "../ssrf.js";

async function publicAddress(host: string): Promise<string> {
  const name = host.replace(/^\[|\]$/g, "");
  const addresses = isIP(name) ? [name] : (await lookup(name, { all: true })).map((a) => a.address);
  if (!addresses.length || addresses.some(isBlockedAddress)) throw new Error("blocked_address");
  return addresses[0]!;
}

export function createGuard(): Server {
  const server = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url!);
        if (url.protocol !== "http:") throw new Error("protocol");
        const address = await publicAddress(url.hostname);
        const headers = { ...req.headers };
        delete headers["proxy-connection"];
        const upstream = request({ host: address, port: url.port || 80, method: req.method, path: url.pathname + url.search, headers }, (answer) => {
          res.writeHead(answer.statusCode!, answer.headers);
          answer.pipe(res);
        });
        upstream.on("error", () => res.destroy());
        req.pipe(upstream);
      } catch {
        res.writeHead(403, { "content-type": "text/plain" }).end("Blocked: this address is not public.");
      }
    })();
  });
  // HTTPS and WebSockets arrive as CONNECT.
  server.on("connect", (req, client, head) => {
    client.on("error", () => {});
    void (async () => {
      try {
        const target = new URL(`http://${req.url}`);
        const upstream = connect(Number(target.port || 80), await publicAddress(target.hostname), () => {
          client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          upstream.write(head);
          upstream.pipe(client);
          client.pipe(upstream);
        });
        upstream.on("error", () => client.destroy());
        client.on("close", () => upstream.destroy());
      } catch {
        client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      }
    })();
  });
  return server;
}

let address: Promise<string> | undefined;

export function startGuard(): Promise<string> {
  return (address ??= new Promise((resolve) => {
    const server = createGuard().listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
    server.unref();
  }));
}
