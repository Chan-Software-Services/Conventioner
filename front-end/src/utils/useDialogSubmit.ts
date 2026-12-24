import { useSubmit } from '@/utils/useSubmit';

export type DialogSays = 'dialog' | 'self';

export interface DialogSubmitOptions {
  opening: () => unknown;
  failure: string;
  says?: DialogSays;
}

export function useDialogSubmit(options: DialogSubmitOptions) {
  return {
    ...useSubmit({ scope: options.opening, failure: options.failure }),
    says: options.says ?? 'dialog',
  };
}

export type DialogSubmission = ReturnType<typeof useDialogSubmit>;
