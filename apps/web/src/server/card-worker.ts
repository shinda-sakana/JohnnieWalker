import {
  chunkKnowledgeSkill,
  type CardWorkerMutation,
  type DistillDatabase,
} from "@browser-distill/db"
import {
  buildCardReconciliationPrompt,
  cardReconciliationResultSchema,
  type CardReconciliationResult,
} from "@browser-distill/shared"

export type CardWorkerModel = {
  embedMany?(values: string[]): Promise<number[][]>
  retrievalTerms?(text: string): Promise<string[]>
  reconcile(prompt: string): Promise<CardReconciliationResult>
}

export function createCardWorker(deps: {
  db: DistillDatabase
  model: CardWorkerModel
  embeddingModel?: string
  now?: () => number
  leaseMs?: number
  retryBaseMs?: number
  retryMaxMs?: number
  scheduleRetry?: (callback: () => void, delay: number) => unknown
  clearRetry?: (handle: unknown) => void
  onPublished?: () => void
}) {
  const now = deps.now ?? Date.now
  const leaseMs = deps.leaseMs ?? 60_000
  const retryBaseMs = deps.retryBaseMs ?? 1_000
  const retryMaxMs = deps.retryMaxMs ?? 60_000
  const scheduleRetry =
    deps.scheduleRetry ??
    ((callback: () => void, delay: number) => {
      const timer = setTimeout(callback, delay)
      timer.unref()
      return timer
    })
  const clearRetry = deps.clearRetry ?? (handle => clearTimeout(handle as NodeJS.Timeout))
  const validateDuration = (name: string, value: number) => {
    if (
      !Number.isFinite(value) ||
      !Number.isSafeInteger(value) ||
      value <= 0 ||
      value > 2_147_483_647
    )
      throw new Error(`${name} must be a positive safe duration`)
  }
  validateDuration("leaseMs", leaseMs)
  validateDuration("retryBaseMs", retryBaseMs)
  validateDuration("retryMaxMs", retryMaxMs)
  if (retryMaxMs < retryBaseMs) throw new Error("retryMaxMs must be at least retryBaseMs")
  let flight: Promise<void> | undefined
  let stopped = false
  let wakeRequested = false
  let retryHandle: unknown
  const clearScheduledRetry = () => {
    if (retryHandle === undefined) return
    clearRetry(retryHandle)
    retryHandle = undefined
  }
  const scheduleNextRetry = () => {
    clearScheduledRetry()
    if (stopped) return
    const next = deps.db.nextKnowledgeSkillAttemptAt()
    if (next === undefined) return
    retryHandle = scheduleRetry(
      () => {
        retryHandle = undefined
        wake()
      },
      Math.max(0, next - safeClock()),
    )
  }
  const safeClock = (reserve = 0) => {
    const value = now()
    if (!Number.isFinite(value)) return 0
    return Math.max(0, Math.min(Number.MAX_SAFE_INTEGER - reserve, Math.trunc(value)))
  }

  async function runOne() {
    const lease = deps.db.leaseKnowledgeSkillChange(safeClock(leaseMs), leaseMs)
    if (!lease) return false
    let persisted = false
    try {
      if (lease.operation === "delete") {
        if (!deps.db.commitDeletedSkillLease(lease))
          throw new Error("Delete lease was superseded before commit")
        deps.onPublished?.()
        return true
      }
      const skill = deps.db.getDomainSkillById(lease.skillId)
      if (!skill || !lease.targetVersionId || skill.currentVersionId !== lease.targetVersionId)
        throw new Error("Queued Skill target is not the current persisted version")
      const version = deps.db.getDomainSkillVersion(skill.id, lease.targetVersionId)
      if (!version) throw new Error("Queued Skill version is not persisted")
      const chunks = chunkKnowledgeSkill(version)
      const settings = deps.db.getCardSettings()
      const merged = new Map<
        string,
        ReturnType<typeof deps.db.knowledgeRetriever.findSimilarCards>[number]
      >()
      const relatedChunks = new Map<
        string,
        ReturnType<typeof deps.db.knowledgeRetriever.findSimilarKnowledge>[number]
      >()
      const useEmbeddings = Boolean(deps.embeddingModel && deps.model.embedMany)
      if (useEmbeddings) {
        const vectors = await deps.model.embedMany!(chunks.map(chunk => chunk.text))
        deps.db.knowledgeRetriever.indexSkill(version, {
          model: deps.embeddingModel!,
          vectors,
        })
        for (const vector of vectors) {
          const matches = deps.db.knowledgeRetriever.findSimilarCards(vector, {
            model: deps.embeddingModel,
            threshold: settings.similarityThreshold,
            topK: settings.topK,
          })
          for (const match of matches) {
            const current = merged.get(match.cardId)
            if (!current || match.distance < current.distance) merged.set(match.cardId, match)
          }
          for (const match of deps.db.knowledgeRetriever.findSimilarKnowledge(vector, {
            model: deps.embeddingModel,
            threshold: settings.similarityThreshold,
            topK: settings.topK,
            excludeSkillId: skill.id,
          })) {
            const current = relatedChunks.get(match.chunkId)
            if (!current || match.distance < current.distance)
              relatedChunks.set(match.chunkId, match)
          }
        }
      } else {
        if (!deps.model.retrievalTerms)
          throw new Error("The configured model does not support keyword retrieval")
        const terms = await deps.model.retrievalTerms(chunks.map(chunk => chunk.text).join("\n\n"))
        for (const match of deps.db.findCardsByKeywords(terms, { topK: settings.topK }))
          merged.set(match.cardId, match)
        for (const match of deps.db.findKnowledgeByKeywords(terms, {
          topK: settings.topK,
          excludeSkillId: skill.id,
        }))
          relatedChunks.set(match.chunkId, match)
      }
      const similarCards = [...merged.values()]
        .sort(
          (left, right) =>
            left.distance - right.distance || left.cardId.localeCompare(right.cardId),
        )
        .slice(0, settings.topK)
        .map(card => ({ ...card, existingSources: deps.db.listCardSources(card.cardId) }))
      const result = cardReconciliationResultSchema.parse(
        await deps.model.reconcile(
          buildCardReconciliationPrompt({
            skill: {
              id: skill.id,
              versionId: version.id,
              domain: skill.domain,
              name: skill.name,
              files: version.files,
            },
            preferences: deps.db.activeSkills(),
            similarCards: [...similarCards],
            relatedKnowledge: [...relatedChunks.values()]
              .sort((left, right) => left.distance - right.distance)
              .slice(0, settings.topK)
              .map(item => ({
                skillId: item.skillId,
                skillVersionId: item.versionId,
                path: item.path,
                text: item.text,
                distance: item.distance,
              })),
          }),
        ),
      )
      const changed = result.decisions.filter(
        decision => decision.operation === "create" || decision.operation === "revise",
      )
      const cardVectors =
        useEmbeddings && changed.length
          ? await deps.model.embedMany!(
              changed.map(decision =>
                [
                  decision.card.title,
                  decision.card.summary,
                  ...decision.card.keyPoints,
                  ...decision.card.tags,
                ].join("\n"),
              ),
            )
          : []
      const mutations: CardWorkerMutation[] = []
      const candidateIds = new Set(similarCards.map(card => card.cardId))
      const candidateVersions = new Map(similarCards.map(card => [card.cardId, card.versionId]))
      let vectorIndex = 0
      const sourceKey = (source: { skillId: string; skillVersionId: string }) =>
        `${source.skillId}\0${source.skillVersionId}`
      const validSources = (
        actual: Array<{ skillId: string; skillVersionId: string }>,
        required: Array<{ skillId: string; skillVersionId: string }>,
        allowed: Array<{ skillId: string; skillVersionId: string }>,
      ) => {
        const actualSet = new Set(actual.map(sourceKey)),
          requiredSet = new Set(required.map(sourceKey)),
          allowedSet = new Set(allowed.map(sourceKey))
        return (
          actualSet.size === actual.length &&
          [...requiredSet].every(value => actualSet.has(value)) &&
          [...actualSet].every(value => allowedSet.has(value))
        )
      }
      const retrievedSources = [...relatedChunks.values()].map(item => ({
        skillId: item.skillId,
        skillVersionId: item.versionId,
      }))
      for (const decision of result.decisions) {
        if (decision.operation === "unchanged") continue
        if (
          (decision.operation === "revise" || decision.operation === "archive") &&
          !candidateIds.has(decision.cardId)
        )
          throw new Error("Card decision target was not supplied as a candidate")
        const candidate =
          decision.operation === "revise" || decision.operation === "archive"
            ? similarCards.find(card => card.cardId === decision.cardId)!
            : undefined
        if (
          decision.operation === "archive" &&
          candidate!.existingSources.some(source => source.skillId !== skill.id)
        )
          throw new Error("Archive is invalid while non-trigger Skill support remains")
        if (decision.operation === "archive")
          mutations.push({
            operation: "archive",
            cardId: decision.cardId,
            expectedVersionId: candidateVersions.get(decision.cardId)!,
            triggerSkillId: skill.id,
          })
        else {
          const expectedSources =
            decision.operation === "create"
              ? [{ skillId: skill.id, skillVersionId: version.id }]
              : [
                  ...candidate!.existingSources.filter(source => source.skillId !== skill.id),
                  { skillId: skill.id, skillVersionId: version.id },
                ]
          if (
            !validSources(decision.supportingSkills, expectedSources, [
              ...expectedSources,
              ...retrievedSources,
            ])
          )
            throw new Error(
              decision.operation === "create"
                ? "Create supportingSkills must equal the triggering Skill version"
                : "Revision supportingSkills must preserve existing support and cite only the triggering or retrieved Skill versions",
            )
          const vector = useEmbeddings ? cardVectors[vectorIndex++] : undefined
          if (useEmbeddings && !vector) throw new Error("Card embedding result count mismatch")
          mutations.push({
            operation: decision.operation,
            ...(decision.operation === "revise" ? { cardId: decision.cardId } : {}),
            ...(decision.operation === "revise"
              ? { expectedVersionId: candidateVersions.get(decision.cardId)! }
              : {}),
            card: decision.card,
            changeReason: decision.changeReason,
            sources: decision.supportingSkills,
            ...(vector ? { embedding: { model: deps.embeddingModel!, vector } } : {}),
          } as CardWorkerMutation)
        }
      }
      deps.db.commitCardWorkerLease(lease, mutations)
      persisted = true
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const exponent = Math.max(0, Math.min(30, lease.attempts - 1))
      const delay = Math.min(retryMaxMs, retryBaseMs * 2 ** Math.min(exponent, 30))
      const safeNow = safeClock()
      const nextAttemptAt = Math.min(Number.MAX_SAFE_INTEGER, safeNow + delay)
      persisted = deps.db.retryKnowledgeSkillChange(
        lease.skillId,
        lease.generation,
        lease.leaseToken,
        message,
        nextAttemptAt,
      )
    }
    if (persisted) deps.onPublished?.()
    return true
  }

  function wake() {
    if (stopped) return
    clearScheduledRetry()
    wakeRequested = true
    if (flight) return
    flight = (async () => {
      do {
        wakeRequested = false
        while (await runOne()) {}
      } while (wakeRequested)
    })().finally(() => {
      flight = undefined
      if (wakeRequested && !stopped) wake()
      else scheduleNextRetry()
    })
  }
  async function stop() {
    stopped = true
    clearScheduledRetry()
    await flight
  }
  return { wake, runOne, stop }
}
