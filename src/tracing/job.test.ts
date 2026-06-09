import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
  ReadableSpan,
} from "@opentelemetry/sdk-trace-base";
import { mock } from "jest-mock-extended";
import { traceWorkflowRunJobs } from "./job";
import { WorkflowRunJobs } from "../github";

describe("traceWorkflowRunJobs Queued span", () => {
  let provider: BasicTracerProvider;
  let exporter: InMemorySpanExporter;

  const RUN_START = "2026-01-01T00:00:10.000Z";

  beforeEach(() => {
    exporter = new InMemorySpanExporter();
    provider = new BasicTracerProvider();
    provider.addSpanProcessor(new SimpleSpanProcessor(exporter));
  });

  afterEach(() => provider.shutdown());

  // A single job whose completed_at is null makes traceWorkflowRunJob
  // early-return, so only the root + Queued spans are produced — keeping the
  // assertion focused on the Queued span.
  function workflowWithFirstJobStartedAt(
    startedAt: string | null
  ): WorkflowRunJobs {
    return mock<WorkflowRunJobs>({
      workflowRun: {
        name: "workflow-name",
        workflow_id: 1,
        id: 1,
        run_number: 1,
        head_sha: "head-sha",
        repository: { full_name: "test/repo" },
        created_at: RUN_START,
        run_started_at: RUN_START,
        updated_at: "2026-01-01T00:05:00.000Z",
        pull_requests: [],
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      jobs: [{ started_at: startedAt, completed_at: null } as any],
    });
  }

  const queuedSpan = (): ReadableSpan =>
    exporter
      .getFinishedSpans()
      .find((s) => s.name === "Queued") as ReadableSpan;

  it("clamps to zero duration when the first job started before the run start", async () => {
    // 5s before the run start — would otherwise produce a negative -> wrapped duration
    await traceWorkflowRunJobs({
      provider,
      workflowRunJobs: workflowWithFirstJobStartedAt(
        "2026-01-01T00:00:05.000Z"
      ),
    });
    expect(queuedSpan().duration).toEqual([0, 0]);
  });

  it("clamps to zero duration when the first job started_at is null", async () => {
    // new Date(null) -> epoch 1970, the classic underflow trigger
    await traceWorkflowRunJobs({
      provider,
      workflowRunJobs: workflowWithFirstJobStartedAt(null),
    });
    expect(queuedSpan().duration).toEqual([0, 0]);
  });

  it("reports the real queue time when the first job started after the run", async () => {
    await traceWorkflowRunJobs({
      provider,
      workflowRunJobs: workflowWithFirstJobStartedAt(
        "2026-01-01T00:00:20.000Z"
      ),
    });
    expect(queuedSpan().duration).toEqual([10, 0]);
  });
});
