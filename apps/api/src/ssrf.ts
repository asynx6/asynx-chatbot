import { lookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, fetch } from "undici";
import { AppError } from "./errors.js";

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["100::", 64], ["2001::", 23], ["2002::", 16],
  ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
] as const) blocked.addSubnet(net, prefix, "ipv6");

export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  // BlockList matches IPv4-mapped IPv6 addresses (::ffff:a.b.c.d) against the IPv4 rules.
  return blocked.check(address, family === 4 ? "ipv4" : "ipv6");
}

/** Validates the address at connect time, which also defeats DNS rebinding. */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 4);
    if (addresses.some((a) => isBlockedAddress(a.address))) {
      return callback(new Error("blocked_address"), "", 4);
    }
    if (options.all) return callback(null, addresses);
    const first = addresses[0]!;
    callback(null, first.address, first.family);
  });
};
const guarded = new Agent({ connect: { lookup: safeLookup } });
const open = new Agent();

export type SafeFetch = (url: string, init?: Parameters<typeof fetch>[1]) => ReturnType<typeof fetch>;

export function createFetch(allowPrivate: boolean, redirect: "error" | "manual" = "error"): SafeFetch {
  return async (url, init) => {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    // IP literals skip DNS lookup, so they are checked here.
    if (!allowPrivate && isIP(host) && isBlockedAddress(host)) throw new AppError(400, "blocked_address");
    try {
      // Redirects are never followed here: they could forward credentials to another destination.
      return await fetch(url, { ...init, redirect, dispatcher: allowPrivate ? open : guarded });
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      const cause = (error as Error).cause as Error | undefined;
      throw new AppError(502, cause?.message === "blocked_address" ? "blocked_address" : "provider_unreachable");
    }
  };
}
