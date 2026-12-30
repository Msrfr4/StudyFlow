export interface SelectOption {
  value: string;
  label: string;
  sublabel?: string;
  disabled?: boolean;
  /** User-authored label/sublabel: never machine-translate. */
  noTranslate?: boolean;
  group?: string;
}
export declare const SELECT_SEARCH_THRESHOLD: number;
export declare function shouldShowSelectSearch(optionCount: number): boolean;
export declare function filterSelectOptions(options: SelectOption[], query: string): SelectOption[];
export declare function nextSelectIndex(count: number, currentIndex: number, key: string): number;
export declare function selectedSelectIndex(options: SelectOption[], value: string): number;
