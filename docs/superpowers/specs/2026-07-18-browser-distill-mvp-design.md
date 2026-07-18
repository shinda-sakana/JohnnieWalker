# Browser Distill MVP Design

## Goal

Build a locally operated Chrome extension that extracts the current webpage, sends it to a local Next.js service for DeepSeek-powered knowledge distillation, presents structured knowledge cards, records user feedback, and evolves reusable personalization skills through manual and scheduled reviews.

The repository uses a pnpm workspace monorepo. The MVP is single-user, requires no authentication, and keeps the DeepSeek API key exclusively in the local backend process.

## Scope

The MVP includes:

- A Plasmo Chrome extension that extracts the current page and starts distillation.
- Knowledge cards with favorite, like, and dislike actions.
- A local Next.js application that provides both the management UI and HTTP API.
- DeepSeek integration through the AI SDK using `DEEPSEEK_API_KEY`.
- SQLite persistence for pages, jobs, cards, feedback, settings, skills, skill versions, and review runs.
- Manual personalization reviews and scheduled reviews, enabled by default with a 60-minute interval.
- Skill activation, editing, version inspection, and restoration.

The MVP excludes accounts, multi-user isolation, cloud synchronization, remote deployment, browser support other than Chrome, and rich-text skill editing.

## Architecture

The pnpm workspace contains four units:

- `apps/extension`: Plasmo extension with a popup, content extraction, card display, feedback actions, and a link to the management UI.
- `apps/web`: Next.js application containing the local dashboard, Route Handler API, model integration, and review scheduler.
- `packages/db`: SQLite schema, migrations, and repository functions.
- `packages/shared`: Shared validation schemas, API contracts, enums, and constants.

The Next.js process binds to the loopback interface. The extension calls its configured localhost URL. The API allows requests from the extension origin and the local management application; it does not expose the API key or accept a key from clients.

## Components

### Chrome extension

The popup shows backend connectivity, a Start Distilling action, request progress, errors, and the resulting cards. A content script extracts the page title, URL, metadata, and readable text. It does not execute model logic or persist secrets.

Card actions are independently toggleable: favorite represents saved content, while like and dislike are mutually exclusive preference signals. The settings action opens the local Next.js management application.

### Local web application

The dashboard contains:

- Home: aggregate counts, service status, and recent distillations.
- Cards: cards filtered by favorite, like, dislike, source, or date.
- Skills: active state, editable prompt content, version history, restoration, and manual review.
- Settings: automatic review enablement and interval in minutes.

Route Handlers expose health, distillation, card feedback, skills, reviews, and settings endpoints. Business services remain separate from HTTP handlers so they can be tested without running a server.

### Model boundary

A small model interface accepts a prompt and a validation schema. The production adapter uses the AI SDK with DeepSeek's OpenAI-compatible endpoint. Tests use a deterministic in-process adapter, avoiding network calls while exercising the real business flow.

Distillation loads all enabled skills, builds a bounded prompt from the extracted page, and requests structured cards. A card contains a title, concise summary, key points, optional tags, and source context.

Personalization review reads only feedback created since the last successful review. It asks the model to update the active personalization skill, stores a new immutable version, and points the skill to that version. A review with no new feedback is recorded as skipped and does not call the model.

### Persistence

SQLite is the source of truth. The schema represents:

- Page snapshots and their source URLs.
- Distillation jobs with `pending`, `running`, `succeeded`, or `failed` status.
- Knowledge cards associated with a job and page.
- Current card feedback state and timestamped feedback events.
- Skills, immutable skill versions, and the active version reference.
- Review runs with trigger, input range, status, and error details.
- Singleton local settings for scheduler enablement, interval, and last scheduler check.

Multi-record writes use transactions. Local database files and environment files are ignored by Git.

## Data Flow

1. The popup asks the content script for the active page snapshot.
2. The extension validates and submits the snapshot to the local distillation endpoint.
3. The backend creates a job, loads enabled skill versions, and requests structured output from DeepSeek.
4. The backend validates the response, stores cards transactionally, marks the job successful, and returns the cards.
5. The user toggles favorite, like, or dislike in either UI; the backend updates current state and appends a feedback event.
6. A manual action can start a review immediately. The scheduler also checks the configured interval and starts a review when due.
7. A successful review creates a new skill version while preserving all previous versions.

The scheduler uses a database-backed guard so overlapping ticks cannot review the same feedback range twice. It starts with the Next.js server process and is intended for the documented local Node.js runtime, not a serverless deployment.

## Error Handling and Security

Shared schemas validate all API inputs and structured model outputs. The UI distinguishes backend-unavailable, empty-page, invalid-response, model-provider, and persistence errors and offers a retry where safe.

Failed distillation and review jobs retain an error message suitable for the local user but never include the API key. Errors do not delete prior cards or skill versions. Model input is bounded to a documented maximum text length to control latency and cost.

The backend reads `DEEPSEEK_API_KEY` from `.env`, never returns it, and never logs request headers or environment values. CORS is restricted to the management application and Chrome-extension origins. Because this is a single-user loopback-only MVP, it has no login layer.

## Testing and Acceptance

Unit tests cover content cleanup, request and response validation, prompt construction, feedback transitions, review eligibility, review deduplication, and skill version changes. API integration tests cover health, distillation, feedback, settings updates, manual review, and relevant failure responses against a temporary SQLite database.

Build verification covers `packages/shared`, `packages/db`, `apps/web`, and `apps/extension`. A separate opt-in smoke command checks the configured DeepSeek key without making the normal test suite depend on external connectivity.

The MVP is accepted when a developer can install dependencies, initialize SQLite, start the local Next.js service, load the built extension into Chrome, distill a real webpage into cards, submit all three feedback types, run a manual review, observe an automatic review after a shortened test interval, and inspect or restore generated skill versions in the management UI.
