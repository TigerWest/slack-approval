# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A GitHub Action (Node 20, TypeScript) that posts a Slack message with Approve/Reject buttons and blocks the workflow step until enough approvers click Approve (exit 0), or someone clicks Reject / the job is cancelled (exit 1).

Domain terms (Step, Run identity, Step action id, Approval message, Status blocks, Outcome, Foreign click…) are defined in `GLOSSARY.md`. Use them.

## Build & development

- `yarn build`: bundles `src/index.ts` with `@vercel/ncc` into `dist/` (minified, source map, `licenses.txt`). **`dist/` is committed** and `action.yml` runs `dist/index.js`, so rebuild and commit `dist/` whenever `src/` changes. Consumers need no `npm install`.
- `yarn typecheck`: `tsc --noEmit`.
- `yarn test` / `yarn test:watch` / `yarn test:coverage`: vitest, `src/**/*.test.ts`.
- No linter or formatter is configured.

## Architecture

| Module | Role |
|---|---|
| `src/index.ts` | Wiring: config, Bolt `App` (Socket Mode), Approval message, handlers, signals, the Foreign click catch-all, exit. |
| `src/config.ts` | `loadConfig()`: env vars + action inputs. |
| `src/step.ts` | `readStep(stepId)`: GitHub run context + Run identity. |
| `src/state.ts` | `ApprovalState`: Required approvers, Approvers, Minimum approval count. |
| `src/message/` | **Approval message module**. `createApprovalMessage({ chat, channelId, config, state, step })` → `publish`, `showQueued`, `showProgress`, `showApproved`, `showRejected`, `showCancelled`. Owns `ts`, channel, payload fallbacks, button ids and the block layout (`blocks.ts` is internal; don't import it from outside). |
| `src/handlers.ts` | Approve/Reject button handlers: validate the click, apply it to `ApprovalState`, call message transitions, call `exit`. |

**Socket Mode, not webhooks.** The Bolt `App` opens an outbound WebSocket, so the runner needs no public ingress. Port 3000 is irrelevant.

**Exit is deferred.** Handlers and `cancelHandler` call `signalExit(code)` (first call wins). `run()` awaits that, stops the app, then `process.exit(code)`.

**State is in-memory**, one process per Step. No persistence, by design.

**Message rendering.** Every transition re-renders the whole message from the Base payload + current `ApprovalState`; nothing patches stored blocks. The two trailing blocks are the Status blocks. Updates always go to the configured `SLACK_CHANNEL_ID`. `showQueued` is best effort; the other transitions throw on Slack errors and the handler decides what to tell the user.

**Parallel Steps.** Each Step registers handlers for its own Step action ids (`slack-approval-{approve|reject}-{UNIQUE_STEP_ID}`); every caller must pass a distinct `UNIQUE_STEP_ID`. Steps sharing one app token each open a socket, and Slack spreads clicks across them, so a catch-all acks Foreign clicks and asks the user to click again. Handlers also ignore clicks whose button value isn't this run's Run identity.

## Testing

Tests go through module interfaces. One adapter fakes the Slack seam: `src/message/fake-chat.ts` records `postMessage` / `update` / `postEphemeral` and can be told to fail. Handler tests use the real Approval message with that fake. Not yet covered: `index.ts` (signals, catch-all, exit).

## Configuration surface

Env vars: `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `SLACK_APP_TOKEN` (`xapp-` app-level token, required for Socket Mode), `SLACK_CHANNEL_ID`, `UNIQUE_STEP_ID`.

Inputs: `approvers` (CSV of Slack user IDs, required), `minimumApprovalCount`, `baseMessageTs`, `baseMessagePayload`, `successMessagePayload`, `failMessagePayload`. Payload inputs are parsed as JSON (`getMultilineInput(...).join("")`); invalid JSON fails the action at startup.

The Slack App needs Socket Mode and the scopes in the README's App Manifest.
