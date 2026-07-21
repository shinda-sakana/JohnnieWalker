"use client"

import {
  AppstoreOutlined,
  DashboardOutlined,
  DiffOutlined,
  DislikeOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  HistoryOutlined,
  LayoutOutlined,
  LikeOutlined,
  ReadOutlined,
  ReloadOutlined,
  RollbackOutlined,
  SaveOutlined,
  SettingOutlined,
  SlidersOutlined,
  StarOutlined,
} from "@ant-design/icons"

export type IconName =
  | "dashboard"
  | "cards"
  | "skill"
  | "session"
  | "preferences"
  | "settings"
  | "save"
  | "restore"
  | "refresh"
  | "document"
  | "diff"
  | "distill"
  | "panel"
  | "favorite"
  | "like"
  | "dislike"

const icons = {
  dashboard: DashboardOutlined,
  cards: AppstoreOutlined,
  skill: ReadOutlined,
  session: HistoryOutlined,
  preferences: SlidersOutlined,
  settings: SettingOutlined,
  save: SaveOutlined,
  restore: RollbackOutlined,
  refresh: ReloadOutlined,
  document: FileTextOutlined,
  diff: DiffOutlined,
  distill: ExperimentOutlined,
  panel: LayoutOutlined,
  favorite: StarOutlined,
  like: LikeOutlined,
  dislike: DislikeOutlined,
} satisfies Record<IconName, typeof DashboardOutlined>

export function Icon({
  name,
  size = 16,
  className = "",
}: {
  name: IconName
  size?: number
  className?: string
}) {
  const Glyph = icons[name]
  return (
    <Glyph
      aria-hidden="true"
      className={`ui-icon ${className}`.trim()}
      style={{ fontSize: size }}
    />
  )
}
