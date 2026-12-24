import { asDetail, sentence, vendorAnswers, type HistoryReaders } from './shared';

export const readers: HistoryReaders = {
  'apply/submitted': {
    parts(entry, context) {
      const { text, vendor } = sentence(entry, context);
      return [vendor, text(' applied')];
    },
    changes: vendorAnswers,
  },
  'apply/edited': {
    parts(entry, context) {
      const { text, vendor } = sentence(entry, context);
      const returned = asDetail(entry.detail).returned_to_review === true;
      return [
        vendor,
        text(` edited their application${returned ? ', which sent it back to Open' : ''}`),
      ];
    },
    changes(entry, context) {
      const detail = { ...asDetail(entry.detail) };
      delete detail.returned_to_review;
      return vendorAnswers({ ...entry, detail }, context);
    },
  },
};
