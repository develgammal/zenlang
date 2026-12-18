export interface VocabEntryDTO {
  readonly id: string;
  readonly rank: number;
  readonly es: string;
  readonly en: string;
  readonly exampleEs: string;
  readonly exampleEn: string;
  readonly pos?: string;
  readonly isCustom?: boolean;
}

export interface CustomWordInputDTO {
  readonly es: string;
  readonly en: string;
  readonly exampleEs: string;
  readonly exampleEn: string;
}

export interface CustomWordParseResult {
  readonly entries: readonly CustomWordInputDTO[];
  readonly skippedLines: number;
}
