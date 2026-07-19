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
  embedMany(values: string[]): Promise<number[][]>
  reconcile(prompt: string): Promise<CardReconciliationResult>
}

export function createCardWorker(deps: {
  db: DistillDatabase
  model: CardWorkerModel
  embeddingModel: string
  now?: () => number
  leaseMs?: number
  retryBaseMs?: number
  retryMaxMs?: number
}) {
  const now = deps.now ?? Date.now
  const leaseMs = deps.leaseMs ?? 60_000
  const retryBaseMs = deps.retryBaseMs ?? 1_000
  const retryMaxMs = deps.retryMaxMs ?? 60_000
  let flight: Promise<void> | undefined
  let stopped = false

  async function runOne() {
    const lease = deps.db.leaseKnowledgeSkillChange(now(), leaseMs)
    if (!lease) return false
    try {
      if (lease.operation === "delete") {
        deps.db.commitDeletedSkillLease(lease)
        return true
      }
      const skill = deps.db.getDomainSkillById(lease.skillId)
      if (!skill || !lease.targetVersionId || skill.currentVersionId !== lease.targetVersionId)
        throw new Error("Queued Skill target is not the current persisted version")
      const version = deps.db.getDomainSkillVersion(skill.id, lease.targetVersionId)
      if (!version) throw new Error("Queued Skill version is not persisted")
      const chunks = chunkKnowledgeSkill(version)
      const vectors = await deps.model.embedMany(chunks.map(chunk => chunk.text))
      deps.db.knowledgeRetriever.indexSkill(version, { model: deps.embeddingModel, vectors })
      const similarCards = vectors[0]
        ? deps.db.knowledgeRetriever.findSimilarCards(vectors[0], {
            model: deps.embeddingModel,
            ...deps.db.getCardSettings(),
          })
        : []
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
          }),
        ),
      )
      const changed = result.decisions.filter(
        decision => decision.operation === "create" || decision.operation === "revise",
      )
      const cardVectors = await deps.model.embedMany(
        changed.map(decision =>
          [
            decision.card.title,
            decision.card.summary,
            ...decision.card.keyPoints,
            ...decision.card.tags,
          ].join("\n"),
        ),
      )
      const mutations: CardWorkerMutation[] = []
      let vectorIndex = 0
      for (const decision of result.decisions) {
        if (decision.operation === "unchanged") continue
        if (decision.operation === "archive")
          mutations.push({ operation: "archive", cardId: decision.cardId })
        else {
          const vector = cardVectors[vectorIndex++]
          if (!vector) throw new Error("Card embedding result count mismatch")
          mutations.push({
            operation: decision.operation,
            ...(decision.operation === "revise" ? { cardId: decision.cardId } : {}),
            card: decision.card,
            changeReason: decision.changeReason,
            sources: decision.supportingSkills,
            embedding: { model: deps.embeddingModel, vector },
          } as CardWorkerMutation)
        }
      }
      deps.db.commitCardWorkerLease(lease, mutations)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const exponent = Math.max(0, lease.attempts - 1)
      const delay = Math.min(retryMaxMs, retryBaseMs * 2 ** Math.min(exponent, 30))
      deps.db.retryKnowledgeSkillChange(
        lease.skillId,
        lease.generation,
        lease.leaseToken,
        message,
        now() + delay,
      )
    }
    return true
  }

  function wake() {
    if (stopped || flight) return
    flight = (async () => {
      while (await runOne()) {}
    })().finally(() => {
      flight = undefined
    })
  }
  async function stop() {
    stopped = true
    await flight
  }
  return { wake, runOne, stop }
}
