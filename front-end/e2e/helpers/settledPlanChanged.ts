import { mongoEval } from './mongo';

export function changeASettledPlan(marketId: string, setupObject: Record<string, unknown>): void {
  mongoEval(
    `db.markets.updateOne({id:${JSON.stringify(marketId)}}, {$set:{setupObject: ${JSON.stringify(setupObject)}}})`,
  );
}
