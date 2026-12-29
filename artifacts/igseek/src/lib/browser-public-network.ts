// Server-only: resolve at the egress boundary and connect to the vetted IP,
// not the hostname. Browser-side URL checks alone do not prevent DNS rebinding.
import dns from "node:dns/promises";
import http from "node:http";
import net from "node:net";

const excluded = new net.BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.31.196.0", 24],
  ["192.52.193.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["192.175.48.0", 24],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  excluded.addSubnet(ip, bits, "ipv4");
for (const [ip, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  excluded.addSubnet(ip, bits, "ipv6");
const globalV6 = new net.BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(ip: string) {
  const family = net.isIP(ip);
  return family === 4
    ? !excluded.check(ip, "ipv4")
    : family === 6 &&
        !ip.includes("%") &&
        globalV6.check(ip, "ipv6") &&
        !excluded.check(ip, "ipv6");
}
function checkHost(host: string) {
  const name = host
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (
    net.isIP(name)
      ? !isPublicAddress(name)
      : !name.includes(".") ||
        !/^[a-z0-9.-]+$/.test(name) ||
        /(^|\.)(localhost|local|internal|localdomain|test|invalid|onion)$/.test(
          name,
        )
  )
    throw new Error("Non-public destination.");
  return name;
}
export function publicUrl(raw: string): URL {
  if (typeof raw !== "string" || raw.length > 4096)
    throw new Error("Invalid URL.");
  const url = new URL(raw);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new Error("Only public HTTP(S) on standard ports is supported.");
  }
  checkHost(url.hostname);
  return url;
}
// A watch repeats a request, so disallow credentials, query strings, and
// fragments and require TLS before allocating a browser/worker.
export function publicWatchUrl(raw:string): URL {
  const url=publicUrl(raw);
  if(url.protocol!=="https:"||url.search||url.hash)throw Error("Invalid watch target.");
  return url;
}
export async function resolvePublicHost(host: string): Promise<string> {
  const name = checkHost(host);
  if (net.isIP(name)) return name;
  let timer: NodeJS.Timeout | undefined;
  const records = await Promise.race([
    dns.lookup(name, { all: true, verbatim: true }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("Public DNS lookup timed out.")),
        4000,
      );
      timer.unref();
    }),
  ]).finally(() => clearTimeout(timer));
  if (!records.length || records.some((r) => !isPublicAddress(r.address)))
    throw new Error("Non-public DNS result.");
  return (records.find((r) => r.family === 4) ?? records[0]).address;
}

export async function openEgressProxy(): Promise<{
  server: string;
  close: () => void;
}> {
  const sockets = new Set<net.Socket>();
  let closed = false;
  function track(sock: net.Socket) {
    sockets.add(sock);
    sock.once("close", () => sockets.delete(sock));
    sock.on("error", () => {
      sock.destroy();
    });
    sock.setTimeout(30_000, () => sock.destroy());
  }
  const proxy = http.createServer(
    {
      maxHeaderSize: 32 * 1024,
      requestTimeout: 20_000,
      headersTimeout: 10_000,
    },
    async (req, res) => {
      try {
        const url = publicUrl(req.url || "");
        if (url.protocol !== "http:" || req.method === "CONNECT")
          throw new Error("Invalid method.");
        const address = await resolvePublicHost(url.hostname);
        if (closed || res.destroyed) return;
        const headers = { ...req.headers, host: url.host };
        // Never pass proxy credentials or client-defined routing headers upstream.
        for (const field of [
          "proxy-authorization",
          "proxy-connection",
          "forwarded",
          "x-forwarded-for",
          "connection",
          "upgrade",
          "keep-alive",
          "proxy-authenticate",
          "te",
          "trailer",
          "transfer-encoding",
          ...String(req.headers.connection || "")
            .toLowerCase()
            .split(",")
            .map((x) => x.trim()),
        ]) {
          if (field && field !== "host")
            delete (headers as http.OutgoingHttpHeaders)[field];
        }
        const upstream = http.request(
          {
            hostname: address,
            port: 80,
            path: url.pathname + url.search,
            method: req.method,
            headers,
            agent: false,
            timeout: 20_000,
          },
          (response) => {
            res.writeHead(response.statusCode || 502, response.headers);
            response.on("error", () => res.destroy());
            response.pipe(res);
          },
        );
        upstream.on("socket", track);
        upstream.on("timeout", () => upstream.destroy());
        upstream.on("error", () => {
          if (!res.headersSent) res.writeHead(502);
          res.end();
        });
        res.once("close", () => upstream.destroy());
        req.pipe(upstream);
      } catch {
        if (!res.headersSent) res.writeHead(403);
        res.end();
      }
    },
  );
  proxy.maxConnections = 96;
  proxy.on("connection", (s) => track(s));
  proxy.on("connect", async (req, client, head) => {
    try {
      const authority = req.url || "";
      if (!/^(?:[\w.-]+|\[[0-9a-fA-F:]+\]):443$/.test(authority))
        throw new Error("Invalid authority.");
      const url = publicUrl("https://" + authority);
      const address = await resolvePublicHost(url.hostname);
      if (closed || client.destroyed) return;
      const upstream = net.connect({ host: address, port: 443 }, () => {
        if (client.destroyed || closed) {
          upstream.destroy();
          return;
        }
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      track(upstream);
      upstream.on("close", () => client.destroy());
      client.on("close", () => upstream.destroy());
    } catch {
      client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
  });
  proxy.on("upgrade", (_req, socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", () => {
      proxy.off("error", reject);
      resolve();
    });
  });
  const port = (proxy.address() as net.AddressInfo).port;
  return {
    server: "http://127.0.0.1:" + port,
    close() {
      closed = true;
      proxy.close();
      for (const sock of sockets) sock.destroy();
    },
  };
}
