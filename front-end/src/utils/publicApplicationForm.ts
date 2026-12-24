import type { EssentialFormOptions, FormField } from '@/assets/types/datatypes';
import { api } from '@/utils/api';
import { APPLICANT_READ_TIMEOUT_MS } from '@/utils/applicantApi';
import { EMPTY_ESSENTIAL_OPTIONS } from '@/utils/essentialFields';

export interface PublicApplicationForm {
  marketName: string;
  fields: FormField[];
  essentialOptions: EssentialFormOptions;
  phaseLabel: string;
  isOpen: boolean;
  failed: boolean;
  notFound: boolean;
  formVersion: string | null;
}

export async function fetchPublicApplicationForm(
  marketSlug: string,
): Promise<PublicApplicationForm> {
  try {
    const { data } = await api.get(`/public/markets/${marketSlug}/application-form`, {
      timeout: APPLICANT_READ_TIMEOUT_MS,
    });
    const form = data.application_form || data.applicationForm || {};
    const essential = data.essential_options || data.essentialOptions || {};
    return {
      marketName: data.market_name || data.marketName || '',
      fields: form.fields ?? [],
      essentialOptions: {
        dates: essential.dates ?? [],
        sections: essential.sections ?? [],
        tableTypes: essential.tableTypes ?? [],
        tiers: essential.tiers ?? [],
      },
      phaseLabel: data.phase_label || data.phaseLabel || '',
      isOpen: data.is_open === true || data.isOpen === true,
      failed: false,
      notFound: false,
      formVersion: typeof data.formVersion === 'string' ? data.formVersion : null,
    };
  } catch (err: unknown) {
    const status =
      err && typeof err === 'object' && 'response' in err
        ? (err as { response?: { status?: number } }).response?.status
        : undefined;
    return {
      marketName: '',
      fields: [],
      essentialOptions: EMPTY_ESSENTIAL_OPTIONS,
      phaseLabel: '',
      isOpen: false,
      failed: true,
      notFound: status === 404,
      formVersion: null,
    };
  }
}
