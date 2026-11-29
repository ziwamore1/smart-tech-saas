export type LiveActivity = Record<string, any>;

const activityTime = (item: LiveActivity) => {
  const value = item?.timestamp ?? item?.updatedAt ?? item?.createdAt ?? item?.enteredAt ?? 0;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
};

const activityKey = (item: LiveActivity) => {
  if (item?.studentId && item?.subjectId && item?.termId) {
    return `${item.studentId}:${item.subjectId}:${item.termId}`;
  }
  return item?.id != null ? String(item.id) : `activity:${activityTime(item)}:${Math.random()}`;
};

export function mergeLiveActivities(current: LiveActivity[] = [], incoming: LiveActivity[] = []) {
  const byKey = new Map<string, LiveActivity>();
  for (const item of [...current, ...incoming]) {
    if (!item) continue;
    const key = activityKey(item);
    const existing = byKey.get(key);
    if (!existing || activityTime(item) >= activityTime(existing)) {
      byKey.set(key, item);
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => activityTime(b) - activityTime(a))
    .slice(0, 30);
}
