import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { afterEach, expect, vi } from "vitest";
import { CcvOptionsService, resolveCcvOptions } from "./CcvOptionsService.ts";

describe("CcvOptionsService", () => {
  it.live("returns options before CLI options are loaded", () =>
    Effect.gen(function* () {
      const ccvOptionsService = yield* CcvOptionsService;
      const port = yield* ccvOptionsService.getCcvOptions("port");
      const hostname = yield* ccvOptionsService.getCcvOptions("hostname");

      expect(Number.isFinite(port)).toBe(true);
      expect(hostname.length).toBeGreaterThan(0);
    }).pipe(Effect.provide(CcvOptionsService.Live)),
  );

  it.live("loads verbose option from CLI", () =>
    Effect.gen(function* () {
      const ccvOptionsService = yield* CcvOptionsService;

      yield* ccvOptionsService.loadCliOptions({
        port: "3000",
        hostname: "localhost",
        verbose: true,
      });

      const verbose = yield* ccvOptionsService.getCcvOptions("verbose");
      expect(verbose).toBe(true);
    }).pipe(Effect.provide(CcvOptionsService.Live)),
  );

  it.live("normalizes the CLI base path", () =>
    Effect.gen(function* () {
      const ccvOptionsService = yield* CcvOptionsService;

      yield* ccvOptionsService.loadCliOptions({
        port: "3000",
        hostname: "localhost",
        basePath: "docs/ccv/",
      });

      const basePath = yield* ccvOptionsService.getCcvOptions("basePath");
      expect(basePath).toBe("/docs/ccv");
    }).pipe(Effect.provide(CcvOptionsService.Live)),
  );

  it.live("defaults verbose option to undefined", () =>
    Effect.gen(function* () {
      const ccvOptionsService = yield* CcvOptionsService;

      yield* ccvOptionsService.loadCliOptions({
        port: "3000",
        hostname: "localhost",
      });

      const verbose = yield* ccvOptionsService.getCcvOptions("verbose");
      expect(verbose).toBeUndefined();
    }).pipe(Effect.provide(CcvOptionsService.Live)),
  );

  it.live("parses comma-separated allowed hosts from CLI", () =>
    Effect.gen(function* () {
      const ccvOptionsService = yield* CcvOptionsService;

      yield* ccvOptionsService.loadCliOptions({
        port: "3000",
        hostname: "localhost",
        allowedHosts: " viewer.example, .example.com ,,",
      });

      const allowedHosts = yield* ccvOptionsService.getCcvOptions("allowedHosts");
      expect(allowedHosts).toEqual(["viewer.example", ".example.com"]);
    }).pipe(Effect.provide(CcvOptionsService.Live)),
  );
});

describe("resolveCcvOptions allowedHosts", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("defaults to an empty list", () => {
    vi.stubEnv("CCV_ALLOWED_HOSTS", undefined);
    expect(resolveCcvOptions({ port: "3000", hostname: "localhost" }).allowedHosts).toEqual([]);
  });

  it("falls back to CCV_ALLOWED_HOSTS", () => {
    vi.stubEnv("CCV_ALLOWED_HOSTS", "a.example,b.example");
    expect(resolveCcvOptions({ port: "3000", hostname: "localhost" }).allowedHosts).toEqual([
      "a.example",
      "b.example",
    ]);
  });

  it("prefers the CLI option over CCV_ALLOWED_HOSTS", () => {
    vi.stubEnv("CCV_ALLOWED_HOSTS", "env.example");
    expect(
      resolveCcvOptions({ port: "3000", hostname: "localhost", allowedHosts: "cli.example" })
        .allowedHosts,
    ).toEqual(["cli.example"]);
  });
});
