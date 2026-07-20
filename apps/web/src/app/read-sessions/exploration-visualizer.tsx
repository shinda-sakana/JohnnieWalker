"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  buildExplorationReplay,
  explorationStateAt,
  type ExplorationNode,
  type VisibleExplorationNode,
} from "./exploration-tree"
import type { TimelineEvent } from "./timeline"

export function nextReplayStep(
  previousStep: number,
  previousTotal: number,
  nextTotal: number,
  sessionChanged: boolean,
) {
  if (sessionChanged || previousStep >= previousTotal) return nextTotal
  return Math.max(0, Math.min(previousStep, nextTotal))
}

function nodeTitle(node: VisibleExplorationNode) {
  return node.label || node.role || node.tag || node.id
}

function ExplorationBranch({
  node,
  childrenByParent,
  activeId,
  onSelect,
}: {
  node: VisibleExplorationNode
  childrenByParent: Map<string | undefined, VisibleExplorationNode[]>
  activeId?: string
  onSelect: (id: string) => void
}) {
  const children = childrenByParent.get(node.id) ?? []
  return (
    <div className="exploration-branch">
      <button
        type="button"
        className={`exploration-node${node.current ? " current" : ""}${activeId === node.id ? " selected" : ""}`}
        onClick={() => onSelect(node.id)}
      >
        <span className="exploration-node-type">
          {node.role ?? node.tag}
          {node.visits > 1 && <b>×{node.visits}</b>}
        </span>
        <strong>{nodeTitle(node)}</strong>
        {node.summary && <small>{node.summary}</small>}
        <span className="exploration-node-badges">
          {node.read && <i className="read">已读取</i>}
          {node.searchHit && <i className="search">搜索命中</i>}
          {node.evidence && <i className="evidence">最终证据</i>}
        </span>
      </button>
      {!!children.length && (
        <div className="exploration-children">
          {children.map(child => (
            <ExplorationBranch
              node={child}
              childrenByParent={childrenByParent}
              activeId={activeId}
              onSelect={onSelect}
              key={child.id}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function ExplorationVisualizer({
  nodes,
  events,
  sessionId,
}: {
  nodes: ExplorationNode[]
  events: TimelineEvent[]
  sessionId: string
}) {
  const replay = useMemo(() => buildExplorationReplay(nodes, events), [nodes, events])
  const [step, setStep] = useState(replay.steps.length)
  const [selected, setSelected] = useState("")
  const previousTotal = useRef(replay.steps.length)
  const previousSession = useRef(sessionId)

  useEffect(() => {
    const changed = previousSession.current !== sessionId
    setStep(current => nextReplayStep(current, previousTotal.current, replay.steps.length, changed))
    previousTotal.current = replay.steps.length
    previousSession.current = sessionId
  }, [replay.steps.length, sessionId])

  const state = explorationStateAt(replay, step)
  const childrenByParent = new Map<string | undefined, VisibleExplorationNode[]>()
  for (const node of state.nodes) {
    const siblings = childrenByParent.get(node.parentId) ?? []
    siblings.push(node)
    childrenByParent.set(node.parentId, siblings)
  }
  const roots = childrenByParent.get(undefined) ?? []
  const selectedNode = state.nodes.find(node => node.id === selected)
  const activeNode = selectedNode ?? state.nodes.find(node => node.current) ?? state.nodes[0]

  return (
    <div className="exploration-visualizer">
      <header className="exploration-progress">
        <div className="exploration-progress-meta">
          <span>
            探索步骤 <strong>{state.step}</strong> / {state.total}
          </span>
          <small>
            {state.currentEvent?.type ?? (state.step === 0 ? "文档根节点" : "探索完成")}
          </small>
        </div>
        <input
          aria-label="文档探索回放步骤"
          type="range"
          min="0"
          max={state.total}
          step="1"
          value={state.step}
          onChange={event => setStep(Number(event.target.value))}
          disabled={state.total === 0}
        />
        <div className="exploration-scale" aria-hidden="true">
          <span>开始</span>
          <span>完成</span>
        </div>
      </header>

      {state.nodes.length ? (
        <div className="exploration-canvas">
          <div className="exploration-tree">
            {roots.map(root => (
              <ExplorationBranch
                node={root}
                childrenByParent={childrenByParent}
                activeId={activeNode?.id}
                onSelect={setSelected}
                key={root.id}
              />
            ))}
          </div>
        </div>
      ) : (
        <div className="empty-state">当前会话没有可以回放的文档探索记录。</div>
      )}

      {activeNode && (
        <aside className="exploration-inspector">
          <div>
            <small>当前节点</small>
            <strong>{nodeTitle(activeNode)}</strong>
          </div>
          <dl>
            <div>
              <dt>节点 ID</dt>
              <dd>{activeNode.id}</dd>
            </div>
            <div>
              <dt>首次出现</dt>
              <dd>第 {activeNode.firstStep} 步</dd>
            </div>
            <div>
              <dt>访问次数</dt>
              <dd>{activeNode.visits}</dd>
            </div>
            <div>
              <dt>子节点</dt>
              <dd>{activeNode.childCount}</dd>
            </div>
          </dl>
        </aside>
      )}
    </div>
  )
}
