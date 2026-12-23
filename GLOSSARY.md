# Glossary

Domain language for slack-approval. Use these terms in code, comments, reviews and ADRs.

**Step**: one invocation of the action inside a workflow job, identified by `UNIQUE_STEP_ID`. One Step = one process = one Approval message. Parallel jobs run parallel Steps.
_Avoid_: job, instance.

**Run identity**: the button `value` (`aid` in code): `{repo}-{workflow}-{runId}-{runNumber}-{runAttempt}`. Proves a click belongs to *this* workflow run; clicks on stale buttons from earlier runs fail this check.
_Avoid_: aid, action id.

**Step action id**: the Slack `action_id` of a button: `slack-approval-{approve|reject}-{stepId}`. Routes a click to the Step that owns it. Distinct from Run identity: action id says *which Step*, Run identity says *which run*.

**Approval message**: the Slack message a Step renders its request into. Either posted fresh (its `ts` emitted as `mainMessageTs`) or an existing message updated via `baseMessageTs` (Steps chained onto one message).
_Avoid_: main message, base message (those name inputs, not the concept).
In code: the **Approval message module** (`src/message/`) owns it and its transitions (publish, queued, progress, approved, rejected, cancelled).

**Base payload**: user-supplied blocks/text (`baseMessagePayload`) shown above the Status blocks. When absent, the default request layout is used.

**Status blocks**: the two trailing blocks of an Approval message: approver status, then buttons (or "Approval Complete"). Re-rendered on every Approval.

**Required approvers**: Slack user IDs from the `approvers` input who may still approve. An approver moves from Required approvers to **Approvers** when they approve.

**Minimum approval count**: Approvals needed for the request to be **Approved**. Must not exceed the number of Required approvers.

**Approval**: one authorised approver clicking Approve. Each approver counts once.

**Rejection**: an authorised user (required or already approved) clicking Reject before the request is Approved. One Rejection ends the Step.

**Outcome**: how a Step ends, and its exit code:
- **Approved**: Minimum approval count reached → exit 0, message replaced by `successMessagePayload` if given.
- **Rejected**: a Rejection → exit 1, message replaced by `failMessagePayload` or the default rejection block.
- **Cancelled**: job cancelled or timed out (SIGTERM/SIGINT/SIGBREAK) → exit 1.

**Queued**: transient message state shown right after a click is accepted, before the Approval or Rejection is rendered.

**Foreign click**: a click whose Step action id belongs to another Step but arrived on this Step's socket, because Slack spreads clicks across every Socket Mode connection sharing the app token. It is acknowledged and the user is asked to click again; it never changes this Step's state.
