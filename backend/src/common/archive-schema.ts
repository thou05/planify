type ArchiveQueryResult = {
  error: { code: string; message: string } | null;
};

export function isMissingArchiveColumn(error: ArchiveQueryResult['error']) {
  return error?.code === '42703' && /\bis_archived\b/.test(error.message);
}

export async function withArchiveColumns<Result extends ArchiveQueryResult>(
  query: (hasArchiveColumns: boolean) => PromiseLike<Result>,
): Promise<Result> {
  const result = await query(true);
  return isMissingArchiveColumn(result.error) ? await query(false) : result;
}
