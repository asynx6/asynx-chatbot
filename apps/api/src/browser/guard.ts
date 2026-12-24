/**
 * A loopback forward proxy that the server's browser must go through. It resolves every
 * destination itself and connects only to public addresses, which also covers redirects,
 * subresources and DNS rebinding. In local mode it also allows this computer (loopback), so
 * that apps under development can be tested; the rest of the local network stays blocked.
 */
import { lookup } from "node:dns/promises";
import { createServer, request, type Server } from "node:http";
import { BlockList, connect, isIP, type AddressInfo, type LookupFunction } from "node:net";
import { isBlockedAddress } from "../ssrf.js";

const local = new BlockList();
local.addSubnet("127.0.0.0", 8, "ipv4");
local.addAddress("::1", "ipv6");

/** Resolves a destination and returns how to connect to it, or throws if any address is not allowed. */
async function destination(host: string, loopback: boolean): Promise<{ host: string; lookup: LookupFunction; autoSelectFamily: true }> {
  const name = host.replace(/^\[|\]$/g, "");
  const family = isIP(name);
  const addresses = family ? [{ address: name, family }] : await lookup(name, { all: true });
  const allowed = (address: string) => !isBlockedAddress(address) ||
    (loopback && local.check(address, isIP(address) === 4 ? "ipv4" : "ipv6"));
  if (!addresses.length || !addresses.every((a) => allowed(a.address))) throw new Error("blocked_address");
  // Connect only to what was just checked. All of it is offered, because a local server may listen on ::1 or 127.0.0.1 only.
  const checked: LookupFunction = (_name, options, callback) =>
    options.all ? callback(null, addresses) : callback(null, addresses[0]!.address, addresses[0]!.family);
  return { host: name, lookup: checked, autoSelectFamily: true };
}

export function createGuard({ loopback = false } = {}): Server {
  const server = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url!);
        if (url.protocol !== "http:") throw new Error("protocol");
        const target = await destination(url.hostname, loopback);
        const headers = { ...req.headers };
        delete headers["proxy-connection"];
        const upstream = request({ ...target, port: url.port || 80, method: req.method, path: url.pathname + url.search, headers }, (answer) => {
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
        const upstream = connect({ ...(await destination(target.hostname, loopback)), port: Number(target.port || 80) }, () => {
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

const addresses = new Map<boolean, Promise<string>>();

/** One guard per loopback setting: the agent's browser and research's browser have different rules. */
export function startGuard(loopback: boolean): Promise<string> {
  let address = addresses.get(loopback);
  if (!address) {
    address = new Promise((resolve) => {
      const server = createGuard({ loopback }).listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
      server.unref();
    });
    addresses.set(loopback, address);
  }
  return address;
}
