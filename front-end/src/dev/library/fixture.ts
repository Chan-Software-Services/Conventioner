import type { ApplicationReview, ApplicationStatus, MarketRole } from '@/assets/types/datatypes';
import type { DiscordShown } from '@/utils/discordCheck';
import type { FillCounts } from '@/utils/fillGrid';
import type { RoomCounts } from '@/utils/roomRows';
import type { ExportOffered, ExportPaymentState } from '@/utils/vendorExport';
import data from './fixture.json';

export interface LibraryFixture {
  applications: {
    id: string;
    name: string;
    email: string;
    business: string;
    sells: string;
    submittedAt: string;
    status: ApplicationStatus;
    reviewer: string;
    review: ApplicationReview;
    export: {
      preferredName: string;
      answers: Record<string, string | string[]>;
      discordUsername: string;
      discordState: DiscordShown;
      payment: {
        group: string;
        owed: string;
        paid: string;
        stillOwed: string;
        state: ExportPaymentState | null;
      };
    };
  }[];
  people: { id: string; name: string; email: string; role: MarketRole }[];
  reviewers: string[];
  question: { label: string; options: { label: string; count: number }[] };
  valuesToFix: string[];
  seats: { date: string; section: string; table: number; tier: string; application: string }[];
  room: RoomCounts;
  fill: FillCounts;
  export: ExportOffered & { discordInvite: string };
}

export const fixture = data as LibraryFixture;
