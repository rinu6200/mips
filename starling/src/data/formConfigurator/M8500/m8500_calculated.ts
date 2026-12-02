/**
 * Computes values for calculated fields in the M8500 form.
 * Used by formCalculationsRegistry; FormRenderer syncs these into form state (single JSON object).
 */
export function getCalculatedValue(
  questionId: string,
  values: Record<string, unknown>
): string | number | undefined {
  if (questionId === "size_of_itcm") {
    return totalBankSize(values.itcm_bank_size, values.num_itcm_banks);
  }
  if (questionId === "size_of_dtcm") {
    return totalBankSize(values.dtcm_bank_size, values.num_dtcm_banks);
  }
  if (questionId === "size_of_utcm") {
    return totalBankSize(values.utcm_bank_size, values.num_utcm_banks);
  }
  return undefined;
}

function totalBankSize(bankSize: unknown, numBanks: unknown): number {
  const size = Number(bankSize ?? 0);
  const count = Number(numBanks ?? 0);
  return size * count;
}