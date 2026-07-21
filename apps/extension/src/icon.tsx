import type { CSSProperties } from "react"
import cards from "url:./assets/icons/cards.svg"
import dashboard from "url:./assets/icons/dashboard.svg"
import diff from "url:./assets/icons/diff.svg"
import dislike from "url:./assets/icons/dislike.svg"
import distill from "url:./assets/icons/distill.svg"
import document from "url:./assets/icons/document.svg"
import favorite from "url:./assets/icons/favorite.svg"
import like from "url:./assets/icons/like.svg"
import panel from "url:./assets/icons/panel.svg"
import preferences from "url:./assets/icons/preferences.svg"
import refresh from "url:./assets/icons/refresh.svg"
import restore from "url:./assets/icons/restore.svg"
import save from "url:./assets/icons/save.svg"
import session from "url:./assets/icons/session.svg"
import settings from "url:./assets/icons/settings.svg"
import skill from "url:./assets/icons/skill.svg"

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
  dashboard,
  cards,
  skill,
  session,
  preferences,
  settings,
  save,
  restore,
  refresh,
  document,
  diff,
  distill,
  panel,
  favorite,
  like,
  dislike,
} satisfies Record<IconName, string>

export function Icon({
  name,
  size = 16,
  className = "",
}: {
  name: IconName
  size?: number
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={`ui-icon ${className}`.trim()}
      style={
        {
          "--icon-url": `url(${icons[name]})`,
          "--icon-size": `${size}px`,
        } as CSSProperties
      }
    />
  )
}
