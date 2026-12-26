import type { ApplicationForm, FormField } from '@/assets/types/datatypes';
import { ESSENTIAL_KEY_PREFIX } from '@/utils/essentialFields';

const RESERVED_IMPORT_KEYS: Record<string, string> = {
  applicant_email: 'who applied',
  submitted_at: 'when they applied',
  sheet_note: "your sheet's note",
};

export const FIELD_TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'select', label: 'Select' },
  { value: 'multi_select', label: 'Multi-Select' },
  { value: 'checkbox', label: 'Checkbox' },
  { value: 'date', label: 'Date' },
  { value: 'email', label: 'Email' },
] as const;

export const FIELD_KEY_PATTERN = /^[a-z0-9_]+$/;

export function fieldKeyError(key: string): string | null {
  if (!FIELD_KEY_PATTERN.test(key)) {
    return `Key "${key}" is invalid. Use lowercase letters, numbers, and underscores only.`;
  }
  if (key.startsWith(ESSENTIAL_KEY_PREFIX)) {
    return `Key "${key}" uses the reserved "${ESSENTIAL_KEY_PREFIX}" prefix. Those keys belong to the essential questions every form already asks.`;
  }
  const meaning = Object.hasOwn(RESERVED_IMPORT_KEYS, key) ? RESERVED_IMPORT_KEYS[key] : null;
  if (meaning) {
    return `Key "${key}" is reserved: the import reads that column as ${meaning}. Choose another key.`;
  }
  return null;
}

export function isUntouchedField(field: FormField): boolean {
  return !field.label?.trim() && !field.key?.trim();
}

export function applicationFormHint(
  form: ApplicationForm | null,
  stored: ApplicationForm | null,
): string | null {
  const fields = form?.fields ?? [];
  const storedFields = stored?.fields ?? [];
  if (fields.length === 0 && storedFields.length === 0) {
    return 'This form already asks the essential questions. Add a field to save one of your own.';
  }
  if (fields.some(isUntouchedField)) {
    return 'Give every field a label to save this form.';
  }
  return null;
}

export function applicationFormError(form: ApplicationForm | null): string | null {
  return applicationFormRefusal(form)?.message ?? null;
}

export interface ApplicationFormRefusal {
  message: string;
  blankOption?: { field: number; option: number };
}

export function applicationFormRefusal(
  form: ApplicationForm | null,
): ApplicationFormRefusal | null {
  const fields = form?.fields ?? [];

  const seen = new Set<string>();
  for (const [at, field] of fields.entries()) {
    if (isUntouchedField(field)) continue;

    const key = (field.key ?? '').trim();
    const refused = (message: string) => ({ message });
    if (!field.label?.trim()) return refused(`Field "${key}" needs a label.`);
    if (!key) return refused(`Field "${field.label}" needs a key.`);
    const keyRefusal = fieldKeyError(key);
    if (keyRefusal) return refused(keyRefusal);
    if (seen.has(key)) return refused(`Duplicate field key "${key}". Keys must be unique.`);
    seen.add(key);

    if (field.type === 'select' || field.type === 'multi_select') {
      if (field.options.length === 0) {
        return refused(`Field "${field.label}" is a ${field.type} and needs at least one option.`);
      }
      const seenOptions = new Set<string>();
      for (const [option, words] of field.options.entries()) {
        const value = words.trim();
        if (!value) {
          return {
            message: `Field "${field.label}" has a blank option.`,
            blankOption: { field: at, option },
          };
        }
        if (seenOptions.has(value)) {
          return refused(
            `Field "${field.label}" repeats the option "${value}". Options must be unique.`,
          );
        }
        seenOptions.add(value);
      }
    }
  }
  return null;
}

export function isFieldAnswered(value: unknown, fieldType: string): boolean {
  if (value === null || value === undefined) return false;
  if (fieldType === 'checkbox') return value === true;
  if (fieldType === 'multi_select') return Array.isArray(value) && value.length > 0;
  if (typeof value === 'string') return value.trim() !== '';
  return true;
}

export function requiredFieldError(field: FormField): string {
  return `"${field.label}" is required.`;
}

export function sortedFormFields(fields: FormField[]): FormField[] {
  return [...fields].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

function offered(field: FormField, value: unknown): boolean {
  return field.type !== 'select' || field.options.includes(String(value).trim());
}

export function answersToSend(
  fields: FormField[],
  formData: Record<string, unknown>,
): Record<string, unknown> {
  const sent = { ...formData };
  for (const field of fields) {
    const value = sent[field.key];
    if (isFieldAnswered(value, field.type) && !offered(field, value)) sent[field.key] = '';
  }
  return sent;
}

export function formValidationErrors(
  fields: FormField[],
  formData: Record<string, unknown>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    if (!field.required) continue;
    const value = formData[field.key];
    if (!isFieldAnswered(value, field.type) || !offered(field, value)) {
      errors[field.key] = requiredFieldError(field);
    }
  }
  return errors;
}
