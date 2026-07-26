# Document Editing Suggestions Release Checklist

Run this checklist against Chrome with the production extension build and the local Next.js service.
Use disposable documents and record the date because third-party editor DOMs can change without
notice.

## Environment

| Field | Value |
| --- | --- |
| Chrome version | |
| Extension commit | |
| Local model | |
| Test date | |

## Shared checks

For every editor:

1. Place a collapsed caret and confirm no completion request is sent before 1,000 ms.
2. Confirm a valid request appears after the caret remains idle for 1,000 ms.
3. Confirm the popup stays near the caret during document and editor scrolling.
4. Confirm every current branch is shown and compressed edges are ordered longest first.
5. Confirm `1`, `2`, and `3` select the first three rows.
6. Confirm Up and Down traverse the fourth and later rows, and Enter inserts the highlighted row.
7. Confirm Escape closes the popup and restores normal digit input.
8. Compose Chinese text with an IME and confirm suggestion keys are not intercepted during composition.
9. Confirm selection inserts only one compressed edge and native Undo removes that insertion.
10. Confirm the chosen branch survives, sibling branches disappear, and a new request expands the tree.
11. Paste text, make an external edit, blur the editor, and move the caret; each must invalidate stale work.
12. Confirm password, payment, and `data-sensitive="true"` regions never activate completion.
13. Confirm loading progresses through `正在分析文档结构` → `正在匹配相关知识` → `正在为你生成推荐输入`.
14. Confirm the initial capture contains three DOM levels and caret movement expands/patches the same tree ID rather than creating another tree.
15. Confirm no candidate event appears before tree flush, retrieval-term generation, grep, and complete matched-Skill loading finish.
16. Confirm the final list contains seed, branch 1, and branch 2 in output order; incomplete streaming rows are gray and cannot be selected.
17. Confirm distillation exports the current tab tree/version and reflects edits made after page load.
18. Confirm diagnostics contain only IDs, counts, hashes, stages, and latency—never form values or full Skill bodies.

## Editor results

| Editor | URL pattern | Adapter | Version/date | Result | Diagnostic notes |
| --- | --- | --- | --- | --- | --- |
| Feishu Docs | `*.feishu.cn`, `*.larksuite.com` | `feishu` | | | |
| Yuque | `*.yuque.com` | `yuque` | | | |
| DingTalk Docs | `*.dingtalk.com` | `dingtalk` | | | |
| Native input/textarea | local fixture | `native-control` | | | |
| Standard contenteditable | local fixture | `contenteditable` | | | |

When a site fails, record the active adapter ID, the editable root structure, whether Selection and
Range are available, the insertion result, the post-insertion caret text, and the first failed
check number before changing an adapter.
