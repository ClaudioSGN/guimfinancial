import { describe, expect, it, vi } from "vitest";
import { selectWithAmountFallback } from "./amountQuery";

const missing = (column: string) => ({ data: null, error: { code: "42703", message: `column transactions.${column} does not exist` } });
const columns = "id,amount,responsibility_installment_indexes";
const optional = ["responsibility_installment_indexes"];

describe("amount query compatibility", () => {
  it("reads the current schema once and preserves installment responsibility", async () => {
    const rows = [{ id: "split", amount: 500, responsibility_installment_indexes: [2, 4] }];
    const query = vi.fn().mockResolvedValue({ data: rows, error: null });
    expect(await selectWithAmountFallback(columns, query, optional)).toEqual({ data: rows, error: null });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(columns);
  });
  it("uses the legacy value column without dropping supported fields", async () => {
    const query = vi.fn().mockResolvedValueOnce(missing("amount")).mockResolvedValueOnce({ data: [{ value: 500, responsibility_installment_indexes: [2, 4] }], error: null });
    const result = await selectWithAmountFallback<{ data: unknown; error: unknown }>(columns, query, optional);
    expect(query.mock.calls.map(([select]) => select)).toEqual([columns, "id,value,responsibility_installment_indexes"]);
    expect(result.data).toEqual([{ value: 500, responsibility_installment_indexes: [2, 4] }]);
  });
  it("removes only a reported optional column, leaving the amount field intact", async () => {
    const query = vi.fn().mockResolvedValueOnce(missing(optional[0])).mockResolvedValueOnce({ data: [{ amount: 500 }], error: null });
    await selectWithAmountFallback(columns, query, optional);
    expect(query.mock.calls.map(([select]) => select)).toEqual([columns, "id,amount"]);
  });
  it("supports both missing columns without a failed retry loop", async () => {
    const query = vi.fn().mockResolvedValueOnce(missing("amount")).mockResolvedValueOnce(missing(optional[0])).mockResolvedValueOnce({ data: [{ value: 500 }], error: null });
    await selectWithAmountFallback(columns, query, optional);
    expect(query.mock.calls.map(([select]) => select)).toEqual([columns, "id,value,responsibility_installment_indexes", "id,value"]);
  });
  it("surfaces unrelated errors and stops when the fallback also fails", async () => {
    for (const error of [{ message: "permission denied", code: "42501" }, { message: "network failure" }, missing("date").error]) {
      const query = vi.fn().mockResolvedValue({ data: null, error });
      expect((await selectWithAmountFallback(columns, query, optional)).error).toBe(error);
      expect(query).toHaveBeenCalledTimes(1);
    }
    const query = vi.fn().mockResolvedValueOnce(missing("amount")).mockResolvedValue(missing("value"));
    expect((await selectWithAmountFallback(columns, query, optional)).error).toEqual(missing("value").error);
    expect(query).toHaveBeenCalledTimes(2);
  });
});
