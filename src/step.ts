export interface GithubRunContext {
  actor: string;
  serverUrl: string;
  repository: string;
  runId: string;
  workflow: string;
  runnerOs: string;
  actionsUrl: string;
}

/** A Step: one invocation of the action, scoped by UNIQUE_STEP_ID, within one workflow run. */
export interface Step {
  stepId: string;
  /** Button value proving a click belongs to this workflow run. */
  runIdentity: string;
  github: GithubRunContext;
}

export function readGithubRunContext(env: NodeJS.ProcessEnv = process.env): GithubRunContext {
  const serverUrl = env.GITHUB_SERVER_URL || "";
  const repository = env.GITHUB_REPOSITORY || "";
  const runId = env.GITHUB_RUN_ID || "";
  return {
    actor: env.GITHUB_ACTOR || "",
    serverUrl,
    repository,
    runId,
    workflow: env.GITHUB_WORKFLOW || "",
    runnerOs: env.RUNNER_OS || "",
    actionsUrl: `${serverUrl}/${repository}/actions/runs/${runId}`,
  };
}

export function buildRunIdentity(ctx: GithubRunContext, env: NodeJS.ProcessEnv = process.env): string {
  return `${ctx.repository}-${ctx.workflow}-${ctx.runId}-${env.GITHUB_RUN_NUMBER || ""}-${env.GITHUB_RUN_ATTEMPT || ""}`;
}

export function readStep(stepId: string, env: NodeJS.ProcessEnv = process.env): Step {
  const github = readGithubRunContext(env);
  return { stepId, runIdentity: buildRunIdentity(github, env), github };
}
