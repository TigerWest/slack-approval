import type { ApprovalState } from "../state";
import type { Step } from "../step";

export function hasPayload(inputs: { text?: string; blocks?: unknown[] } | null | undefined): boolean {
  if (!inputs) return false;
  return (inputs.text?.length ?? 0) > 0 || (inputs.blocks?.length ?? 0) > 0;
}

const mention = (ids: readonly string[]) => ids.map((v) => `<@${v}>`).join(", ");

function section(text: string) {
  return { type: "section", text: { type: "mrkdwn", text } };
}

export function renderApprovalStatus(state: ApprovalState) {
  return section(
    `*Required Approvers Count:* ${state.minimumApprovalCount}\n*Remaining Approvers:* ${mention(state.remainingApprovers)}\n${
      state.approvers.length > 0 ? `Approvers: ${mention(state.approvers)} ` : ""
    }\n`,
  );
}

export function renderApprovalButtons(state: ApprovalState, step: Step) {
  if (state.isFullyApproved) {
    return section(
      `🎉 *Approval Complete!* All ${state.minimumApprovalCount} required approvals have been received.`,
    );
  }
  const button = (kind: "approve" | "reject", text: string, style: string) => ({
    type: "button",
    text: { type: "plain_text", emoji: true, text },
    style,
    value: step.runIdentity,
    action_id: `slack-approval-${kind}-${step.stepId}`,
  });
  return {
    type: "actions",
    elements: [
      button("approve", `✅ Approve (${state.remainingApprovalCount} needed)`, "primary"),
      button("reject", "❌ Reject", "danger"),
    ],
  };
}

function renderDefaultHeader(step: Step) {
  const ctx = step.github;
  return [
    section("GitHub Actions Approval Request"),
    {
      type: "section",
      fields: [
        { type: "mrkdwn", text: `*GitHub Actor:*\n${ctx.actor}` },
        { type: "mrkdwn", text: `*Repos:*\n${ctx.serverUrl}/${ctx.repository}` },
        { type: "mrkdwn", text: `*Actions URL:*\n${ctx.actionsUrl}` },
        { type: "mrkdwn", text: `*GITHUB_RUN_ID:*\n${ctx.runId}` },
        { type: "mrkdwn", text: `*Workflow:*\n${ctx.workflow}` },
        { type: "mrkdwn", text: `*RunnerOS:*\n${ctx.runnerOs}` },
      ],
    },
  ];
}

/** The request: Base payload (or default header) followed by the two Status blocks. */
export function renderRequest(
  basePayload: any,
  state: ApprovalState,
  step: Step,
): { text?: string; blocks: any[] } & Record<string, any> {
  const status = [renderApprovalStatus(state), renderApprovalButtons(state, step)];
  if (hasPayload(basePayload)) {
    return {
      ...basePayload,
      text: basePayload.text || `GitHub Actions Approval Request #${step.stepId}`,
      blocks: [...(basePayload.blocks ?? []), ...status],
    };
  }
  return { blocks: [...renderDefaultHeader(step), ...status] };
}

export function renderQueuedBlock(userId: string, kind: "approve" | "reject") {
  return section(`⏳ *Queued ${kind === "approve" ? "approval" : "rejection"}* from <@${userId}>...`);
}

export function renderRejectionBlock(userId: string, now: Date = new Date()) {
  return section(`❌ *Request Rejected*\nRejected by <@${userId}> on ${now.toLocaleString()}`);
}

export function renderCancelledBlock() {
  return section("⏹ *Request Cancelled*\nThe job was cancelled or timed out before a decision was made.");
}
