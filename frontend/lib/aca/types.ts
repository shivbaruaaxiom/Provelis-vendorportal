export interface SupplierMetadata {
  companyName: string;
  stateOfIncorporation: string;
  fein: string;
  dateOfIncorporation: string;
  addressLine1: string;
  // L-133: addressLine2 is optional — the field is not in the required-field validation
  // loop in submit-metadata/route.ts and is handled throughout with optional chaining
  // (?.) and nullish coalescing (??) to guard against undefined. The previous required
  // string type was inaccurate and could mislead future developers into expecting the
  // field to always be present, potentially introducing a bug by omitting the undefined check.
  addressLine2?: string;
  city: string;
  addressState: string;
  zip: string;
  signatoryName: string;
  signatoryTitle: string;
  signatoryEmail: string;
}

export type SubmitStatus = "idle" | "submitting" | "submitted" | "success" | "error";
