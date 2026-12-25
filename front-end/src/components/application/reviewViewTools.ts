export interface ReviewViewTools {
  freshness: { readAt: number | null; refreshing: boolean; failed: string; ready: boolean };
  refresh(): void;
  mayExport?: boolean;
  openExport?(): void;
}
