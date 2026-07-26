export type PreferenceSkillOption = { id: string; name: string }
export type PreferenceSkillRecord = PreferenceSkillOption & { enabled: boolean }

export function selectablePreferenceSkills(
  skills: PreferenceSkillRecord[],
): PreferenceSkillOption[] {
  return skills.filter(skill => skill.enabled).map(({ id, name }) => ({ id, name }))
}

export function togglePreferenceSkill(selectedIds: string[], id: string) {
  return selectedIds.includes(id)
    ? selectedIds.filter(selectedId => selectedId !== id)
    : [...selectedIds, id]
}

export function reconcilePreferenceSelection(
  selectedIds: string[],
  options: Array<{ id: string }>,
) {
  const availableIds = new Set(options.map(option => option.id))
  return selectedIds.filter(id => availableIds.has(id))
}
