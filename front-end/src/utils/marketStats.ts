import { api } from '@/utils/api';
import type { ApplicantCounts } from '@/utils/applicantStats';
import type { AnswerCounts } from '@/utils/answerCounts';
import type { CheckInCounts } from '@/utils/checkInRows';
import type { FillCounts } from '@/utils/fillGrid';
import type { RoomCounts } from '@/utils/roomRows';
import type { Headlines } from '@/utils/statsHeadlines';

export interface MarketStats {
  applicants: ApplicantCounts;
  answers: AnswerCounts;
  room: RoomCounts | null;
  fill: FillCounts | null;
  checkIn: CheckInCounts | null;
  headlines: Headlines;
}

export async function fetchMarketStats(marketId: string): Promise<MarketStats> {
  const { data } = await api.get(`/markets/${marketId}/stats`);
  return data as MarketStats;
}
