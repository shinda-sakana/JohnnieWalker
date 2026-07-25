# Document Completion Loading Design

## Goal

Make an initial document-completion request visibly observable while no completion trie exists.
The caret popup displays `正在为你生成推荐输入` until the request resolves or becomes stale.

## Behavior

- After the existing 1,000 ms idle delay elapses, entering `requesting` with no trie emits a
  loading-popup effect.
- The loading popup uses the same caret-relative placement and isolated Shadow DOM host as the
  candidate popup. It contains a small animated spinner and the requested Chinese status text.
- The popup never receives focus and does not intercept editor input or IME composition.
- A successful request replaces loading with the candidate list in the same popup.
- Failure, cancellation, caret movement, external input, composition start, blur, page hiding, or
  controller destruction closes loading immediately.
- Expansion requests made while a surviving trie already exists keep the current candidates visible
  and do not replace them with loading.
- Reduced-motion preferences disable spinner rotation while retaining a visible progress glyph.

## Components

- `session.ts` adds a `render-loading` effect only for a request that starts without a trie.
- `popup.ts` adds `showLoading(caret)` and shares placement with the candidate view.
- `controller.ts` resolves the current caret rectangle and executes the loading effect.

## Verification

- Reducer tests prove initial requests render loading and trie-expansion requests do not.
- Controller tests prove loading appears at request start and closes/replaces correctly.
- Popup tests cover loading view state without relying on network timing.
- Full tests, type checking, and production builds must pass.
