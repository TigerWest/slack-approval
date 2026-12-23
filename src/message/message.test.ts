import { describe, it, expect } from "vitest";
import { ApprovalState } from "../state";
import type { ApprovalConfig } from "../config";
import { createApprovalMessage, type Step } from ".";
import { createFakeChat } from "./fake-chat";

const step: Step = {
  stepId: "qa",
  runIdentity: "acme/repo-deploy-42-7-1",
  github: {
    actor: "alice",
    serverUrl: "https://github.com",
    repository: "acme/repo",
    runId: "42",
    workflow: "deploy",
    runnerOs: "Linux",
    actionsUrl: "https://github.com/acme/repo/actions/runs/42",
  },
};

function setup(opts: { config?: Partial<ApprovalConfig>; required?: string[]; minimum?: number } = {}) {
  const config: ApprovalConfig = {
    baseMessageTs: "",
    requiredApprovers: opts.required ?? ["U1", "U2"],
    minimumApprovalCount: opts.minimum ?? 2,
    baseMessagePayload: {},
    successMessagePayload: {},
    failMessagePayload: {},
    ...opts.config,
  };
  const state = new ApprovalState({
    requiredApprovers: config.requiredApprovers,
    minimumApprovalCount: config.minimumApprovalCount,
  });
  const fake = createFakeChat();
  const message = createApprovalMessage({ chat: fake.chat, channelId: "C1", config, state, step });
  return { fake, state, message };
}

const texts = (blocks: any[]) => JSON.stringify(blocks);

describe("publish", () => {
  it("posts a new default request with status and step-scoped buttons, returning its ts", async () => {
    const { fake, message } = setup();

    const ts = await message.publish();

    expect(ts).toBe("1700.000");
    const [post] = fake.of("postMessage");
    expect(post.channel).toBe("C1");
    expect(texts(post.blocks)).toContain("GitHub Actions Approval Request");
    expect(texts(post.blocks)).toContain("*Remaining Approvers:* <@U1>, <@U2>");
    const buttons = post.blocks[post.blocks.length - 1].elements;
    expect(buttons.map((b: any) => b.action_id)).toEqual([
      "slack-approval-approve-qa",
      "slack-approval-reject-qa",
    ]);
    expect(buttons.every((b: any) => b.value === "acme/repo-deploy-42-7-1")).toBe(true);
  });
});

describe("publish with a Base payload and baseMessageTs", () => {
  it("updates the existing message, keeping the Base payload above the Status blocks", async () => {
    const { fake, message } = setup({
      config: { baseMessageTs: "999.1", baseMessagePayload: { blocks: [{ type: "header", text: "Deploy" }] } },
    });

    const ts = await message.publish();

    expect(ts).toBe("999.1");
    expect(fake.of("postMessage")).toHaveLength(0);
    const [upd] = fake.of("update");
    expect(upd).toMatchObject({ channel: "C1", ts: "999.1", text: "GitHub Actions Approval Request #qa" });
    expect(upd.blocks[0]).toEqual({ type: "header", text: "Deploy" });
    expect(upd.blocks).toHaveLength(3);
  });
});

describe("showQueued", () => {
  it("replaces the buttons with a queued notice for the clicking user", async () => {
    const { fake, message } = setup();
    await message.publish();

    await message.showQueued("U1", "reject");

    const blocks = fake.last().args.blocks;
    expect(texts(blocks)).toContain("Queued rejection* from <@U1>");
    expect(texts(blocks)).not.toContain("slack-approval-approve-qa");
  });

  it("never throws when Slack fails", async () => {
    const { fake, message } = setup();
    await message.publish();
    fake.fail("update");
    await expect(message.showQueued("U1", "approve")).resolves.toBeUndefined();
  });
});

describe("showProgress", () => {
  it("re-renders Status blocks from the current state, at the published ts", async () => {
    const { fake, state, message } = setup();
    await message.publish();
    state.approve("U1");

    await message.showProgress();

    const upd = fake.last().args;
    expect(upd).toMatchObject({ channel: "C1", ts: "1700.000" });
    expect(texts(upd.blocks)).toContain("*Remaining Approvers:* <@U2>");
    expect(texts(upd.blocks)).toContain("Approvers: <@U1>");
    expect(texts(upd.blocks)).toContain("Approve (1 needed)");
  });

  it("throws when Slack fails", async () => {
    const { fake, message } = setup();
    await message.publish();
    fake.fail("update");
    await expect(message.showProgress()).rejects.toThrow();
  });
});

describe("showApproved", () => {
  it("uses successMessagePayload when given", async () => {
    const { fake, message } = setup({ config: { successMessagePayload: { text: "shipped" } } });
    await message.publish();
    await message.showApproved();
    expect(fake.last().args).toMatchObject({ ts: "1700.000", text: "shipped" });
  });

  it("otherwise shows the completed request with no buttons", async () => {
    const { fake, state, message } = setup({ minimum: 1 });
    await message.publish();
    state.approve("U1");
    await message.showApproved();
    const blocks = fake.last().args.blocks;
    expect(texts(blocks)).toContain("Approval Complete!");
    expect(texts(blocks)).not.toContain("slack-approval-approve-qa");
  });
});

describe("showRejected", () => {
  it("uses failMessagePayload when given", async () => {
    const { fake, message } = setup({ config: { failMessagePayload: { text: "nope" } } });
    await message.publish();
    await message.showRejected("U2");
    expect(fake.last().args).toMatchObject({ text: "nope" });
  });

  it("otherwise replaces the Status blocks with a rejection naming the user", async () => {
    const { fake, message } = setup();
    await message.publish();
    await message.showRejected("U2");
    const upd = fake.last().args;
    expect(upd.text).toBe("❌ Request rejected by <@U2>");
    expect(texts(upd.blocks)).toContain("Rejected by <@U2>");
    expect(texts(upd.blocks)).not.toContain("Remaining Approvers");
    expect(texts(upd.blocks)).toContain("GitHub Actions Approval Request");
  });
});

describe("showCancelled", () => {
  it("uses failMessagePayload when given", async () => {
    const { fake, message } = setup({ config: { failMessagePayload: { text: "nope" } } });
    await message.publish();
    await message.showCancelled();
    expect(fake.last().args).toMatchObject({ text: "nope" });
  });

  it("otherwise replaces the Status blocks so no buttons remain clickable", async () => {
    const { fake, message } = setup();
    await message.publish();
    await message.showCancelled();
    const blocks = fake.last().args.blocks;
    expect(texts(blocks)).toContain("Request Cancelled");
    expect(texts(blocks)).not.toContain("slack-approval-");
  });
});
