import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { patchVaryHost, withHostVary } from "./vary-host";

describe("withHostVary", () => {
  test.each([
    [undefined, "Host"],
    ["", "Host"],
    ["rsc, next-router-state-tree", "rsc, next-router-state-tree, Host"],
    ["Accept-Encoding, host", "Accept-Encoding, host"],
    ["*", "*"],
    [["a", "b"], "a, b, Host"],
  ])("%j -> %s", (input, out) => expect(withHostVary(input as string | undefined)).toBe(out));
});

// Servidor Node real: imita lo que hace Next 16 (res.setHeader('Vary', ...) pisa el Vary previo) y comprueba que
// el parche igual deja `Host` en la respuesta que sale por el socket.
describe("patchVaryHost sobre un servidor http real", () => {
  const proto = http.ServerResponse.prototype as unknown as NonNullable<Parameters<typeof patchVaryHost>[0]>;
  const original = proto.writeHead;
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    patchVaryHost(proto);
    patchVaryHost(proto); // idempotente
    server = http.createServer((req, res) => {
      res.setHeader("Vary", "Host"); // lo que haya puesto antes el proxy
      res.setHeader("Vary", "rsc, next-router-state-tree"); // Next lo pisa
      if (req.url === "/con-writehead") {
        res.writeHead(200, { Vary: "Accept-Encoding", "Content-Type": "text/plain" });
        res.end("ok");
        return;
      }
      res.end("ok");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    proto.writeHead = original;
    delete (proto as unknown as Record<symbol, unknown>)[Symbol.for("miong.varyHostPatched")];
    await new Promise((r) => server.close(r));
  });

  test("agrega Host al Vary que dejó Next, una sola vez", async () => {
    const res = await fetch(`${base}/catalogo`);
    expect(res.headers.get("vary")).toBe("rsc, next-router-state-tree, Host");
  });
  test("también si el Vary viene en las cabeceras de writeHead()", async () => {
    const res = await fetch(`${base}/con-writehead`);
    expect(res.headers.get("vary")).toBe("Accept-Encoding, Host");
  });
  test("no toca los recursos con hash de Next", async () => {
    const res = await fetch(`${base}/_next/static/chunks/x.js`);
    expect(res.headers.get("vary")).toBe("rsc, next-router-state-tree");
  });
});
