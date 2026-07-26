import type {
  CompletionRequest,
  CompletionResponse,
  CompletionStreamEnvelope,
  CompletionStreamRequest,
  CompletionDocumentContext,
} from "@browser-distill/shared"
import type { EditorAdapter, EditorContext, InputEditorChange } from "./editor"
import { derivePureInsertion } from "./input-delta"
import type { CompletionDebugSink } from "./debug"
import type { CompletionPopup } from "./popup"
import {
  initialCompletionState,
  reduceCompletion,
  type CompletionEffect,
  type CompletionEvent,
} from "./session"
import { resolveEditorAdapter } from "./site-adapters"
import { createStreamingTrieAssembler } from "./streaming-trie"
import { copyForStage } from "./popup"
import type { LiveTreeClient } from "../live-tree/client"
import { createRequestTraceId, sanitizeAnchor, summarizeCandidates } from "./request-trace"

const semanticTokens = (values: string[]) => [...new Set(values
  .flatMap(value => value.normalize("NFKC").toLocaleLowerCase().match(/[\p{L}\p{N}_-]{2,}/gu) ?? [])
  .filter(Boolean))].slice(0, 200)

const digestTokens = (tokens: string[]) => {
  let hash = 2166136261
  for (const character of tokens.join("\u0000")) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return (hash >>> 0).toString(16)
}

export function fallbackDocumentContext(context: EditorContext): CompletionDocumentContext {
  const directText = `${context.before}${context.after}`.slice(-12_000)
  const active = { id: "fallback-active", childIds: [], domPath: [], tag: "editor", attributes: {}, directText, stats: { childCount: 0, textChars: Array.from(directText).length } }
  const tokens = semanticTokens([directText, ...context.blocks])
  return {
    treeId: "fallback-tree", treeVersion: 1, activeNodeId: active.id,
    initialDisclosure: { treeId: "fallback-tree", version: 1, nodes: [{ ...active, depth: 0 }] },
    caretDisclosure: { treeId: "fallback-tree", version: 1, activeNodeId: active.id, ancestors: [], active, precedingSiblings: [], followingSiblings: [], children: [], caret: { before: context.before, after: context.after } },
    semanticSignature: { regionKey: active.id, digest: digestTokens(tokens), tokens }, recentEdits: [],
  }
}

export function fromDisclosures(initial: any, caret: any): CompletionDocumentContext {
  const headingIds = caret.ancestors
    .filter((node: any) => /^h[1-6]$/.test(node.tag) || node.role === "heading")
    .map((node: any) => node.id)
  const tokens = semanticTokens([
    caret.active.directText,
    caret.caret.before,
    caret.caret.after,
    ...caret.precedingSiblings.map((node: any) => node.directText),
    ...caret.followingSiblings.map((node: any) => node.directText),
  ])
  return {
    treeId: caret.treeId,
    treeVersion: caret.version,
    activeNodeId: caret.activeNodeId,
    initialDisclosure: initial,
    caretDisclosure: caret,
    semanticSignature: {
      regionKey: [caret.activeNodeId, ...headingIds].join(":"),
      digest: digestTokens(tokens),
      tokens,
    },
    recentEdits: [],
  }
}

export type ControllerEventSource = {
  addEventListener(type: string, listener: (event: any) => void): void
  removeEventListener(type: string, listener: (event: any) => void): void
}

export function createCompletionController(deps: {
  adapters: EditorAdapter[]
  popup: CompletionPopup
  complete?(input: CompletionRequest, signal?: AbortSignal): Promise<CompletionResponse>
  stream?(
    input: CompletionStreamRequest,
    handlers: { onEvent(event: CompletionStreamEnvelope): void; onError?(message: string): void },
    signal?: AbortSignal,
  ): Promise<void>
  eventSource?: ControllerEventSource
  getActiveTarget?: () => EventTarget | null
  pageUrl?: string
  pageTitle?: string
  setTimer?: (callback: () => void, delay: number) => unknown
  clearTimer?: (timer: unknown) => void
  debug?: CompletionDebugSink
  liveTree?: LiveTreeClient
}) {
  const eventSource = deps.eventSource ?? document
  const getActiveTarget = deps.getActiveTarget ?? (() => document.activeElement)
  const setTimer = deps.setTimer ?? ((callback, delay) => setTimeout(callback, delay))
  const clearTimer =
    deps.clearTimer ?? (timer => clearTimeout(timer as ReturnType<typeof setTimeout>))
  let state = initialCompletionState()
  let adapter: EditorAdapter | undefined
  let observedBinding: EventTarget | undefined
  let stopObserving: (() => void) | undefined
  let timer: unknown
  let request: AbortController | undefined
  let started = false
  let internalInsertion = false
  let lastContext: EditorContext | undefined
  let pendingInput: { context: EditorContext; collapsed: boolean } | undefined
  let compositionBaseline: { context: EditorContext; collapsed: boolean } | undefined
  const streamAssembler = createStreamingTrieAssembler()
  const sessionId = crypto.randomUUID()
  const debug: CompletionDebugSink = deps.debug ?? (() => undefined)
  let requestOrdinal = 0
  let activeTrace: { requestId: string; revision: number; startedAt: number } | undefined
  let effectCause = "unknown"
  let effectRequestId: string | undefined

  const trace = (category: Parameters<CompletionDebugSink>[0], name: string, data: Record<string, unknown> = {}) =>
    debug(category, name, { requestId: activeTrace?.requestId ?? effectRequestId, ...data })

  const abortActiveRequest = (reason: string) => {
    if (!request || request.signal.aborted) return
    trace("request", "request-aborted", {
      reason,
      elapsedMs: activeTrace ? performance.now() - activeTrace.startedAt : undefined,
      ...summarizeCandidates(streamAssembler.list()),
    })
    request.abort()
    request = undefined
    activeTrace = undefined
  }

  const cancelTimer = () => {
    if (timer === undefined) return
    clearTimer(timer)
    timer = undefined
  }

  const apply = (effect: CompletionEffect) => {
    debug("effect", effect.type, effect as unknown as Record<string, unknown>)
    switch (effect.type) {
      case "schedule-prediction":
        cancelTimer()
        timer = setTimer(() => {
          timer = undefined
          dispatch({ type: "prediction-timer-elapsed" })
        }, effect.delayMs)
        break
      case "cancel-prediction":
        cancelTimer()
        abortActiveRequest(effectCause)
        break
      case "request-prediction": {
        if (!adapter) {
          trace("request", "request-skipped", { reason: "adapter-unavailable" })
          activeTrace = undefined
          return
        }
        const context = adapter.readContext()
        const anchor = adapter.fingerprint()
        if (!context || anchor !== effect.anchor) {
          trace("request", "request-skipped", {
            reason: !context ? "context-unavailable" : "anchor-mismatch",
            expectedAnchor: sanitizeAnchor(effect.anchor),
            actualAnchor: anchor ? sanitizeAnchor(anchor) : undefined,
          })
          activeTrace = undefined
          return
        }
        const current = new AbortController()
        request = current
        const requestStartedAt = activeTrace?.startedAt ?? performance.now()
        let previewLogged = false
        let terminalLogged = false
        const input: CompletionRequest = {
          pageUrl: deps.pageUrl ?? location.href,
          pageTitle: deps.pageTitle ?? document.title,
          ...context,
          committedText: state.committedText,
          anchorFingerprint: effect.anchor,
          revision: effect.revision,
        }
        trace("request", "request-created", {
          anchor: sanitizeAnchor(effect.anchor),
          revision: effect.revision,
          adapter: adapter.id,
        })
        trace("request", "controller-start", {
          anchor: sanitizeAnchor(effect.anchor),
          revision: effect.revision,
          adapter: adapter.id,
        })
        trace("latency", "request-open", { revision: effect.revision })
        if (deps.stream) {
          streamAssembler.reset()
          const failStream = () => {
            for (const candidate of streamAssembler.list()) {
              if (candidate.terminal) continue
              streamAssembler.apply(
                {
                  type: "candidate-error",
                  candidateId: candidate.id,
                  message: "Completion stream interrupted before candidate terminal",
                },
                effect.revision,
              )
            }
            dispatch({
              type: "prediction-failed",
              streamCandidates: streamAssembler.list(),
            })
          }
          void (async () => {
            let documentContext = fallbackDocumentContext(context)
            if (deps.liveTree) {
              trace("request", "tree-flush-start", {
                elapsedMs: performance.now() - requestStartedAt,
              })
              await deps.liveTree.flush()
              trace("request", "tree-flush-complete", {
                elapsedMs: performance.now() - requestStartedAt,
              })
              if (current.signal.aborted || adapter?.fingerprint() !== effect.anchor) {
                trace("request", "request-invalidated", {
                  stage: "after-tree-flush",
                  reason: current.signal.aborted ? "aborted" : "anchor-changed",
                  actualAnchor: adapter?.fingerprint() ? sanitizeAnchor(adapter.fingerprint()!) : undefined,
                })
                return
              }
              const locator = await deps.liveTree.locateCaret(adapter)
              trace("request", "caret-located", {
                found: Boolean(locator),
                nodeId: locator?.nodeId,
                mappingMode: locator?.mappingMode,
                targetDepth: locator?.targetDepth,
                matchedDepth: locator?.matchedDepth,
                elapsedMs: performance.now() - requestStartedAt,
              })
              if (!locator) throw new Error("Unable to map the caret into the live document tree")
              const [initialDisclosure, treeCaretDisclosure] = await Promise.all([
                deps.liveTree.getInitialDisclosure(),
                deps.liveTree.getCaretDisclosure(locator),
              ])
              const liveContext = adapter.readContext()
              if (!liveContext) throw new Error("Editor context became unavailable during tree disclosure")
              const caretDisclosure = {
                ...treeCaretDisclosure,
                caret: { before: liveContext.before, after: liveContext.after },
              }
              trace("request", "disclosure-ready", {
                initialNodeCount: initialDisclosure.nodes.length,
                ancestorCount: caretDisclosure.ancestors.length,
                siblingCount: caretDisclosure.precedingSiblings.length + caretDisclosure.followingSiblings.length,
                treeVersion: caretDisclosure.version,
                elapsedMs: performance.now() - requestStartedAt,
              })
              if (current.signal.aborted || adapter?.fingerprint() !== effect.anchor) {
                trace("request", "request-invalidated", {
                  stage: "after-disclosure",
                  reason: current.signal.aborted ? "aborted" : "anchor-changed",
                  actualAnchor: adapter?.fingerprint() ? sanitizeAnchor(adapter.fingerprint()!) : undefined,
                })
                return
              }
              documentContext = fromDisclosures(initialDisclosure, caretDisclosure)
            }
            const streamInput: CompletionStreamRequest = {
              ...input,
              sessionId,
              requestFamilyId: crypto.randomUUID(),
              diagnosticRequestId: activeTrace?.requestId ?? `${sessionId}:${effect.revision}`,
              pageContextVersion: documentContext.treeVersion,
              trieRevision: effect.revision,
              documentContext,
            }
            trace("request", "context-prepared", {
              treeId: documentContext.treeId,
              treeVersion: documentContext.treeVersion,
              activeNodeId: documentContext.activeNodeId,
              initialNodeCount: documentContext.initialDisclosure.nodes.length,
              ancestorCount: documentContext.caretDisclosure.ancestors.length,
              siblingCount: documentContext.caretDisclosure.precedingSiblings.length + documentContext.caretDisclosure.followingSiblings.length,
              semanticDigest: documentContext.semanticSignature.digest,
              elapsedMs: performance.now() - requestStartedAt,
            })
            trace("request", "transport-start", {
              treeVersion: documentContext.treeVersion,
              elapsedMs: performance.now() - requestStartedAt,
            })
            await deps.stream!(
              streamInput,
              {
                onEvent: envelope => {
                  if (current.signal.aborted || envelope.anchorFingerprint !== effect.anchor) return
                  const streamEvent = envelope.event as { type: string; candidateId?: string; sequence?: number; stage?: string }
                  trace("request", "stream-event", {
                    phase: envelope.phase,
                    eventType: streamEvent.type,
                    candidateId: streamEvent.candidateId,
                    sequence: streamEvent.sequence,
                    stage: streamEvent.stage,
                  })
                  if (envelope.event.type === "preparation-status") {
                    debug("latency", "preparation-stage", {
                      stage: envelope.event.stage,
                      elapsedMs: performance.now() - requestStartedAt,
                    })
                    dispatch({ type: "preparation-stage", stage: envelope.event.stage })
                    return
                  }
                  if (envelope.event.type === "preparation-error") {
                    debug("request", "preparation-failure", {
                      stage: envelope.event.stage,
                      message: envelope.event.message,
                      retryable: envelope.event.retryable,
                    })
                    failStream()
                    return
                  }
                  if (!previewLogged && envelope.event.type === "append") {
                    previewLogged = true
                    debug("latency", "first-preview", {
                      elapsedMs: performance.now() - requestStartedAt,
                    })
                  }
                  if (!terminalLogged && envelope.event.type === "terminal") {
                    terminalLogged = true
                    debug("latency", "first-terminal", {
                      elapsedMs: performance.now() - requestStartedAt,
                    })
                  }
                  if (envelope.event.type === "request-error") {
                    if (envelope.phase === "fast-seed") failStream()
                    else
                      debug("request", "expansion-failure", {
                        message: envelope.event.message,
                      })
                    return
                  }
                  if (!streamAssembler.apply(envelope.event, effect.revision)) return
                  dispatch({
                    type: "stream-candidates-updated",
                    candidates: streamAssembler.list(),
                  })
                },
              },
              current.signal,
            )
            if (!current.signal.aborted)
              trace("request", "stream-complete", {
                elapsedMs: performance.now() - requestStartedAt,
                ...summarizeCandidates(streamAssembler.list()),
              })
          })().catch(error => {
            const failure = error as Error
            trace("request", current.signal.aborted ? "controller-abort" : "stream-failed", {
              errorName: failure.name,
              message: failure.message,
              stack: failure.stack,
              elapsedMs: performance.now() - requestStartedAt,
              ...summarizeCandidates(streamAssembler.list()),
            })
            if (!current.signal.aborted && (error as { name?: string }).name !== "AbortError")
              failStream()
          })
          break
        }
        if (!deps.complete) throw new Error("Completion provider is unavailable")
        void deps
          .complete(input, current.signal)
          .then(response => {
            if (current.signal.aborted) return
            debug("request", "controller-success", {
              anchor: response.anchorFingerprint,
              revision: response.revision,
              candidateCount: response.candidates.length,
            })
            dispatch({
              type: "prediction-succeeded",
              anchor: response.anchorFingerprint,
              revision: response.revision,
              candidates: response.candidates,
            })
          })
          .catch(error => {
            debug("request", current.signal.aborted ? "controller-abort" : "controller-failure", {
              message: (error as Error).message,
            })
            if (!current.signal.aborted && (error as { name?: string }).name !== "AbortError")
              dispatch({ type: "prediction-failed" })
          })
        break
      }
      case "insert-text": {
        if (!adapter) return
        internalInsertion = true
        const result = adapter.insertText(effect.text)
        internalInsertion = false
        const anchor = adapter.fingerprint()
        debug("insertion", result.ok ? "attempt-succeeded" : "attempt-failed", {
          text: effect.text,
          anchor,
          adapter: adapter.id,
        })
        dispatch(
          result.ok && anchor && adapter.verifyInsertion(effect.text)
            ? { type: "insertion-succeeded", anchor }
            : { type: "insertion-failed" },
        )
        lastContext = adapter.readContext()
        break
      }
      case "render-popup": {
        trace("popup", "popup-render", {
          cause: effectCause,
          candidateCount: effect.candidates.length,
          highlightedEdgeId: effect.highlightedEdgeId,
        })
        const caret = adapter?.getCaretRect()
        if (caret) deps.popup.show(effect.candidates, effect.highlightedEdgeId, caret)
        else {
          trace("popup", "popup-close", { cause: effectCause, reason: "caret-rect-unavailable" })
          deps.popup.close()
        }
        break
      }
      case "render-loading": {
        trace("popup", "popup-loading", { cause: effectCause, stage: effect.stage })
        const caret = adapter?.getCaretRect()
        if (caret) deps.popup.showLoading(caret, copyForStage(effect.stage))
        else {
          trace("popup", "popup-close", { cause: effectCause, reason: "caret-rect-unavailable" })
          deps.popup.close()
        }
        break
      }
      case "close-popup":
        trace("popup", "popup-close", { cause: effectCause })
        deps.popup.close()
        break
    }
  }

  const dispatch = (event: CompletionEvent) => {
    const previous = state
    effectCause = event.type
    effectRequestId = activeTrace?.requestId
    debug("session", "event", event as unknown as Record<string, unknown>)
    const result = reduceCompletion(state, event)
    state = result.state
    const pendingRequest = result.effects.find((effect): effect is Extract<CompletionEffect, { type: "request-prediction" }> =>
      effect.type === "request-prediction")
    if (pendingRequest) {
      abortActiveRequest("superseded")
      activeTrace = {
        requestId: createRequestTraceId(sessionId, pendingRequest.revision, ++requestOrdinal),
        revision: pendingRequest.revision,
        startedAt: performance.now(),
      }
      effectRequestId = activeTrace.requestId
    }
    debug("session", "state-transition", {
      event: event.type,
      previousPhase: previous.phase,
      phase: state.phase,
      previousRevision: previous.revision,
      revision: state.revision,
      committedText: state.committedText,
    })
    result.effects.forEach(apply)
    effectRequestId = undefined
    return result.effects.length > 0
  }

  const sameCaretContext = (left: EditorContext, right: EditorContext) =>
    left.before === right.before && left.after === right.after

  const captureInputBaseline = () => {
    const context = adapter?.readContext()
    if (!context) return
    return {
      context,
      collapsed: adapter?.isSelectionCollapsed?.() === true,
    }
  }

  const rememberPendingInput = () => {
    const baseline = captureInputBaseline()
    pendingInput = baseline
    if (!baseline) return
    // `beforeinput` can be canceled by a listener registered after ours. If no
    // matching `input` arrives in this turn, release the stale baseline so
    // later caret movement is observed normally.
    setTimeout(() => {
      if (pendingInput === baseline) pendingInput = undefined
    }, 0)
  }

  const handleExternalInput = (change: InputEditorChange, baseline = pendingInput) => {
    if (!adapter || change.isComposing) return
    const nextContext = adapter.readContext()
    const anchor = adapter.fingerprint()
    pendingInput = undefined
    if (!nextContext || !anchor) {
      dispatch({ type: "external-input-mismatched", anchor })
      lastContext = nextContext
      return
    }
    if (lastContext && sameCaretContext(lastContext, nextContext)) return
    const inserted = baseline
      ? derivePureInsertion(baseline.context, nextContext, change, baseline.collapsed)
      : undefined
    debug("input", inserted ? "external-input-matched" : "external-input-mismatched", {
      inputType: change.inputType,
      data: change.data,
      inserted,
      anchor,
      collapsed: baseline?.collapsed,
    })
    if (inserted) streamAssembler.pruneByConsumedText(inserted)
    dispatch(
      inserted
        ? { type: "external-input-matched", text: inserted, anchor }
        : { type: "external-input-mismatched", anchor },
    )
    if (inserted && streamAssembler.list().length)
      dispatch({ type: "stream-candidates-updated", candidates: streamAssembler.list() })
    lastContext = nextContext
  }

  const observeAdapter = (next: EditorAdapter) => {
    const nextBinding = next.binding?.()
    if (adapter !== next || observedBinding !== nextBinding) {
      stopObserving?.()
      pendingInput = undefined
      compositionBaseline = undefined
      lastContext = undefined
      adapter = next
      observedBinding = nextBinding
      stopObserving = adapter.observe(change => {
        if (internalInsertion) return
        if (change.type === "before-input") {
          if (!change.isComposing && !change.defaultPrevented) rememberPendingInput()
        } else if (change.type === "composition-start") {
          compositionBaseline = captureInputBaseline()
          pendingInput = undefined
          dispatch({ type: "composition-started" })
        } else if (change.type === "composition-end") {
          dispatch({ type: "composition-ended" })
          const baseline = compositionBaseline
          compositionBaseline = undefined
          handleExternalInput(
            { type: "input", inputType: "insertCompositionText", data: null },
            baseline,
          )
        } else if (change.type === "blur") {
          pendingInput = undefined
          compositionBaseline = undefined
          lastContext = undefined
          dispatch({ type: "deactivated" })
        } else if (change.type === "input") handleExternalInput(change)
        else if (!pendingInput && !compositionBaseline) checkAnchor()
      })
    }
  }

  const checkAnchor = () => {
    const target = getActiveTarget()
    const next = resolveEditorAdapter(target, deps.adapters)
    if (!next) {
      if (adapter) {
        stopObserving?.()
        stopObserving = undefined
        adapter = undefined
        observedBinding = undefined
        lastContext = undefined
        pendingInput = undefined
        compositionBaseline = undefined
        dispatch({ type: "deactivated" })
      }
      return
    }
    observeAdapter(next)
    const anchor = next.fingerprint()
    const changed = Boolean(anchor && anchor !== state.anchor)
    if (anchor && changed) dispatch({ type: "anchor-changed", anchor })
    if (anchor) debug("anchor", "checked", { anchor, adapter: next.id, changed })
    lastContext = next.readContext()
  }

  const onFocus = () => checkAnchor()
  const onSelection = () => {
    if (!internalInsertion && !pendingInput && !compositionBaseline) checkAnchor()
  }
  const onVisibility = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden")
      dispatch({ type: "deactivated" })
  }
  const onKeyDown = (event: {
    key: string
    defaultPrevented?: boolean
    preventDefault(): void
  }) => {
    if (event.defaultPrevented || state.composing || state.phase !== "showing") return
    let handled = false
    if (event.key === "1" || event.key === "2" || event.key === "3")
      handled = dispatch({ type: "digit-pressed", digit: Number(event.key) as 1 | 2 | 3 })
    else if (event.key === "ArrowDown") handled = dispatch({ type: "move-highlight", direction: 1 })
    else if (event.key === "ArrowUp") handled = dispatch({ type: "move-highlight", direction: -1 })
    else if (event.key === "Enter") handled = dispatch({ type: "confirm-highlighted" })
    else if (event.key === "Escape") handled = dispatch({ type: "escape-pressed" })
    if (handled) event.preventDefault()
  }

  return {
    select(edgeId: string) {
      dispatch({ type: "pointer-selected", edgeId })
    },
    start() {
      if (started) return
      started = true
      eventSource.addEventListener("focusin", onFocus)
      eventSource.addEventListener("selectionchange", onSelection)
      eventSource.addEventListener("visibilitychange", onVisibility)
      eventSource.addEventListener("keydown", onKeyDown)
      checkAnchor()
    },
    destroy() {
      if (!started) return
      started = false
      eventSource.removeEventListener("focusin", onFocus)
      eventSource.removeEventListener("selectionchange", onSelection)
      eventSource.removeEventListener("visibilitychange", onVisibility)
      eventSource.removeEventListener("keydown", onKeyDown)
      stopObserving?.()
      stopObserving = undefined
      adapter = undefined
      observedBinding = undefined
      lastContext = undefined
      pendingInput = undefined
      compositionBaseline = undefined
      dispatch({ type: "deactivated" })
      deps.popup.destroy()
    },
  }
}
