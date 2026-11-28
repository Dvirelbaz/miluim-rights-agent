// Copied from the classic agent (public/kb/sources.js) on 26.11.2026. From now on the RAG agent owns this
// copy: edit it here, in rag/. The classic agent keeps its own file and is not affected.

// Official sources used by the knowledge base. Every right cites one or more of these.
// `checked` is the date the fact was last verified against the source.

export const CHECKED = '2026-11-14';

export const SOURCES = {
  policy2026: {
    title: 'אתר המילואים – מדיניות תגמולים, מענקים והטבות 2026',
    url: 'https://www.miluim.idf.il/articles-list/מדיניות-2026/',
  },
  kerenPage: {
    title: 'אתר המילואים – קרן הסיוע למשרתי המילואים',
    url: 'https://www.miluim.idf.il/articles-list/קרן-הסיוע-למשרתי-המילואים',
  },
  takanon2026: {
    title: 'תקנון קרן הסיוע 2026 (עדכני ל-5/7/2026)',
    url: 'https://www.miluim.idf.il/api/v1/Media/a5lkccg4/תקנון-קרן-הסיוע-plus-מסמך-משלים-plus-הוראת-מעבר-57.pdf',
  },
  btlWhoPays: {
    title: 'ביטוח לאומי – תשלום התגמול לפי סוגי זכאים',
    url: 'https://www.btl.gov.il/benefits/Reserve_Service/Pages/TagmulZacay.aspx',
  },
  btlAmount: {
    title: 'ביטוח לאומי – סכום התגמול',
    url: 'https://www.btl.gov.il/benefits/Reserve_Service/Pages/שיעורי%20הקצבה.aspx',
  },
  kzSpecial: {
    title: 'כל זכות – תגמול מיוחד לחיילי מילואים (עודכן 30.8.2026)',
    url: 'https://www.kolzchut.org.il/he/תגמול_מיוחד_לחיילי_מילואים',
  },
  kzExtra: {
    title: 'כל זכות – תגמול נוסף לחיילי מילואים (עודכן 1.2.2026)',
    url: 'https://www.kolzchut.org.il/he/תגמול_נוסף_לחיילי_מילואים',
  },
  kzTaxPoints: {
    title: 'כל זכות – נקודות זיכוי ממס הכנסה ללוחמי מילואים (עודכן 7.1.2026)',
    url: 'https://www.kolzchut.org.il/he/נקודות_זיכוי_ממס_הכנסה_ללוחמי_מילואים',
  },
  kzDismissal: {
    title: 'כל זכות – איסור פיטורים או פגיעה בתנאי העסקת עובדים שיצאו לשירות מילואים (עודכן 30.8.2026)',
    url: 'https://www.kolzchut.org.il/he/איסור_פיטורים_או_פגיעה_בתנאי_העסקת_עובדים_שיצאו_לשירות_מילואים',
  },
  taxGrant: {
    title: 'gov.il – בקשה למענק לעוסקים משרתי מילואים (רשות המסים + קרן הסיוע)',
    url: 'https://www.gov.il/he/service/grant-for-reservists',
  },
  bizportal2026: {
    title: 'ביזפורטל – מפת הכסף למשרתי מילואים 2026 (17.8.2026)',
    url: 'https://www.bizportal.co.il/guides/news/article/20039051',
  },
  arnonaIce: {
    title: 'ice – הנחה בארנונה למשרתי מילואים (מרץ 2026)',
    url: 'https://www.ice.co.il/consumerism/news/article/1119757',
  },
};

// Where things are actually submitted.
export const LINKS = {
  kerenForm: 'https://go.idf.il/AidFund',
  kerenSelfEmployed: 'https://go.idf.il/AidFundind',
  kerenTherapy: 'https://go.idf.il/TherapyComplete',
  kerenStudents: 'https://go.idf.il/StudentsComplete',
  kerenExPartner: 'https://mushlam-frontend.wiz.digital.idf.il/m/g7lw64b9p3',
  miluimSite: 'https://www.miluim.idf.il/',
  btlPersonal: 'https://ps.btl.gov.il/',
  btlCertificates: 'https://ps.btl.gov.il/#/My/IshurimList/all/',
  taxGrant: 'https://www.gov.il/he/service/grant-for-reservists',
  // Checked in a real browser on 28.11.2026 (the old "itc-refund-request" page no longer exists).
  taxPersonal: 'https://www.gov.il/he/service/itc135',
};

export const CONTACTS = {
  miluimHotline: 'מוקד המילואים 1111, שלוחה 4 (בירור מדרג: שלוחה 4 ואז 1)',
  kerenWhatsapp: 'וואטסאפ קרן הסיוע 052-3964584 (א׳–ה׳ 08:00–15:00)',
  taxAuthority: 'מרכז המידע של רשות המסים 074-7951111',
};
