// SPDX-License-Identifier: AGPL-3.0-only
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { signRelease } from "../../scripts/sign-release.ts";
import { startApi } from "../../src/api/index.ts";
import { updateRoutes } from "../../src/api/update.ts";
import { createBus } from "../../src/bus/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";
import {
  compareVersions,
  createUpdater,
  pickRelease,
  type Release,
} from "../../src/update/index.ts";
import { releaseStatement } from "../../src/update/signature.ts";

const releases = JSON.parse(
  readFileSync(new URL("../fixtures/update/releases.json", import.meta.url), "utf8"),
) as Release[];

describe("compareVersions", () => {
  test.each([
    ["0.1.0-alpha.2", "0.1.0-alpha.1", 1],
    ["0.1.0-alpha.10", "0.1.0-alpha.9", 1],
    ["0.1.0", "0.1.0-alpha.9", 1],
    ["0.1.0-beta.1", "0.1.0-alpha.9", 1],
    ["0.1.0-alpha.1", "0.1.0-alpha", 1],
    ["0.2.0-alpha.1", "0.1.9", 1],
    ["1.0.0", "0.99.99", 1],
    ["0.1.0-alpha.1", "0.1.0-alpha.1", 0],
    ["0.1.0-alpha.1", "0.1.0-alpha.2", -1],
  ])("%s vs %s → %i", (a, b, expected) => {
    expect(Math.sign(compareVersions(a, b))).toBe(expected);
  });
  test("rejects what is not semver", () => {
    expect(() => compareVersions("latest", "0.1.0")).toThrow();
  });
});

describe("pickRelease", () => {
  test("the newest published release with both assets", () => {
    // alpha.3 is a draft and alpha.10 has no .vsig: alpha.2 wins.
    expect(pickRelease(releases, "0.1.0-alpha.1")).toMatchObject({
      version: "0.1.0-alpha.2",
      notesUrl: "https://github.com/hypedesk/hypedesk/releases/tag/v0.1.0-alpha.2",
      installerUrl: expect.stringMatching(/HypeDesk-Setup-0\.1\.0-alpha\.2\.exe$/),
      signatureUrl: expect.stringMatching(/HypeDesk-Setup-0\.1\.0-alpha\.2\.exe\.vsig$/),
    });
  });
  test("nothing when the running version is the newest", () => {
    expect(pickRelease(releases, "0.1.0-alpha.2")).toBeUndefined();
    expect(pickRelease(releases, "0.2.0")).toBeUndefined();
  });
  test("skips tags that are not versions", () => {
    const odd = [{ ...releases[2], tag_name: "nightly" }] as Release[];
    expect(pickRelease(odd, "0.0.1")).toBeUndefined();
  });
});

// A GitHub with one release, serving the installer bytes and a signature made with `privatePem`.
function fakeGitHub(installer: Buffer, signature: string) {
  const base = "https://github.com/hypedesk/hypedesk/releases/download/v0.1.0-alpha.2";
  const release = {
    tag_name: "v0.1.0-alpha.2",
    draft: false,
    prerelease: true,
    html_url: "https://github.com/hypedesk/hypedesk/releases/tag/v0.1.0-alpha.2",
    body: "- Faster startup\n- Fixes the chat overlay\n ",
    assets: [
      {
        name: "HypeDesk-Setup-0.1.0-alpha.2.exe",
        browser_download_url: `${base}/HypeDesk-Setup-0.1.0-alpha.2.exe`,
        size: installer.length,
      },
      {
        name: "HypeDesk-Setup-0.1.0-alpha.2.exe.vsig",
        browser_download_url: `${base}/HypeDesk-Setup-0.1.0-alpha.2.exe.vsig`,
        size: signature.length,
      },
    ],
  };
  return vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    if (u.startsWith("https://api.github.com/repos/hypedesk/hypedesk/releases"))
      return Response.json([release]);
    if (u.endsWith(".exe")) return new Response(new Uint8Array(installer));
    if (u.endsWith(".vsig")) return new Response(signature);
    return new Response("not found", { status: 404 });
  });
}

const keys = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privatePem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
};

const signVersion = (data: Buffer, pem: string, version = "0.1.0-alpha.2") =>
  signRelease(releaseStatement(version, data), pem);

describe("createUpdater", () => {
  const installer = Buffer.from("MZ signed installer");
  const { publicPem, privatePem } = keys();
  const setup = (
    opts: {
      signature?: string;
      publicKey?: string;
      fetch?: typeof fetch;
      launch?: () => void | Promise<void>;
    } = {},
  ) => {
    const launch = vi.fn(opts.launch);
    const stop = vi.fn();
    const written: Record<string, Buffer> = {};
    const updater = createUpdater({
      current: "0.1.0-alpha.1",
      publicKey: opts.publicKey ?? publicPem,
      fetch:
        opts.fetch ??
        (fakeGitHub(
          installer,
          opts.signature ?? signVersion(installer, privatePem),
        ) as typeof fetch),
      launch,
      stop,
      write: async (name, data) => {
        written[name] = Buffer.from(data);
        return `C:\\Temp\\${name}`;
      },
    });
    return { updater, launch, stop, written };
  };

  test("starts with no update and finds the new release", async () => {
    const { updater } = setup();
    expect(updater.state()).toEqual({ status: "none", current: "0.1.0-alpha.1" });
    await updater.check();
    expect(updater.state()).toEqual({
      status: "available",
      current: "0.1.0-alpha.1",
      version: "0.1.0-alpha.2",
      notesUrl: "https://github.com/hypedesk/hypedesk/releases/tag/v0.1.0-alpha.2",
      notes: "- Faster startup\n- Fixes the chat overlay",
      size: installer.length,
    });
  });

  test("a network error leaves the state alone", async () => {
    const { updater } = setup({
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
    });
    await expect(updater.check()).resolves.toBeUndefined();
    expect(updater.state()).toEqual({ status: "none", current: "0.1.0-alpha.1" });
  });

  test("an HTTP error (rate limit) leaves the state alone", async () => {
    const { updater } = setup({
      fetch: (async () => new Response("{}", { status: 403 })) as typeof fetch,
    });
    await updater.check();
    expect(updater.state()).toEqual({ status: "none", current: "0.1.0-alpha.1" });
  });

  test("installs a verified installer silently, then stops the core (#291: setup restarts it)", async () => {
    const { updater, launch, stop, written } = setup();
    await updater.check();
    await updater.install();
    expect(written["HypeDesk-Setup-0.1.0-alpha.2.exe"]).toEqual(installer);
    expect(launch).toHaveBeenCalledWith("C:\\Temp\\HypeDesk-Setup-0.1.0-alpha.2.exe", [
      "/VERYSILENT",
      "/SUPPRESSMSGBOXES",
      "/NORESTART",
      "/RESTARTCORE",
    ]);
    expect(stop).toHaveBeenCalledOnce();
    expect(launch.mock.invocationCallOrder[0]).toBeLessThan(stop.mock.invocationCallOrder[0] ?? 0);
  });

  test.each([
    ["a tampered installer", { signature: signVersion(Buffer.from("MZ other"), privatePem) }],
    ["another key", { signature: signVersion(installer, keys().privatePem) }],
    [
      "an old installer under a new version",
      { signature: signVersion(installer, privatePem, "0.0.9") },
    ],
    ["a signature without the version", { signature: signRelease(installer, privatePem) }],
    ["a garbage signature", { signature: "garbage" }],
  ])("never runs %s", async (_, opts) => {
    const { updater, launch, stop, written } = setup(opts);
    await updater.check();
    await updater.install();
    expect(updater.state()).toMatchObject({
      status: "error",
      error: { code: "update.badSignature" },
    });
    expect(written).toEqual({});
    expect(launch).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  });

  test("a failed download is an error, not a crash", async () => {
    const gh = fakeGitHub(installer, signVersion(installer, privatePem));
    const { updater, launch } = setup({
      fetch: (async (url: string) =>
        url.endsWith(".exe") ? new Response("gone", { status: 404 }) : gh(url)) as typeof fetch,
    });
    await updater.check();
    await updater.install();
    expect(updater.state()).toMatchObject({
      status: "error",
      error: { code: "update.downloadFailed" },
    });
    expect(launch).not.toHaveBeenCalled();
  });

  test("a late installer chunk does not undo the error of a failed signature download (#518)", async () => {
    let push: (c: Uint8Array) => void = () => {};
    const gh = fakeGitHub(installer, signVersion(installer, privatePem));
    const { updater } = setup({
      fetch: (async (url: string) =>
        url.endsWith(".exe")
          ? new Response(
              new ReadableStream<Uint8Array>({
                start: (c) => {
                  push = (chunk) => c.enqueue(chunk);
                },
              }),
            )
          : url.endsWith(".vsig")
            ? new Response("gone", { status: 404 })
            : gh(url)) as typeof fetch,
    });
    await updater.check();
    await updater.install();
    expect(updater.state()).toMatchObject({ status: "error" });
    push(new Uint8Array(4));
    await new Promise((r) => setTimeout(r, 20));
    expect(updater.state()).toMatchObject({ status: "error" });
  });

  test("an installer that cannot start is an error and the core stays up (#518)", async () => {
    const { updater, stop } = setup({
      launch: async () => {
        throw new Error("spawn EACCES");
      },
    });
    await updater.check();
    await updater.install();
    expect(updater.state()).toMatchObject({ status: "error" });
    expect(stop).not.toHaveBeenCalled();
  });

  test("reports the step and the bytes received while installing", async () => {
    const seen: unknown[] = [];
    const chunks = [Buffer.from("MZ signed "), Buffer.from("installer")];
    const gh = fakeGitHub(installer, signVersion(installer, privatePem));
    const snap = () => {
      const s = updater.state();
      if (s.status === "downloading") seen.push([s.step, s.received, s.total]);
    };
    const { updater, launch } = setup({
      fetch: (async (url: string) => {
        if (!url.endsWith(".exe")) return gh(url);
        return new Response(
          new ReadableStream({
            async pull(ctrl) {
              const next = chunks.shift();
              if (next) ctrl.enqueue(new Uint8Array(next));
              else ctrl.close();
              await new Promise((res) => setTimeout(res, 0));
              snap();
            },
          }),
        );
      }) as typeof fetch,
    });
    await updater.check();
    launch.mockImplementation(snap);
    await updater.install();
    const total = installer.length;
    expect(seen).toContainEqual(["download", 10, total]);
    expect(seen).toContainEqual(["download", total, total]);
    expect(seen).toContainEqual(["launch", total, total]);
  });

  test("install without an available update throws", async () => {
    const { updater } = setup();
    await expect(updater.install()).rejects.toThrow();
  });

  test("routes: GET state, POST install", async () => {
    const { updater, launch } = setup();
    await updater.check();
    const get = await updateRoutes(updater).request("/");
    expect(await get.json()).toMatchObject({ status: "available", version: "0.1.0-alpha.2" });
    const post = await updateRoutes(updater).request("/install", { method: "POST" });
    expect(post.status).toBe(202);
    await vi.waitFor(() => expect(launch).toHaveBeenCalled());
  });

  test("routes: POST install with nothing to install is 409", async () => {
    const { updater } = setup();
    const post = await updateRoutes(updater).request("/install", { method: "POST" });
    expect(post.status).toBe(409);
    expect(await post.json()).toEqual({ error: "update.none" });
  });

  // Through the real API (#274): the write guard sits in front of /api/update, unlike `routes.request`.
  describe("mounted in the API", () => {
    const mounted = async () => {
      const { updater, launch } = setup();
      await updater.check();
      const memory = new Map<string, string>();
      const api = await startApi({
        bus: createBus(),
        secrets: new SecretStore({
          get: async (n) => memory.get(n) ?? null,
          set: async (n, v) => void memory.set(n, v),
          delete: async (n) => memory.delete(n),
        }),
        port: 0,
        update: updateRoutes(updater),
      });
      return { api, launch, url: `http://127.0.0.1:${api.port}/api/update/install` };
    };

    test("POST /api/update/install with the dashboard's JSON request installs", async () => {
      const { api, launch, url } = await mounted();
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        expect(res.status).toBe(202);
        await vi.waitFor(() => expect(launch).toHaveBeenCalledOnce());
      } finally {
        await api.close();
      }
    });

    test("a write without a JSON content-type is refused before the updater", async () => {
      const { api, launch, url } = await mounted();
      try {
        const res = await fetch(url, { method: "POST" });
        expect(res.status).toBe(415);
        expect(launch).not.toHaveBeenCalled();
      } finally {
        await api.close();
      }
    });
  });
});

describe("a failed setup (#291)", () => {
  const options = (failedFile: string) => ({
    current: "0.1.0-alpha.1",
    publicKey: keys().publicPem,
    fetch: (async () => new Response("[]")) as unknown as typeof fetch,
    launch: vi.fn(),
    stop: vi.fn(),
    write: async () => "",
    failedFile,
  });
  const marker = (body: object | string) => {
    const dir = mkdtempSync(join(tmpdir(), "hypedesk-failed-"));
    const file = join(dir, "update-failed.json");
    writeFileSync(file, typeof body === "string" ? body : JSON.stringify(body));
    return file;
  };
  const get = async (u: ReturnType<typeof createUpdater>) =>
    (await updateRoutes(u).request("/")).json() as Promise<Record<string, unknown>>;

  test("the marker setup leaves is reported with the state, translated by code", async () => {
    const file = marker({
      version: "0.1.0-alpha.2",
      reason: "webview2",
      at: "2026-12-09T10:00:00",
    });
    const u = createUpdater(options(file));
    expect(await get(u)).toEqual({
      status: "none",
      current: "0.1.0-alpha.1",
      failed: {
        version: "0.1.0-alpha.2",
        at: "2026-12-09T10:00:00",
        error: { code: "update.webViewMissing", params: { version: "0.1.0-alpha.2" } },
      },
    });
    const other = createUpdater(options(marker({ version: "0.1.0-alpha.2", reason: "x", at: "" })));
    expect((await get(other)).failed).toMatchObject({
      error: { code: "update.setupFailed", params: { version: "0.1.0-alpha.2" } },
    });
  });

  test("dismiss deletes the marker", async () => {
    const file = marker({ version: "0.1.0-alpha.2", reason: "webview2", at: "" });
    const u = createUpdater(options(file));
    const res = await updateRoutes(u).request("/dismiss", { method: "POST" });
    expect(res.status).toBe(204);
    expect(existsSync(file)).toBe(false);
    expect((await get(u)).failed).toBeUndefined();
  });

  test("a marker for this version or older (installed since) or unreadable is dropped", async () => {
    for (const body of [{ version: "0.1.0-alpha.1", reason: "webview2", at: "" }, "{oops", {}]) {
      const file = marker(body);
      expect((await get(createUpdater(options(file)))).failed).toBeUndefined();
      expect(existsSync(file)).toBe(false);
    }
    expect((await get(createUpdater(options(join(tmpdir(), "none.json"))))).failed).toBeUndefined();
  });
});

describe("a marker that cannot be deleted (#291)", () => {
  // A locked file (antivirus) must not stop the core: a read-only folder makes rmSync throw.
  test.skipIf(process.platform === "win32")("never throws, on start or on dismiss", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hypedesk-locked-"));
    const file = join(dir, "update-failed.json");
    const opts = {
      current: "0.1.0-alpha.1",
      publicKey: keys().publicPem,
      launch: vi.fn(),
      stop: vi.fn(),
      write: async () => "",
      failedFile: file,
    };
    try {
      writeFileSync(file, "{oops");
      chmodSync(dir, 0o500);
      expect(() => createUpdater(opts)).not.toThrow();
      chmodSync(dir, 0o700);
      writeFileSync(file, JSON.stringify({ version: "0.1.0-alpha.2", reason: "webview2" }));
      const u = createUpdater(opts);
      chmodSync(dir, 0o500);
      expect((await updateRoutes(u).request("/dismiss", { method: "POST" })).status).toBe(204);
      expect((await (await updateRoutes(u).request("/")).json()) as object).not.toHaveProperty(
        "failed",
      );
    } finally {
      chmodSync(dir, 0o700);
    }
  });

  test("an oversized marker or version is dropped", async () => {
    for (const body of [
      { version: "0.1.0-alpha.2", reason: "x".repeat(2000) },
      { version: `0.1.0-${"a".repeat(64)}` },
    ]) {
      const dir = mkdtempSync(join(tmpdir(), "hypedesk-big-"));
      const file = join(dir, "update-failed.json");
      writeFileSync(file, JSON.stringify(body));
      const u = createUpdater({
        current: "0.1.0-alpha.1",
        publicKey: keys().publicPem,
        launch: vi.fn(),
        stop: vi.fn(),
        write: async () => "",
        failedFile: file,
      });
      expect((await (await updateRoutes(u).request("/")).json()) as object).not.toHaveProperty(
        "failed",
      );
      expect(existsSync(file)).toBe(false);
    }
  });
});

describe("checking for updates (#452)", () => {
  const github = (status = 200) =>
    vi.fn(async () => (status === 200 ? Response.json([]) : new Response("{}", { status })));
  const make = (http: ReturnType<typeof github>) =>
    createUpdater({
      current: "0.1.0-alpha.1",
      publicKey: "unused",
      fetch: http as unknown as typeof fetch,
      write: async () => "",
      launch: vi.fn(),
      stop: vi.fn(),
    });
  const read = async (u: ReturnType<typeof make>, path = "/", method = "GET") =>
    (await updateRoutes(u).request(path, { method })).json() as Promise<Record<string, unknown>>;

  afterEach(() => vi.useRealTimers());

  test("GET reports when the last check ran and that it worked", async () => {
    const u = make(github());
    expect(await read(u)).not.toHaveProperty("checkedAt");
    await u.check();
    const body = await read(u);
    expect(body.checkedAt).toEqual(expect.any(Number));
    expect(body).not.toHaveProperty("checkError");
  });

  test.each([
    [403, "update.rateLimited"],
    [429, "update.rateLimited"],
    [500, "update.checkFailed"],
  ])("a check GitHub answers %i reports %s", async (status, code) => {
    const u = make(github(status));
    await u.check();
    expect(await read(u)).toMatchObject({ status: "none", checkError: { code } });
  });

  test("a network error reports update.checkFailed; the next good check clears it", async () => {
    let fail = true;
    const http = vi.fn(async () => {
      if (fail) throw new TypeError("fetch failed");
      return Response.json([]);
    });
    const u = make(http as unknown as ReturnType<typeof github>);
    await u.check();
    expect(await read(u)).toMatchObject({ checkError: { code: "update.checkFailed" } });
    fail = false;
    await u.check();
    expect(await read(u)).not.toHaveProperty("checkError");
  });

  test("POST /check checks now and answers the new state", async () => {
    const http = github();
    const u = make(http);
    const body = await read(u, "/check", "POST");
    expect(http).toHaveBeenCalledOnce();
    expect(body).toMatchObject({ status: "none", current: "0.1.0-alpha.1" });
    expect(body.checkedAt).toEqual(expect.any(Number));
  });

  test("POST /check asks GitHub at most once a minute (60 unauthenticated calls an hour)", async () => {
    vi.useFakeTimers();
    const http = github();
    const u = make(http);
    await Promise.all([read(u, "/check", "POST"), read(u, "/check", "POST")]);
    await read(u, "/check", "POST");
    expect(http).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    await read(u, "/check", "POST");
    expect(http).toHaveBeenCalledTimes(2);
  });

  test("start checks once, then only when asked (#455)", async () => {
    vi.useFakeTimers();
    const http = github();
    make(http).start();
    expect(http).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    expect(http).toHaveBeenCalledOnce();
  });

  test("GET ?wait=1 answers once the check at startup finished (#455)", async () => {
    let answer = (_: Response) => {};
    const http = vi.fn(() => new Promise<Response>((r) => (answer = r)));
    const u = make(http as unknown as ReturnType<typeof github>);
    u.start();
    const waiting = read(u, "/?wait=1");
    expect(await read(u)).not.toHaveProperty("checkedAt");
    answer(Response.json([]));
    expect((await waiting).checkedAt).toEqual(expect.any(Number));
  });

  test("GET ?wait=1 gives up after 15 s, and answers at once without a check at startup", async () => {
    vi.useFakeTimers();
    const u = make(vi.fn(() => new Promise<Response>(() => {})) as never);
    expect(await read(u, "/?wait=1")).toMatchObject({ status: "none" });
    u.start();
    const waiting = read(u, "/?wait=1");
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await waiting).not.toHaveProperty("checkedAt");
  });
});
