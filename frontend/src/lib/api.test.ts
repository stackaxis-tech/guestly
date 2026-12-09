import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "./api";

type S = { accessToken: string; refreshToken?: string };

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

/** A signed-in client whose requests all get 401, and whose refresh behaves as given. */
function setup(refresh: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn((url: string) => (url.endsWith("/auth/refresh") ? refresh() : Promise.resolve(reply(401)))));
  const client = createClient<S>("/auth");
  const ended = vi.fn();
  client.onSessionEnd(ended);
  return { client, ended };
}

afterEach(() => vi.unstubAllGlobals());

describe("session refresh", () => {
  it("keeps the session when the network drops", async () => {
    const { client, ended } = setup(() => Promise.reject(new TypeError("offline")));
    await expect(client.request("/properties")).rejects.toMatchObject({ code: "network" });
    expect(ended).not.toHaveBeenCalled();
  });

  it("keeps the session when the server is having trouble", async () => {
    const { client, ended } = setup(() => Promise.resolve(reply(502)));
    await expect(client.request("/properties")).rejects.toMatchObject({ code: "unavailable" });
    expect(ended).not.toHaveBeenCalled();
  });

  it("signs out when the server says the session is over", async () => {
    const { client, ended } = setup(() => Promise.resolve(reply(401)));
    await expect(client.request("/properties")).rejects.toMatchObject({ status: 401 });
    expect(ended).toHaveBeenCalledOnce();
  });
});
