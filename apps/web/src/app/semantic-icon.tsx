import type { CSSProperties } from "react"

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

/** Renders a local semantic SVG as a color-inheriting mask. */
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
          "--icon-url": `url(/icons/${name}.svg)`,
          "--icon-size": `${size}px`,
        } as CSSProperties
      }
    />
  )
}
