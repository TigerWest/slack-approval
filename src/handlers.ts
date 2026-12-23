import type { Middleware, SlackActionMiddlewareArgs, BlockButtonAction } from "@slack/bolt";
import type { ApprovalState } from "./state";
import type { ApprovalMessage } from "./message";

type ButtonHandler = Middleware<SlackActionMiddlewareArgs<BlockButtonAction>>;
type Kind = "approve" | "reject";
type Logger = { info(m: string): void; warn(m: string): void; error(m: string): void };
type EphemeralClient = { chat: { postEphemeral(args: any): Promise<unknown> } };

export interface HandlerDeps {
  state: ApprovalState;
  message: ApprovalMessage;
  runIdentity: string;
  exit: (code: number) => void;
}

interface Click {
  userId: string;
  userName: string;
  tell(text: string): Promise<void>;
}

/** Acks, checks the click belongs to this run, and resolves who clicked. Returns null to ignore. */
async function acceptClick(
  args: Parameters<ButtonHandler>[0],
  runIdentity: string,
  kind: Kind,
): Promise<Click | null> {
  const { ack, action, body, client, logger } = args;
  await ack();

  if (action.type !== "button" || action.value !== runIdentity) {
    logger.warn(`Ignoring ${kind} action: type=${action.type} value=${action.value}, expected ${runIdentity}`);
    return null;
  }

  const userId = body.user?.id;
  const userName = (body.user as any)?.name || (body.user as any)?.username || "Unknown User";
  const channelId = body.channel?.id;
  logger.info(`${kind} click from ${userName} (${userId}) in channel ${channelId}`);
  if (!userId) {
    logger.error(`No user ID found in ${kind} request body`);
    return null;
  }

  const tell = (text: string) => postEphemeral(client as EphemeralClient, channelId ?? "", userId, text, logger);
  return { userId, userName, tell };
}

async function postEphemeral(client: EphemeralClient, channel: string, user: string, text: string, logger: Logger) {
  try {
    await client.chat.postEphemeral({ channel, user, text });
  } catch (err) {
    logger.error(`Failed to send ephemeral notification: ${err}`);
  }
}

export function createApproveHandler({ state, message, runIdentity, exit }: HandlerDeps): ButtonHandler {
  return async (args) => {
    const { logger } = args;
    let click: Click | null = null;
    try {
      click = await acceptClick(args, runIdentity, "approve");
      if (!click) return;
      const { userId, userName, tell } = click;

      if (state.hasApproved(userId)) return tell("You have already approved this request.");
      if (!state.isRequired(userId)) {
        logger.warn(`Unauthorized approval attempt by ${userName} (${userId})`);
        return tell("You are not authorized to approve this request.");
      }

      await message.showQueued(userId, "approve");
      const result = state.approve(userId);
      logger.info(`Approval result for ${userName}: ${result}`);

      try {
        if (result === "approved") await message.showApproved();
        else if (result === "remainApproval") await message.showProgress();
        else logger.warn(`Unexpected approval result: ${result}`);
      } catch (err) {
        logger.error(`Failed to update message: ${err}`);
        await tell("❌ Failed to update the approval message. Please try again.");
      }

      if (result === "approved") exit(0);
    } catch (err) {
      logger.error(`Error in approval action handler: ${err}`);
      await click?.tell("❌ An error occurred while processing your approval. Please try again.");
    }
  };
}

export function createRejectHandler({ state, message, runIdentity, exit }: HandlerDeps): ButtonHandler {
  return async (args) => {
    const { logger } = args;
    let click: Click | null = null;
    try {
      click = await acceptClick(args, runIdentity, "reject");
      if (!click) return;
      const { userId, userName, tell } = click;

      if (!state.canReject(userId)) {
        logger.warn(`Unauthorized rejection attempt by ${userName} (${userId})`);
        return tell("You are not authorized to reject this request.");
      }
      if (state.isFullyApproved) {
        return tell("This request has already been approved and cannot be rejected.");
      }

      logger.info(`Request rejected by ${userName}. Exiting with failure.`);
      await message.showQueued(userId, "reject");
      try {
        await message.showRejected(userId);
      } catch (err) {
        logger.error(`Failed to update message with rejection: ${err}`);
        await tell("❌ Failed to update the rejection message. The request will still be rejected.");
      }
      exit(1);
    } catch (err) {
      logger.error(`Error in rejection action handler: ${err}`);
      await click?.tell("❌ An error occurred while processing your rejection. Please try again.");
      exit(1);
    }
  };
}
