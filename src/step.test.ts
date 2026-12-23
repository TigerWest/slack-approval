import { describe, it, expect } from "vitest";
import { readStep } from "./step";

const env = {
  GITHUB_SERVER_URL: "https://gh.example",
  GITHUB_REPOSITORY: "org/proj",
  GITHUB_RUN_ID: "7",
  GITHUB_ACTOR: "bob",
  GITHUB_WORKFLOW: "ci",
  RUNNER_OS: "macOS",
  GITHUB_RUN_NUMBER: "3",
  GITHUB_RUN_ATTEMPT: "2",
};

describe("readStep", () => {
  it("reads the GitHub run context and builds the Run identity", () => {
    expect(readStep("qa", env)).toEqual({
      stepId: "qa",
      runIdentity: "org/proj-ci-7-3-2",
      github: {
        actor: "bob",
        serverUrl: "https://gh.example",
        repository: "org/proj",
        runId: "7",
        workflow: "ci",
        runnerOs: "macOS",
        actionsUrl: "https://gh.example/org/proj/actions/runs/7",
      },
    });
  });

  it("defaults missing env vars to empty strings", () => {
    const step = readStep("qa", {});
    expect(step.runIdentity).toBe("--" + "--");
    expect(step.github.actionsUrl).toBe("//actions/runs/");
  });
});
