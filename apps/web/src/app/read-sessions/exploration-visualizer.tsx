"use client"

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Node,
  type NodeProps,
} from "@xyflow/react"
import { layoutExplorationFlow } from "./exploration-flow-layout"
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

const attributeValue = (value: string) => value.replaceAll('"', "&quot;")

export function domNodeLabel(node: ExplorationNode) {
  const attributes = [
    node.role ? `role="${attributeValue(node.role)}"` : "",
    node.label ? `aria-label="${attributeValue(node.label)}"` : "",
  ].filter(Boolean)
  return `<${node.tag}${attributes.length ? ` ${attributes.join(" ")}` : ""}>`
}

type DomFlowNode = Node<{ node: VisibleExplorationNode; compact: boolean }, "domNode">

const DomFlowNode = memo(function DomFlowNode({ data, selected }: NodeProps<DomFlowNode>) {
  const { node, compact } = data
  return (
    <div
      className={`flow-dom-node${node.current ? " current" : ""}${selected ? " selected" : ""}${compact ? " compact" : ""}`}
      title={domNodeLabel(node)}
    >
      <Handle type="target" position={Position.Left} />
      <code>
        <span>&lt;</span>
        <strong>{node.tag}</strong>
        {!compact && node.label && <em> {node.label}</em>}
        <span>&gt;</span>
      </code>
      {!compact && node.summary && <small>{node.summary}</small>}
      <span className="flow-node-state" aria-hidden="true">
        {node.evidence ? "●" : node.searchHit ? "◆" : node.read ? "•" : ""}
      </span>
      <Handle type="source" position={Position.Right} />
    </div>
  )
})

const nodeTypes = { domNode: DomFlowNode }
const defaultEdgeOptions = { animated: false, selectable: false }

function ExplorationFlow({
  nodes,
  step,
  dragging,
  selected,
  onSelect,
}: {
  nodes: VisibleExplorationNode[]
  step: number
  dragging: boolean
  selected: string
  onSelect: (id: string) => void
}) {
  const { fitView } = useReactFlow()
  const layout = useMemo(() => layoutExplorationFlow(nodes), [nodes])
  const flowNodes = useMemo(
    () => layout.nodes.map(node => ({ ...node, selected: node.id === selected })) as DomFlowNode[],
    [layout.nodes, selected],
  )
  const selectNode = useCallback(
    (_event: React.MouseEvent, node: DomFlowNode) => onSelect(node.id),
    [onSelect],
  )

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void fitView({ padding: 0.12, minZoom: 0.04, maxZoom: 1.15, duration: dragging ? 0 : 180 })
    })
    return () => cancelAnimationFrame(frame)
  }, [dragging, fitView, nodes.length, step])

  return (
    <ReactFlow<DomFlowNode>
      nodes={flowNodes}
      edges={layout.edges}
      nodeTypes={nodeTypes}
      defaultEdgeOptions={defaultEdgeOptions}
      onNodeClick={selectNode}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable
      onlyRenderVisibleElements
      minZoom={0.04}
      maxZoom={1.5}
      fitView
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={24} size={1} />
      <Controls showInteractive={false} />
      {nodes.length <= 1_500 && <MiniMap pannable zoomable nodeStrokeWidth={2} />}
    </ReactFlow>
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
  const [dragging, setDragging] = useState(false)
  const previousTotal = useRef(replay.steps.length)
  const previousSession = useRef(sessionId)

  useEffect(() => {
    const changed = previousSession.current !== sessionId
    setStep(current => nextReplayStep(current, previousTotal.current, replay.steps.length, changed))
    previousTotal.current = replay.steps.length
    previousSession.current = sessionId
  }, [replay.steps.length, sessionId])

  const state = explorationStateAt(replay, step)
  const selectedNode = state.nodes.find(node => node.id === selected)
  const activeNode = selectedNode ?? state.nodes.find(node => node.current) ?? state.nodes[0]
  const selectNode = useCallback((id: string) => setSelected(id), [])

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
          onPointerDown={() => setDragging(true)}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
          disabled={state.total === 0}
        />
        <div className="exploration-scale" aria-hidden="true">
          <span>开始</span>
          <span>完成</span>
        </div>
      </header>

      {!nodes.length && events.length ? (
        <div className="empty-state exploration-index-missing">
          <strong>当前后台进程没有提供快照 DOM 索引</strong>
          <p>请重启后台服务后重新打开此会话。访问事件仍保留，不会丢失。</p>
        </div>
      ) : state.nodes.length ? (
        <div className="exploration-canvas">
          <ReactFlowProvider>
            <ExplorationFlow
              nodes={state.nodes}
              step={state.step}
              dragging={dragging}
              selected={activeNode?.id ?? ""}
              onSelect={selectNode}
            />
          </ReactFlowProvider>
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
