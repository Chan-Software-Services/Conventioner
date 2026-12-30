import { randomUUID } from 'node:crypto';
import { mongoEval } from './mongo';

function nameFromEmail(email: string): string {
  const [local, domain = ''] = email.split('@');
  const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
  const given = capitalize(local.replace(/[^a-zA-Z]/g, '') || 'Vendor');
  const family = capitalize(domain.split('.')[0]?.replace(/[^a-zA-Z]/g, '') || 'Applicant');
  return `${given} ${family}`;
}

export function seedApplication(
  marketId: string,
  applicantEmail = 'applicant@example.com',
  formData: Record<string, unknown> = { business_name: 'Sample Applicant' },
  options: { status?: string; submittedAt?: string } = {},
): string {
  const applicationId = randomUUID();
  const submittedAt = options.submittedAt ?? new Date().toISOString();
  const application = {
    id: applicationId,
    market_id: marketId,
    applicant_email: applicantEmail,
    form_data: formData,
    status: options.status ?? 'open',
    application_type: 'main',
    submitted_at: submittedAt,
    updated_at: submittedAt,
  };

  mongoEval(`db.applications.insertOne(${JSON.stringify(application)})`);

  return applicationId;
}

export function seedApprovedVendor(
  marketId: string,
  applicantEmail: string,
  answers: VendorAnswers,
): string {
  const application = approvedVendorApplication(marketId, applicantEmail, answers);
  mongoEval(`db.applications.insertOne(${JSON.stringify(application)})`);
  return application.id;
}

export interface VendorAnswers {
  dates: string[];
  tiers: string[];
  sections?: string[];
  maxDates?: number;
  tableChoice?: string;
  shareWith?: string;
  fullName?: string;
  extra?: Record<string, unknown>;
  submittedAt?: string;
}

export function approvedVendorApplication(
  marketId: string,
  applicantEmail: string,
  answers: VendorAnswers,
) {
  return {
    id: randomUUID(),
    market_id: marketId,
    applicant_email: applicantEmail,
    form_data: {
      essential_full_name: answers.fullName ?? nameFromEmail(applicantEmail),
      essential_available_dates: answers.dates,
      essential_max_dates: answers.maxDates ?? answers.dates.length,
      essential_tier_preference: Object.fromEntries(
        answers.dates.map((date) => [date, answers.tiers]),
      ),
      essential_table_choice: answers.tableChoice ?? 'full',
      essential_table_share_email: answers.shareWith ?? '',
      essential_section_ranking: answers.sections ?? [],
      essential_table_type_ranking: [],
      ...(answers.extra ?? {}),
    },
    status: 'reviewer_approved',
    application_type: 'main',
    submitted_at: answers.submittedAt ?? new Date().toISOString(),
    updated_at: answers.submittedAt ?? new Date().toISOString(),
  };
}

export function insertApplications(applications: { id: string; [field: string]: unknown }[]): void {
  if (applications.length === 0) return;
  mongoEval(`db.applications.insertMany(${JSON.stringify(applications)})`);
}

export function setApplicationAnswer(
  marketId: string,
  applicantEmail: string,
  key: string,
  value: unknown,
): void {
  const filter = { market_id: marketId, applicant_email: applicantEmail };
  const update = { $set: { [`form_data.${key}`]: value } };
  mongoEval(`db.applications.updateOne(${JSON.stringify(filter)}, ${JSON.stringify(update)})`);
}

export function clearApplicationAnswers(marketId: string, applicantEmail: string): void {
  const filter = { market_id: marketId, applicant_email: applicantEmail };
  const update = { $set: { form_data: {} } };
  mongoEval(`db.applications.updateOne(${JSON.stringify(filter)}, ${JSON.stringify(update)})`);
}
