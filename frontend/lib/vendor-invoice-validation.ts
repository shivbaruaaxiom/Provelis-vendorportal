export function formatVendorValidationReason(reasonCode: string | null | undefined): string | null {
  if (!reasonCode) {
    return null;
  }

  const atomicCodes = new Set(
    reasonCode
      .split('|')
      .map((code) => code.trim())
      .filter(Boolean)
  );

  const messages: string[] = [];

  if (
    atomicCodes.has('NO_MATCHING_PO_LINE') ||
    atomicCodes.has('NO_VALID_BILLING_BASIS') ||
    atomicCodes.has('BILLING_PERIOD_NOT_AVAILABLE')
  ) {
    messages.push('No open purchase order found for this worker and billing period.');
  }
  if (
    atomicCodes.has('HOURS_MISMATCH') ||
    atomicCodes.has('AMOUNT_MISMATCH') ||
    atomicCodes.has('RATE_MISMATCH')
  ) {
    messages.push('Weekly hours or amounts do not match the billing basis on file.');
  }
  if (atomicCodes.has('EXCEEDS_PO_REMAINING')) {
    messages.push('Submitted amount exceeds the amount currently available for this billing period.');
  }
  if (
    atomicCodes.has('DUPLICATE_BILLING_PERIOD') ||
    atomicCodes.has('PO_LINE_ALREADY_INVOICED')
  ) {
    messages.push('This billing period has already been invoiced for this worker.');
  }
  if (atomicCodes.has('DUPLICATE_INVOICE_NUMBER')) {
    messages.push('Invoice number is already in use for this worker.');
  }

  if (messages.length === 0) {
    return 'The invoice could not be validated for this worker.';
  }

  return messages.join(' ');
}
