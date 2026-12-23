import * as core from "@actions/core";
import { App, LogLevel } from "@slack/bolt";
import { WebClient } from "@slack/web-api";
import { ApprovalState } from "./state";
import { createApprovalMessage } from "./message";
import { readStep } from "./step";
import { loadConfig } from "./config";
import { createApproveHandler, createRejectHandler } from "./handlers";

async function run(): Promise<void> {
  try {
    const config = loadConfig();
    const { slack, approval, uniqueStepId } = config;
    console.log("unique_step_id", uniqueStepId);

    const state = new ApprovalState({
      requiredApprovers: approval.requiredApprovers,
      minimumApprovalCount: approval.minimumApprovalCount,
    });

    const app = new App({
      token: slack.botToken,
      signingSecret: slack.signingSecret,
      appToken: slack.appToken,
      socketMode: true,
      port: 3000,
      logLevel: LogLevel.DEBUG,
    });

    const web = new WebClient(slack.botToken);
    const step = readStep(uniqueStepId);
    const message = createApprovalMessage({
      chat: web.chat,
      channelId: slack.channelId,
      config: approval,
      state,
      step,
      logger: { warn: (m) => core.warning(m) },
    });

    core.setOutput("mainMessageTs", await message.publish());

    let resolveExit!: (code: number) => void;
    const exitCode = new Promise<number>((resolve) => {
      resolveExit = resolve;
    });
    let signalled = false;
    const signalExit = (code: number) => {
      if (signalled) return;
      signalled = true;
      resolveExit(code);
    };

    const cancelHandler = async () => {
      try {
        await message.showCancelled();
      } catch (err) {
        core.warning(`Failed to update Slack message on cancel: ${err}`);
      }
      signalExit(1);
    };

    process.on("SIGTERM", cancelHandler);
    process.on("SIGINT", cancelHandler);
    process.on("SIGBREAK", cancelHandler);

    const handlerDeps = { state, message, runIdentity: step.runIdentity, exit: signalExit };
    app.action(`slack-approval-approve-${uniqueStepId}`, createApproveHandler(handlerDeps));
    app.action(`slack-approval-reject-${uniqueStepId}`, createRejectHandler(handlerDeps));

    // Catch-all: when multiple parallel jobs share one Slack app token, every job opens its
    // own Socket Mode connection and Slack load-balances clicks across them. A click can land
    // on a process whose handler isn't registered for that action_id; without an ack, Slack
    // shows the yellow ⚠️ triangle after 3s. This catch-all acks any slack-approval-* action
    // so foreign sockets stop timing out. The owning process's specific handler still runs in
    // parallel and performs the real state mutation + message updates.
    app.action(/^slack-approval-(approve|reject)-/, async ({ ack, action, respond, logger }) => {
      await ack();
      const aid = (action as { action_id?: string }).action_id;
      if (typeof aid !== "string" || aid.endsWith(`-${uniqueStepId}`)) {
        return;
      }
      logger.info(
        `Foreign action ${aid} received on step "${uniqueStepId}" socket; acked but ignored (owner socket did not pick it up).`,
      );
      if (!respond) return;
      try {
        await respond({
          response_type: "ephemeral",
          replace_original: false,
          text: "🔄 Click didn't reach the right approval handler — please click again. (Slack load-balances button clicks across parallel approval jobs; with N parallel approvals you may need a few tries before Slack routes the click to the owner.)",
        });
      } catch (err) {
        logger.warn(`Failed to send retry hint: ${err}`);
      }
    });

    await app.start(3000);
    console.log("Waiting Approval reaction.....");

    const code = await exitCode;

    try {
      await app.stop();
    } catch (err) {
      core.warning(`Failed to stop Slack app cleanly: ${err}`);
    }

    process.exit(code);
  } catch (error) {
    if (error instanceof Error) core.setFailed(error.message);
  }
}

run();
