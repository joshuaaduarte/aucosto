import { describe, expect, it, vi } from "vitest";
import { forgetRequestReads, memoPerRequest } from "@/lib/request-memo";

// Outside a React server render there is no request scope, so every call
// must reach the read (route handlers, scripts and actions never see a
// stale memo). Inside a render React's cache() supplies one store per
// request; that path is covered by running the app (see the PR notes).
describe("memoPerRequest outside a render", () => {
  it("calls the read every time", async () => {
    const read = vi.fn(async (id: string) => ({ id }));
    const memo = memoPerRequest("test", read);
    await memo("a");
    await memo("a");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("hands out arrays as copies so callers can sort them", async () => {
    const shared = [3, 1, 2];
    const memo = memoPerRequest("arr", async () => shared);
    const list = await memo();
    list.sort();
    expect(shared).toEqual([3, 1, 2]);
  });

  it("passes failures through", async () => {
    const memo = memoPerRequest("fail", async () => {
      throw new Error("nope");
    });
    await expect(memo()).rejects.toThrow("nope");
    expect(() => forgetRequestReads()).not.toThrow();
  });
});
