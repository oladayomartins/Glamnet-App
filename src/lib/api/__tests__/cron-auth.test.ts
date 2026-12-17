import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isCronRequest, logCronRefusal, logCronRun } from "../cron-auth";

function request(headers: Record<string, string>) {
  return new Request("https://glamnet.test/api/cron/releases", { headers });
}

const VERCEL = { "user-agent": "vercel-cron/1.0" };

describe("cron auth and logging", () => {
  let error: ReturnType<typeof vi.spyOn>;
  let info: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    info = vi.spyOn(console, "info").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("lets in only the right secret, and nothing at all without one", () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect(isCronRequest(request({ authorization: "Bearer s3cret" }))).toBe(true);
    expect(isCronRequest(request({ authorization: "Bearer wrong" }))).toBe(false);
    vi.stubEnv("CRON_SECRET", "");
    expect(isCronRequest(request({ authorization: "Bearer " }))).toBe(false);
  });

  it("says plainly when Vercel's scheduler is refused for want of a secret", () => {
    vi.stubEnv("CRON_SECRET", "");
    logCronRefusal(request(VERCEL), "releases");
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/\[cron releases\].*CRON_SECRET is not set/));
  });

  it("says when Vercel's secret doesn't match", () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    logCronRefusal(request({ ...VERCEL, authorization: "Bearer old" }), "settlements");
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/\[cron settlements\].*doesn't match/));
  });

  it("stays quiet when anyone else knocks", () => {
    vi.stubEnv("CRON_SECRET", "");
    logCronRefusal(request({ "user-agent": "curl/8.0" }), "releases");
    expect(error).not.toHaveBeenCalled();
  });

  it("logs one summary line per run", () => {
    logCronRun("releases", Date.now(), { autoReleased: { released: 2, failed: 0 }, closed: 1 });
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0][0]).toMatch(/^\[cron releases\] ran in \d+ms: \{"autoReleased":\{"released":2,"failed":0\},"closed":1\}$/);
  });
});
