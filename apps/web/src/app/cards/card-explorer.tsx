"use client"

import { useEffect, useMemo, useState } from "react"
import { Icon } from "../semantic-icon"

type Card = {
  id: string
  createdAt?: string
  title: string
  summary: string
  keyPoints: string[]
  tags: string[]
  favorite: boolean
  preference: "like" | "dislike" | null
  versions: Array<{ id: string; changeReason: string; createdAt: string }>
  sources: Array<{ skillId: string; skillVersionId: string; name: string; domain: string }>
}
type Filter = "all" | "favorites" | "liked" | "disliked"
type CardSnapshot = {
  queue: { total: number; pending: number; processing: number; retryWait: number }
  currentSkill: { id: string; name: string } | null
}

export function filterCards<T extends Pick<Card, "favorite" | "preference">>(
  cards: T[],
  filter: Filter,
) {
  if (filter === "favorites") return cards.filter(card => card.favorite)
  if (filter === "liked") return cards.filter(card => card.preference === "like")
  if (filter === "disliked") return cards.filter(card => card.preference === "dislike")
  return cards
}

export function toggleExpanded(current: Set<string>, id: string) {
  const next = new Set(current)
  next.has(id) ? next.delete(id) : next.add(id)
  return next
}

type TimelineCard = {
  id: string
  createdAt?: string
  versions: Array<{ createdAt: string }>
}

function validTimestamp(value?: string) {
  if (!value) return undefined
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? timestamp : undefined
}

export function latestCardUpdate(card: Omit<TimelineCard, "id">) {
  const versionTimes = card.versions
    .map(version => validTimestamp(version.createdAt))
    .filter((value): value is number => value !== undefined)
  return versionTimes.length ? Math.max(...versionTimes) : validTimestamp(card.createdAt)
}

function localDayKey(timestamp: number) {
  const date = new Date(timestamp)
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

export function groupCardsByUpdate<T extends TimelineCard>(cards: T[], now = Date.now()) {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
  })
  const groups = new Map<string, { key: string; label: string; timestamp?: number; cards: T[] }>()
  const sorted = [...cards].sort(
    (left, right) =>
      (latestCardUpdate(right) ?? Number.NEGATIVE_INFINITY) -
      (latestCardUpdate(left) ?? Number.NEGATIVE_INFINITY),
  )
  for (const card of sorted) {
    const timestamp = latestCardUpdate(card)
    const key = timestamp === undefined ? "unknown" : localDayKey(timestamp)
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        label:
          timestamp === undefined
            ? "未知时间"
            : key === localDayKey(today.getTime())
              ? "今天"
              : key === localDayKey(yesterday.getTime())
                ? "昨天"
                : dateFormatter.format(timestamp),
        timestamp,
        cards: [],
      })
    }
    groups.get(key)!.cards.push(card)
  }
  return [...groups.values()]
}

export function CardExplorer({ initialCards }: { initialCards: Card[] }) {
  const [cards, setCards] = useState(initialCards)
  const [filter, setFilter] = useState<Filter>("all")
  const [expanded, setExpanded] = useState(new Set<string>())
  const [snapshot, setSnapshot] = useState<CardSnapshot | null>(null)
  const [error, setError] = useState("")

  async function refresh() {
    const response = await fetch("/api/cards")
    const body = await response.json()
    if (!response.ok) throw new Error(body.error ?? "读取知识卡片失败")
    setCards(body.cards)
  }

  useEffect(() => {
    const source = new EventSource("/api/knowledge-cards/events")
    source.addEventListener("snapshot", event => {
      setSnapshot(JSON.parse((event as MessageEvent).data))
      void refresh().catch(cause => setError(cause instanceof Error ? cause.message : "刷新失败"))
    })
    source.onerror = () => setError("实时连接暂时中断，正在自动重连")
    return () => source.close()
  }, [])

  async function feedback(
    card: Card,
    patch: { favorite?: boolean; preference?: Card["preference"] },
  ) {
    setError("")
    const response = await fetch(`/api/cards/${card.id}/feedback`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    })
    const body = await response.json()
    if (!response.ok) return setError(body.error ?? "保存反馈失败")
    setCards(current =>
      current.map(item => (item.id === card.id ? { ...item, ...body.card } : item)),
    )
  }

  const visible = useMemo(() => filterCards(cards, filter), [cards, filter])
  const timeline = useMemo(() => groupCardsByUpdate(visible), [visible])
  return (
    <>
      <div className="card-toolbar">
        <div className="card-filters">
          {(["all", "favorites", "liked", "disliked"] as Filter[]).map(value => (
            <button
              className={filter === value ? "active" : ""}
              onClick={() => setFilter(value)}
              key={value}
            >
              {{ all: "全部", favorites: "已收藏", liked: "点赞", disliked: "点踩" }[value]}
            </button>
          ))}
        </div>
        {snapshot && (
          <small className="card-queue-status">
            {snapshot.queue.total
              ? `待处理 ${snapshot.queue.pending} · 处理中 ${snapshot.queue.processing} · 重试 ${snapshot.queue.retryWait}${snapshot.currentSkill ? ` · ${snapshot.currentSkill.name}` : ""}`
              : "知识卡片已同步"}
          </small>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {visible.length ? (
        <div className="knowledge-timeline">
          {timeline.map(group => (
            <section className="timeline-group" key={group.key}>
              <header className="timeline-group-label">
                <time
                  dateTime={group.timestamp ? new Date(group.timestamp).toISOString() : undefined}
                >
                  {group.label}
                </time>
              </header>
              <div className="timeline-group-node">
                <div className="knowledge-masonry">
                  {group.cards.map(card => (
                    <article className="knowledge-card" key={card.id}>
                      <header>
                        <h2>{card.title}</h2>
                        {card.favorite && <span className="favorite-label">已收藏</span>}
                      </header>
                      <p className="card-summary">{card.summary}</p>
                      {!!card.keyPoints.length && (
                        <section className="card-points">
                          <h3>关键要点</h3>
                          <ul>
                            {card.keyPoints.map(point => (
                              <li key={point}>{point}</li>
                            ))}
                          </ul>
                        </section>
                      )}
                      <div className="card-feedback">
                        <button
                          className={`icon-only ${card.preference === "like" ? "active" : ""}`}
                          aria-label={card.preference === "like" ? "取消点赞" : "点赞"}
                          title={card.preference === "like" ? "取消点赞" : "点赞"}
                          aria-pressed={card.preference === "like"}
                          onClick={() =>
                            feedback(card, {
                              preference: card.preference === "like" ? null : "like",
                            })
                          }
                        >
                          <Icon name="like" />
                        </button>
                        <button
                          className={`icon-only ${card.preference === "dislike" ? "active danger" : ""}`}
                          aria-label={card.preference === "dislike" ? "取消点踩" : "点踩"}
                          title={card.preference === "dislike" ? "取消点踩" : "点踩"}
                          aria-pressed={card.preference === "dislike"}
                          onClick={() =>
                            feedback(card, {
                              preference: card.preference === "dislike" ? null : "dislike",
                            })
                          }
                        >
                          <Icon name="dislike" />
                        </button>
                        <button
                          className={`icon-only ${card.favorite ? "active" : ""}`}
                          aria-label={card.favorite ? "取消收藏" : "收藏"}
                          title={card.favorite ? "取消收藏" : "收藏"}
                          aria-pressed={card.favorite}
                          onClick={() => feedback(card, { favorite: !card.favorite })}
                        >
                          <Icon name="favorite" />
                        </button>
                        <button
                          onClick={() => setExpanded(current => toggleExpanded(current, card.id))}
                        >
                          {expanded.has(card.id) ? "收起详情" : "版本与来源"}
                        </button>
                      </div>
                      {expanded.has(card.id) && (
                        <section className="card-history">
                          <h3>来源 Skills</h3>
                          {card.sources.length ? (
                            <ul>
                              {card.sources.map(source => (
                                <li key={`${source.skillId}:${source.skillVersionId}`}>
                                  <a
                                    href={`/knowledge-skills?domain=${encodeURIComponent(source.domain)}&skill=${encodeURIComponent(source.skillId)}`}
                                  >
                                    {source.name}
                                  </a>
                                  <small>{source.domain}</small>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p>旧卡片尚未建立 Skill 来源。</p>
                          )}
                          <h3>版本历史</h3>
                          <ol>
                            {[...card.versions].reverse().map(version => (
                              <li key={version.id}>
                                <span>{version.changeReason}</span>
                                <time>{new Date(version.createdAt).toLocaleString()}</time>
                              </li>
                            ))}
                          </ol>
                        </section>
                      )}
                      <footer>
                        <div className="card-tags">
                          {card.tags.map(tag => (
                            <span key={tag}>{tag}</span>
                          ))}
                        </div>
                      </footer>
                    </article>
                  ))}
                </div>
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <strong>没有匹配的知识卡片</strong>
          <p>等待知识 Skill 变更，或切换筛选条件。</p>
        </div>
      )}
    </>
  )
}
