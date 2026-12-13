import { sql, type SQLWrapper } from 'drizzle-orm';

export function libraryNameFilter(column: SQLWrapper, value: unknown) {
  const query = typeof value === 'string' ? value.trim().normalize('NFC').slice(0, 255) : '';
  // A filename is a literal substring, so '%' and '_' are not wildcards.
  return query ? sql`strpos(lower(${column}), lower(${query})) > 0` : undefined;
}
