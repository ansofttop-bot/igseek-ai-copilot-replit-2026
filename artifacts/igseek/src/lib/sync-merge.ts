type Row = Record<string, any>;

export function syncTimestamp(row?: Row): number {
  const ms = (value: any) => {
    const n = typeof value?.toMillis === "function" ? value.toMillis()
      : typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : 0;
    return Number.isFinite(n) ? n : 0;
  };
  return Math.max(ms(row?.updated_at), ms(row?.updatedAt)) ||
    Math.max(ms(row?.created_at), ms(row?.createdAt));
}

export function ownedBy(row: Row, uid: string): boolean {
  const owners = [row.user_id, row.userId, row.ownerUid].filter(Boolean);
  return owners.length > 0 && owners.every(owner => owner === uid);
}

// A queued backup is not necessarily a pending primary write. A strictly
// newer version from the other device wins even while the backup is down.
export function keepLocal(local: Row | undefined, incoming: Row, pending: boolean): boolean {
  if (!local) return false;
  const delta = syncTimestamp(local) - syncTimestamp(incoming);
  return delta > 0 || (delta === 0 && pending);
}

export async function bounded<T>(request: Promise<T>, ms = 10000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Sync timeout")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
