import { describe, expect, it } from "vitest";
import { appMeta, isRemovedAiKey, removeAiData } from "@/data/registry";

describe("removed AI chat", () => {
  it("deletes saved chats, AI settings and keys, and keeps everything else", async () => {
    await appMeta.set("ai:settings", { anthropicKey: "sk-ant-secret" });
    await appMeta.set("ai:chat:c1", { id: "c1", messages: [] });
    await appMeta.set("ai:chats:w1", [{ id: "c1" }]);
    await appMeta.set("gmail:ai", true);
    await appMeta.set("gmail:tokens", { accessToken: "a1" });
    await appMeta.set("spotify:tokens", { accessToken: "s1" });

    await removeAiData();
    await removeAiData(); // nothing left to remove the second time

    expect(await appMeta.get("ai:settings")).toBeUndefined();
    expect(await appMeta.get("ai:chat:c1")).toBeUndefined();
    expect(await appMeta.get("ai:chats:w1")).toBeUndefined();
    expect(await appMeta.get("gmail:ai")).toBeUndefined();
    expect(await appMeta.get("gmail:tokens")).toEqual({ accessToken: "a1" });
    expect(await appMeta.get("spotify:tokens")).toEqual({ accessToken: "s1" });
  });

  it("matches only the AI chat's keys", () => {
    expect(isRemovedAiKey("ai:usage-ledger")).toBe(true);
    expect(isRemovedAiKey("gmail:ai")).toBe(true);
    expect(isRemovedAiKey("preferences")).toBe(false);
    expect(isRemovedAiKey("gmail:aim")).toBe(false);
    expect(isRemovedAiKey("air:thing")).toBe(false);
  });
});
