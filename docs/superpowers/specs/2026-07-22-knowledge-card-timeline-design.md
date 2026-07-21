# Knowledge card timeline design

## Goal

Replace the knowledge-card masonry list with a vertical timeline ordered by each card's latest update time, while preserving every existing card action and detail panel.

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

Each date group has a compact date label on the left and one or more existing knowledge cards on the right. A restrained vertical rule and circular nodes visually connect the groups and cards. The card body, feedback buttons, tags, Skill sources, and version history keep their existing behavior.

On narrow screens the date column becomes compact, the timeline gutter shrinks, and cards occupy the remaining width. The layout remains a timeline rather than reverting to masonry.

## Data flow

The server includes the card's existing `createdAt` alongside its versions. Pure client helpers calculate the latest update, sort cards, and build date groups. The same helpers process initial server data and later `/api/cards` SSE refreshes. No database migration or API endpoint is required.

## Tests

Unit coverage verifies:

- the newest version determines a card's update time;
- a versionless card falls back to card creation time;
- cards and groups sort newest first;
- local today, yesterday, and older-date labels are assigned correctly;
- applying favorites/likes/dislikes filters before grouping removes empty groups.
