# الفريج — نظام إدارة الحفلات والتموين والمطعم

نظام ويب داخلي يدير الحفلات من الحجز حتى الإقفال: العقود والعربون، المواد والمستودع،
المطبخ والإنتاج، التكاليف والمخزون، طلبات الشراء والصرف، المصروفات والأرباح، والموظفين وصلاحياتهم.

## التقنيات

| الطبقة | المستخدم |
|---|---|
| الواجهة | Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 |
| الخادم | مسارات API في Next.js تعمل على Vercel (منطقة cdg1) |
| قاعدة البيانات والدخول | Firebase: Firestore و Authentication (web SDK في المتصفح، Admin SDK في الخادم) |
| الملفات | exceljs للإكسل · jsPDF و Chromium (puppeteer-core) للـPDF · html-to-image للصور |
| أخرى | leaflet للخرائط · dnd-kit للسحب والترتيب · zxing للباركود |

## كيف يعمل

- **القراءة** من المتصفح مباشرة إلى Firestore عبر مستمع حيّ واحد لكل مفتاح
  (`lib/live-store.ts` و `lib/live-firestore.ts`)، ويُغلق المستمع بعد عشر دقائق بلا استخدام.
- **الكتابة** كلها عبر الخادم: الصفحة ← `lib/firestore/*` ← `/api/*` ← الحارس
  `lib/server/guard.ts` (يتحقق من الهوية والصلاحية ويسجل النشاط) ← منطق العمل في
  `lib/server/*-core.ts` ← Admin SDK. فلا يكتب المتصفح رقماً محسوباً بنفسه.
- **كاش الخادم** للقراءات المشتركة له رقم إصدار لكل مجموعة في المستند
  `meta/collection_versions`، يرتفع بعد كل كتابة (`lib/server/shared-reads.ts`).
- **الصلاحيات**: كل دور (جاهز أو مخصص) مستند في `custom_roles`، ويقرأ الخادم والمتصفح
  الصلاحيات نفسها (`lib/permissions.ts`). المدير يملك كل شيء، ولا يُنشأ حساب مدير من الواجهة.
- **التواريخ** تُحفظ على منتصف ليل الرياض؛ استعمل `riyadhDateString` من `lib/event-date.ts`
  بدل `toISOString()` عند تحويل تاريخ إلى نص.

## ترتيب المجلدات

```
app/
  (auth)/           صفحة الدخول
  (dashboard)/      صفحات النظام حسب الدور: admin · supervisor · employee · kitchen · warehouse-manager
  api/              مسارات الخادم (كل عملية كتابة)
  contract/         صفحة العقد العامة للعميل
components/         مكونات الواجهة المشتركة (ui · layout · analytics …)
contexts/           سياق المستخدم والصلاحيات
lib/                منطق العمل المشترك + الاختبارات (*.test.ts)
  firestore/        دوال القراءة الحية والكتابة من المتصفح
  server/           منطق الخادم: الحارس، *-core، التصدير، ملفات PDF
types/              أنواع البيانات
scripts/            أدوات التطوير والفحص
docs/               شروحات الأقسام ومخطط النظام
firestore.rules     قواعد حماية قاعدة البيانات
```

## التشغيل محلياً

1. `npm install`
2. أنشئ `.env.local` فيه مفاتيح Firebase (لا تُرفع إلى Git):
   - للمتصفح: `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`,
     `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`,
     `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`
   - للخادم: `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`
3. `npm run dev` ثم افتح http://localhost:3000

## الأوامر

| الأمر | عمله |
|---|---|
| `npm run dev` | التشغيل للتطوير |
| `npm run build` | بناء نسخة الإنتاج |
| `npm test` | اختبارات المنطق (`lib/**/*.test.ts`) |
| `npm run lint` | فحص الكود |
| `npm run test:platform` | فحص واجهات الصفحات ببيانات وهمية دون اتصال (أضف `--dark` للوضع الداكن) |
| `QA_SNAPSHOT=tmp/a.json QA_FILTER=^/المسار$ npm run test:platform` | لقطة سلوك صفحة (شكلها وكل زر ونافذة وطلباتها)؛ قارن لقطتين بـ `node scripts/compare-snapshots.mjs tmp/a.json tmp/b.json` قبل إعادة ترتيب كود الصفحة وبعده. أضف `QA_FLOW=ملف.mjs` لمسار تعبئة (دالة تستلم الصفحة) يغطي الكتابة في الحقول والحفظ |
| `npx tsx scripts/build-dark-theme.ts` | يولّد `app/theme-dark.css` بعد تغيير ألوان الواجهة |

## النشر

كل دفع إلى الفرع `main` ينشره Vercel تلقائياً. قواعد Firestore في `firestore.rules`
تُنشر من Firebase على حدة.
