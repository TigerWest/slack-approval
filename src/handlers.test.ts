import { describe, it, expect, vi } from "vitest";
import { ApprovalState } from "./state";
import type { ApprovalConfig } from "./config";
import { createApproveHandler, createRejectHandler } from "./handlers";
import { createApprovalMessage } from "./message";
import { createFakeChat } from "./message/fake-chat";
import type { Step } from "./step";

const step: Step = {
  stepId: "qa",
  runIdentity: "RUN",
  github: { actor: "a", serverUrl: "s", repository: "r", runId: "1", workflow: "w", runnerOs: "L", actionsUrl: "u" },
};

async function setup(opts: { required?: string[]; minimum?: number; config?: Partial<ApprovalConfig> } = {}) {
  const config: ApprovalConfig = {
    baseMessageTs: "",
    requiredApprovers: opts.required ?? ["U1", "U2"],
    minimumApprovalCount: opts.minimum ?? 1,
    baseMessagePayload: {},
    successMessagePayload: {},
    failMessagePayload: {},
    ...opts.config,
  };
  const state = new ApprovalState(config);
  const fake = createFakeChat();
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const message = createApprovalMessage({ chat: fake.chat, channelId: "C1", config, state, step, logger });
  await message.publish();
  fake.calls.length = 0;
  const exit = vi.fn();
  const deps = { state, message, runIdentity: "RUN", exit };
  const ack = vi.fn();
  const click = (handler: any, user: any = { id: "U1", name: "alice" }, value = "RUN", type = "button") =>
    handler({
      ack,
      client: fake,
      body: { user, channel: { id: "OTHER" } },
      logger,
      action: { type, value, action_id: "x" },
    });
  return { state, fake, exit, deps, ack, click, logger };
}

const updates = (fake: ReturnType<typeof createFakeChat>) => fake.of("update");
const ephemerals = (fake: ReturnType<typeof createFakeChat>) => fake.of("postEphemeral").map((a) => a.text);

describe("approve", () => {
  it("final Approval: acks, shows queued then approved, exits 0", async () => {
    const h = await setup({ config: { successMessagePayload: { text: "yay" } } });

    await h.click(createApproveHandler(h.deps));

    expect(h.ack).toHaveBeenCalledOnce();
    const [queued, approved] = updates(h.fake);
    expect(JSON.stringify(queued.blocks)).toContain("Queued approval");
    expect(approved).toMatchObject({ channel: "C1", ts: "1700.000", text: "yay" });
    expect(h.exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("partial Approval: shows progress and does not exit", async () => {
    const h = await setup({ minimum: 2 });

    await h.click(createApproveHandler(h.deps));

    expect(JSON.stringify(updates(h.fake)[1].blocks)).toContain("Approve (1 needed)");
    expect(h.exit).not.toHaveBeenCalled();
  });

  it("ignores clicks from another run", async () => {
    const h = await setup();
    await h.click(createApproveHandler(h.deps), undefined, "STALE");
    expect(h.fake.calls).toHaveLength(0);
    expect(h.exit).not.toHaveBeenCalled();
  });

  it("ignores non-button actions", async () => {
    const h = await setup();
    await h.click(createApproveHandler(h.deps), undefined, "RUN", "static_select");
    expect(h.fake.calls).toHaveLength(0);
  });

  it("ignores clicks with no user", async () => {
    const h = await setup();
    await h.click(createApproveHandler(h.deps), {});
    expect(h.fake.calls).toHaveLength(0);
  });

  it("tells a user who already approved, without changing the message", async () => {
    const h = await setup({ minimum: 2 });
    const approve = createApproveHandler(h.deps);
    await h.click(approve);
    h.fake.calls.length = 0;

    await h.click(approve);

    expect(ephemerals(h.fake)).toEqual(["You have already approved this request."]);
    expect(updates(h.fake)).toHaveLength(0);
  });

  it("refuses users who are not Required approvers", async () => {
    const h = await setup();
    await h.click(createApproveHandler(h.deps), { id: "U9" });
    expect(ephemerals(h.fake)).toEqual(["You are not authorized to approve this request."]);
    expect(h.exit).not.toHaveBeenCalled();
  });

  it("still exits 0 when the approved update fails, after telling the user", async () => {
    const h = await setup();
    h.fake.fail("update");
    await h.click(createApproveHandler(h.deps));
    expect(ephemerals(h.fake)[0]).toContain("Failed to update the approval message");
    expect(h.exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("survives a failing ephemeral post", async () => {
    const h = await setup();
    h.fake.fail("postEphemeral");
    await expect(h.click(createApproveHandler(h.deps), { id: "U9" })).resolves.toBeUndefined();
    expect(h.logger.error).toHaveBeenCalled();
  });
});

describe("reject", () => {
  it("shows queued then rejected and exits 1", async () => {
    const h = await setup();

    await h.click(createRejectHandler(h.deps), { id: "U2" });

    const [queued, rejected] = updates(h.fake);
    expect(JSON.stringify(queued.blocks)).toContain("Queued rejection");
    expect(rejected.text).toBe("❌ Request rejected by <@U2>");
    expect(h.exit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("uses failMessagePayload when given", async () => {
    const h = await setup({ config: { failMessagePayload: { text: "nope" } } });
    await h.click(createRejectHandler(h.deps));
    expect(updates(h.fake)[1]).toMatchObject({ text: "nope" });
  });

  it("refuses unauthorised users and does not exit", async () => {
    const h = await setup();
    await h.click(createRejectHandler(h.deps), { id: "U9" });
    expect(ephemerals(h.fake)).toEqual(["You are not authorized to reject this request."]);
    expect(h.exit).not.toHaveBeenCalled();
  });

  it("refuses a Rejection after the request is Approved", async () => {
    const h = await setup();
    h.state.approve("U1");
    await h.click(createRejectHandler(h.deps));
    expect(ephemerals(h.fake)[0]).toContain("already been approved");
    expect(h.exit).not.toHaveBeenCalled();
  });

  it("ignores clicks from another run", async () => {
    const h = await setup();
    await h.click(createRejectHandler(h.deps), undefined, "STALE");
    expect(h.fake.calls).toHaveLength(0);
  });

  it("still exits 1 when the rejected update fails", async () => {
    const h = await setup();
    h.fake.fail("update");
    await h.click(createRejectHandler(h.deps));
    expect(ephemerals(h.fake)[0]).toContain("will still be rejected");
    expect(h.exit).toHaveBeenCalledExactlyOnceWith(1);
  });
});
