/**
 * Fork: reads Claude Code cloud sessions from claude.ai's internal, undocumented endpoints. Only
 * GET requests: this client can neither start, message nor change a session.
 *
 * Derived from RenanCode (https://github.com/renanrmsantos14/RenanCode, 04b2be7),
 * MIT License, Copyright (c) 2026 T3 Tools Inc.
 */
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

const API_BASE = "https://api.anthropic.com/v1/code/sessions";
const EVENT_PAGE_LIMIT = 200;
/** A poll of a mirrored session mostly finds a few events; tool results carry whole images. */
const FRESH_EVENTS_LIMIT = 25;
/** Newest events a first read takes; what a longer session did before that stays on claude.ai. */
const MAX_EVENT_PAGES = 20;

/** One claude.ai login: a Claude home and the file the CLI keeps its account details in. */
export interface ClaudeCloudLogin {
  readonly configDir: string;
  readonly accountFile: string;
}

const CloudSession = Schema.Struct({
  id: Schema.String,
  title: Schema.optional(Schema.NullOr(Schema.String)),
  status: Schema.optional(Schema.NullOr(Schema.String)),
  status_bucket: Schema.optional(Schema.NullOr(Schema.String)),
  worker_status: Schema.optional(Schema.NullOr(Schema.String)),
  requires_action_details_list: Schema.optional(Schema.NullOr(Schema.Array(Schema.Unknown))),
  environment_kind: Schema.optional(Schema.NullOr(Schema.String)),
  created_at: Schema.String,
  last_event_at: Schema.optional(Schema.NullOr(Schema.String)),
  config: Schema.optional(
    Schema.NullOr(Schema.Struct({ model: Schema.optional(Schema.NullOr(Schema.String)) })),
  ),
});
export type CloudSession = typeof CloudSession.Type;

const CloudEvent = Schema.Struct({
  sequence_num: Schema.Union([Schema.String, Schema.Number]),
  created_at: Schema.String,
  payload: Schema.optional(Schema.Unknown),
});
export type CloudEvent = typeof CloudEvent.Type;

const CloudSessionPage = Schema.Struct({ data: Schema.Array(CloudSession) });
const CloudSessionDetail = Schema.Struct({ response_shape: CloudSession });
const CloudEventPage = Schema.Struct({
  data: Schema.Array(CloudEvent),
  next_cursor: Schema.optional(Schema.NullOr(Schema.String)),
});

const Credentials = Schema.Struct({
  claudeAiOauth: Schema.Struct({ accessToken: Schema.String }),
});
const Account = Schema.Struct({
  oauthAccount: Schema.optional(
    Schema.Struct({ organizationUuid: Schema.optional(Schema.String) }),
  ),
});

/** Carries no cause on purpose: a request or file error could hold the login's token. */
export class ClaudeCloudHttpError extends Schema.TaggedError<ClaudeCloudHttpError>()(
  "ClaudeCloudHttpError",
  {
    operation: Schema.Literals(["read-login", "list-runs", "read-session", "list-events"]),
    /** The HTTP status, or null when no response came back or it could not be read. */
    status: Schema.NullOr(Schema.Number),
  },
) {
  override get message(): string {
    return this.operation === "read-login"
      ? "Claude's login could not be read from its home folder."
      : `Claude cloud ${this.operation} failed${this.status === null ? "" : ` (${this.status})`}.`;
  }
}

export class ClaudeCloudHttp extends Context.Service<
  ClaudeCloudHttp,
  {
    /** The sessions a trigger started. */
    readonly listRuns: (
      login: ClaudeCloudLogin,
      triggerId: string,
    ) => Effect.Effect<ReadonlyArray<CloudSession>, ClaudeCloudHttpError>;
    readonly readSession: (
      login: ClaudeCloudLogin,
      sessionId: string,
    ) => Effect.Effect<CloudSession, ClaudeCloudHttpError>;
    /** Events after `afterSequence`, oldest first. */
    readonly listEventsAfter: (
      login: ClaudeCloudLogin,
      sessionId: string,
      afterSequence: number,
    ) => Effect.Effect<ReadonlyArray<CloudEvent>, ClaudeCloudHttpError>;
  }
>()("t3/claudeCloud/ClaudeCloudHttp") {}

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const httpClient = yield* HttpClient.HttpClient;

  // Read on every request, so the CLI stays the only writer and refresher of the token.
  const authHeaders = Effect.fn("ClaudeCloudHttp.authHeaders")(
    function* (login: ClaudeCloudLogin) {
      const credentials = yield* fileSystem
        .readFileString(path.join(login.configDir, ".credentials.json"))
        .pipe(Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(Credentials))));
      const account = yield* fileSystem
        .readFileString(login.accountFile)
        .pipe(Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(Account))), Effect.option);
      const organization = Option.getOrUndefined(account)?.oauthAccount?.organizationUuid;
      return {
        authorization: `Bearer ${credentials.claudeAiOauth.accessToken}`,
        "anthropic-version": "2023-06-01",
        ...(organization === undefined ? {} : { "x-organization-uuid": organization }),
      };
    },
    // oxlint-disable-next-line t3code/require-error-cause -- a decode error can quote the credentials file, so the token would reach the logs
    Effect.mapError(() => new ClaudeCloudHttpError({ operation: "read-login", status: null })),
  );

  const getJson = Effect.fn("ClaudeCloudHttp.getJson")(function* <S extends Schema.Top>(
    login: ClaudeCloudLogin,
    url: string,
    schema: S,
    operation: ClaudeCloudHttpError["operation"],
  ) {
    const failed = (status: number | null) => new ClaudeCloudHttpError({ operation, status });
    const headers = yield* authHeaders(login);
    const response = yield* httpClient
      .execute(HttpClientRequest.get(url).pipe(HttpClientRequest.setHeaders(headers)))
      .pipe(
        Effect.timeout(Duration.seconds(15)),
        Effect.mapError(() => failed(null)),
      );
    if (response.status < 200 || response.status >= 300) return yield* failed(response.status);
    return yield* HttpClientResponse.schemaBodyJson(schema)(response).pipe(
      Effect.timeout(Duration.seconds(30)),
      Effect.mapError(() => failed(null)),
    );
  });

  const listRuns: ClaudeCloudHttp["Service"]["listRuns"] = (login, triggerId) =>
    getJson(
      login,
      `${API_BASE}?${new URLSearchParams({ trigger_id: triggerId })}`,
      CloudSessionPage,
      "list-runs",
    ).pipe(Effect.map((page) => page.data));

  const readSession: ClaudeCloudHttp["Service"]["readSession"] = (login, sessionId) =>
    getJson(
      login,
      `${API_BASE}/${encodeURIComponent(sessionId)}`,
      CloudSessionDetail,
      "read-session",
    ).pipe(Effect.map((detail) => detail.response_shape));

  const listEventsAfter: ClaudeCloudHttp["Service"]["listEventsAfter"] = Effect.fn(
    "ClaudeCloudHttp.listEventsAfter",
  )(function* (login, sessionId, afterSequence) {
    const events: Array<CloudEvent> = [];
    let cursor: string | null = null;
    // Newest first, so a long session is only paged back to what is already mirrored.
    for (let page = 0; page < MAX_EVENT_PAGES; page += 1) {
      const limit = page === 0 && afterSequence > 0 ? FRESH_EVENTS_LIMIT : EVENT_PAGE_LIMIT;
      const query = new URLSearchParams({ sort_order: "desc", limit: String(limit) });
      if (cursor !== null) query.set("cursor", cursor);
      const result: typeof CloudEventPage.Type = yield* getJson(
        login,
        `${API_BASE}/${encodeURIComponent(sessionId)}/events?${query}`,
        CloudEventPage,
        "list-events",
      );
      const fresh = result.data.filter((event) => Number(event.sequence_num) > afterSequence);
      events.push(...fresh);
      cursor = result.next_cursor ?? null;
      if (fresh.length < result.data.length || result.data.length === 0 || cursor === null) break;
    }
    return events.toSorted((left, right) => Number(left.sequence_num) - Number(right.sequence_num));
  });

  return ClaudeCloudHttp.of({ listRuns, readSession, listEventsAfter });
});

export const layer = Layer.effect(ClaudeCloudHttp, make);
