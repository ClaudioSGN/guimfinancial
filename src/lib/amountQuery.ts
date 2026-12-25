import { getMissingColumn } from "./errorUtils";

/** Prefer the current schema; only retry a read when a supported column is missing. */
export async function selectWithAmountFallback<T extends { error: unknown }>(
  select: string,
  query: (columns: string) => PromiseLike<T>,
  optionalColumns: readonly string[] = [],
): Promise<T> {
  let columns = select.split(",").map((column) => column.trim());
  while (true) {
    const result = await query(columns.join(","));
    if (!result.error) return result;
    const missing = getMissingColumn(result.error);
    if (missing === "amount" && columns.includes("amount")) {
      columns = columns.map((column) => column === "amount" ? "value" : column);
    } else if (missing && optionalColumns.includes(missing) && columns.includes(missing)) {
      columns = columns.filter((column) => column !== missing);
    } else {
      return result;
    }
  }
}
