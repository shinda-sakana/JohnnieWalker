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
