import { describe, expect, test, vi } from "vitest";
import {
  createHostValidationFetch,
  isAllowedHost,
  isAllowedOrigin,
  isAllowedUpgradeRequest,
  resolveAllowedHosts,
} from "./hostValidation.ts";

describe("isAllowedHost", () => {
  test.each([
    "localhost",
    "localhost:3000",
    "LOCALHOST:3000",
    "localhost.",
    "app.localhost:3000",
    "a.b.localhost",
    "127.0.0.1",
    "127.0.0.1:3000",
    "192.168.0.10:8080",
    "[::1]",
    "[::1]:3000",
    "[2001:db8::1]:443",
    "::1",
  ])("allows %s by default", (host) => {
    expect(isAllowedHost(host, [])).toBe(true);
  });

  test.each([
    undefined,
    "",
    "   ",
    "rebind.attacker.example",
    "rebind.attacker.example:3000",
    "localhost.attacker.example",
    "evillocalhost",
    "127.0.0.1.attacker.example",
    "999.0.0.1",
    "[not-ipv6]:3000",
    "[::1",
    "localhost:abc",
  ])("rejects %s by default", (host) => {
    expect(isAllowedHost(host, [])).toBe(false);
  });

  test("allows an exact configured host case-insensitively", () => {
    expect(isAllowedHost("Viewer.Example:443", ["viewer.example"])).toBe(true);
    expect(isAllowedHost("viewer.example", ["VIEWER.example"])).toBe(true);
    expect(isAllowedHost("sub.viewer.example", ["viewer.example"])).toBe(false);
  });

  test("allows a domain and its subdomains for entries starting with a dot", () => {
    expect(isAllowedHost("example.com", [".example.com"])).toBe(true);
    expect(isAllowedHost("a.b.example.com:8080", [".example.com"])).toBe(true);
    expect(isAllowedHost("badexample.com", [".example.com"])).toBe(false);
  });
});

describe("resolveAllowedHosts", () => {
  test("includes the bind hostname and configured hosts", () => {
    expect(
      resolveAllowedHosts({ hostname: "my-machine.local", allowedHosts: ["viewer.example"] }),
    ).toEqual(["my-machine.local", "viewer.example"]);
  });

  test.each(["0.0.0.0", "::", "[::]"])("excludes the wildcard bind address %s", (hostname) => {
    expect(resolveAllowedHosts({ hostname, allowedHosts: [] })).toEqual([]);
  });
});

describe("isAllowedOrigin", () => {
  test("allows requests without an Origin header", () => {
    expect(isAllowedOrigin(undefined, "localhost:3000", [])).toBe(true);
  });

  test.each([
    "http://localhost:3000",
    "https://127.0.0.1",
    "http://127.1.2.3:8080",
    "http://[::1]:3000",
  ])("allows loopback origin %s by default", (origin) => {
    expect(isAllowedOrigin(origin, "localhost:3000", [])).toBe(true);
  });

  test.each([
    "null",
    "",
    "not a url",
    "http://evil.example",
    "https://localhost.evil.example",
    "http://203.0.113.5",
    "http://192.168.1.10:3000",
    "http://[2001:db8::1]",
  ])("rejects %s", (origin) => {
    expect(isAllowedOrigin(origin, "localhost:3000", [])).toBe(false);
  });

  test("allows an origin that matches the request Host", () => {
    expect(isAllowedOrigin("http://192.168.1.10:3000", "192.168.1.10:3000", [])).toBe(true);
    expect(isAllowedOrigin("http://192.168.1.10:3000", "192.168.1.11:3000", [])).toBe(false);
  });

  test("allows configured hosts", () => {
    expect(isAllowedOrigin("https://viewer.example", "localhost:3000", ["viewer.example"])).toBe(
      true,
    );
  });
});

describe("isAllowedUpgradeRequest", () => {
  test("requires both Host and Origin to be allowed", () => {
    expect(isAllowedUpgradeRequest({ host: "localhost:3000" }, [])).toBe(true);
    expect(
      isAllowedUpgradeRequest({ host: "localhost:3000", origin: "http://localhost:3000" }, []),
    ).toBe(true);
    expect(
      isAllowedUpgradeRequest({ host: "localhost:3000", origin: "http://evil.example" }, []),
    ).toBe(false);
    expect(isAllowedUpgradeRequest({ host: "rebind.attacker.example:3000" }, [])).toBe(false);
    expect(isAllowedUpgradeRequest({}, [])).toBe(false);
  });

  test("rejects an origin served from a foreign IP address", () => {
    expect(
      isAllowedUpgradeRequest({ host: "localhost:3000", origin: "http://203.0.113.5" }, []),
    ).toBe(false);
    expect(
      isAllowedUpgradeRequest(
        { host: "192.168.1.10:3000", origin: "http://192.168.1.10:3000" },
        [],
      ),
    ).toBe(true);
  });
});

describe("createHostValidationFetch", () => {
  const createFetch = (allowedHosts: readonly string[]) => {
    const handler = vi.fn(() => Promise.resolve(new Response("ok")));
    return { handler, fetch: createHostValidationFetch(allowedHosts, handler) };
  };

  test("passes requests with an allowed Host header through", async () => {
    const { handler, fetch } = createFetch([]);

    const response = await fetch(
      new Request("http://localhost:3000/api/version", { headers: { host: "localhost:3000" } }),
    );

    expect(response.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });

  test("rejects requests with a disallowed Host header", async () => {
    const { handler, fetch } = createFetch([]);

    const response = await fetch(
      new Request("http://rebind.attacker.example:3000/api/projects", {
        headers: { host: "rebind.attacker.example:3000" },
      }),
    );

    expect(response.status).toBe(403);
    expect(await response.text()).toContain("--allowed-hosts");
    expect(handler).not.toHaveBeenCalled();
  });

  test("rejects requests without a Host header", async () => {
    const { handler, fetch } = createFetch([]);

    const response = await fetch(new Request("http://localhost:3000/"));

    expect(response.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  test("ignores Origin for safe methods", async () => {
    const { handler, fetch } = createFetch([]);

    const response = await fetch(
      new Request("http://localhost:3000/api/version", {
        headers: { host: "localhost:3000", origin: "http://evil.example" },
      }),
    );

    expect(response.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });

  test("rejects unsafe methods from a disallowed Origin", async () => {
    const { handler, fetch } = createFetch([]);

    const response = await fetch(
      new Request("http://localhost:3000/api/claude-code/session-processes", {
        method: "POST",
        headers: { host: "localhost:3000", origin: "http://evil.example" },
      }),
    );

    expect(response.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  test("rejects unsafe methods from an Origin served on a foreign IP address", async () => {
    const { handler, fetch } = createFetch([]);

    const response = await fetch(
      new Request("http://localhost:3000/api/claude-code/session-processes", {
        method: "POST",
        headers: { host: "localhost:3000", origin: "http://203.0.113.5" },
      }),
    );

    expect(response.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  test("allows unsafe methods from an allowed or absent Origin", async () => {
    const { handler, fetch } = createFetch(["viewer.example"]);

    const sameOrigin = await fetch(
      new Request("http://viewer.example/api/x", {
        method: "DELETE",
        headers: { host: "viewer.example", origin: "https://viewer.example" },
      }),
    );
    const noOrigin = await fetch(
      new Request("http://localhost:3000/api/x", {
        method: "PUT",
        headers: { host: "localhost:3000" },
      }),
    );

    expect(sameOrigin.status).toBe(200);
    expect(noOrigin.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(2);
  });
});
