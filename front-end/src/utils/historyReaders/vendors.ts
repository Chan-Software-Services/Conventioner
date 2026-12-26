import { answerLabel, essentialAnswerText, inFormOrder } from '@/utils/essentialFields';
import {
  asDetail,
  changedFields,
  recordedFields,
  sentence,
  vendorAnswers,
  type HistoryReaders,
} from './shared';

export const readers: HistoryReaders = {
  'add-vendor/': {
    parts(entry, context) {
      const { actor, text, vendor } = sentence(entry, context);
      return [actor, text('added '), vendor, text(' as a vendor')];
    },
  },
  'add-vendor/*': {
    changes(entry, context) {
      const { path, fields } = context;
      const detail = asDetail(entry.detail);
      const before = asDetail(detail.before);
      const after = asDetail(detail.after);
      const beforeAnswers = asDetail(before.answers);
      const afterAnswers = asDetail(after.answers);
      const answers = inFormOrder(Object.keys(afterAnswers), fields).map((key) => ({
        field: answerLabel(key, fields),
        before: essentialAnswerText(key, beforeAnswers[key]).trim() || 'none',
        after: essentialAnswerText(key, afterAnswers[key]).trim() || 'none',
      }));
      return {
        changed: [
          ...changedFields(
            { name: before.name, status: before.status },
            { name: after.name, status: after.status },
            path,
          ),
          ...answers,
        ],
        recorded: recordedFields(entry, detail, context, true),
      };
    },
  },
  'update-vendor-info/': {
    parts(entry, context) {
      const { actor, text, vendor } = sentence(entry, context);
      return [actor, text('updated the info of '), vendor];
    },
  },
  'update-vendor-info/kept': {
    parts(entry, context) {
      const { actor, text, vendor } = sentence(entry, context);
      return [actor, text('kept their update to the info of '), vendor];
    },
  },
  'update-vendor-info/*': { changes: vendorAnswers },
  'write-vendor-notes/note': {
    parts(entry, context) {
      const { actor, text, vendor } = sentence(entry, context);
      return [actor, text('changed the note on '), vendor];
    },
  },
  'write-vendor-notes/request_handled': {
    parts(entry, context) {
      const { actor, text, vendor, after } = sentence(entry, context);
      return [
        actor,
        text('marked the request from '),
        vendor,
        text(after.handled ? ' handled' : ' not handled'),
      ];
    },
  },
};
