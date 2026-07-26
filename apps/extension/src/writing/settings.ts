export const completionEnabledStorageKey = "writing:completion-enabled"

type StorageArea = {
  get(key: string): Promise<Record<string, unknown>>
  set(values: Record<string, unknown>): Promise<void>
}

const defaultStorage = () => chrome.storage.local as unknown as StorageArea

export async function readCompletionEnabled(storage: StorageArea = defaultStorage()) {
  const value = (await storage.get(completionEnabledStorageKey))[completionEnabledStorageKey]
  return value === true
}

export async function setCompletionEnabled(
  storage: StorageArea = defaultStorage(),
  enabled: boolean,
) {
  await storage.set({ [completionEnabledStorageKey]: enabled })
  return enabled
}

export function observeCompletionEnabled(listener: (enabled: boolean) => void) {
  const onChanged = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== "local" || !(completionEnabledStorageKey in changes)) return
    listener(changes[completionEnabledStorageKey].newValue === true)
  }
  chrome.storage.onChanged.addListener(onChanged)
  return () => chrome.storage.onChanged.removeListener(onChanged)
}
