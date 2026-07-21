# Knowledge card timeline design

## Goal

Organize the existing knowledge-card masonry by date-level timeline nodes ordered by each card's latest update time, while preserving every existing card action, detail panel, width, and multi-column layout.

## Time semantics

A card's latest update time is the greatest `createdAt` value among its versions. A legacy card without versions falls back to the card's own `createdAt`. Invalid or missing timestamps sort last and display no misleading date.

Filtering happens before timeline grouping. Every filtered result is sorted from newest to oldest, so an SSE refresh can move a revised card to the top without a page reload.

## Grouping

Groups use the browser's local timezone:

- updates on the current local calendar day appear under `今天`;
- updates on the preceding local calendar day appear under `昨天`;
- older updates use a localized full calendar date.

Groups and cards within each group are both ordered newest first.

## Layout

Each date group is exactly one timeline node. It has a compact date label on the left and the original multi-column knowledge-card masonry on the right. A restrained vertical rule and one circular node visually connect date groups; individual cards do not receive timeline nodes. Cards within a date group are ordered by their exact update time, newest first. The card body, dimensions, feedback buttons, tags, Skill sources, and version history keep their existing behavior.

On narrow screens the date column becomes compact and the timeline gutter shrinks. The date group retains the existing responsive masonry behavior inside its content area.

## Data flow

The server includes the card's existing `createdAt` alongside its versions. Pure client helpers calculate the latest update, sort cards, and build date groups. The same helpers process initial server data and later `/api/cards` SSE refreshes. No database migration or API endpoint is required.

## Tests

Unit coverage verifies:

- the newest version determines a card's update time;
- a versionless card falls back to card creation time;
- date groups and cards within each group sort newest first;
- local today, yesterday, and older-date labels are assigned correctly;
- applying favorites/likes/dislikes filters before grouping removes empty groups;
- each date group renders one timeline node around the original masonry card layout.
