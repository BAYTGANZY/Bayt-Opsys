/** Texter för den publika notissidan (/notiser) på åtta språk. Svenska är standard och reserv. */
export type Lang = "sv" | "en" | "ar" | "ur" | "ps" | "fa" | "sq" | "tr";

export const LANGS: Array<{ code: Lang; name: string }> = [
  { code: "sv", name: "Svenska" },
  { code: "en", name: "English" },
  { code: "ar", name: "العربية" },
  { code: "ur", name: "اردو" },
  { code: "ps", name: "پښتو" },
  { code: "fa", name: "فارسی" },
  { code: "sq", name: "Shqip" },
  { code: "tr", name: "Türkçe" },
];

export const RTL: ReadonlySet<Lang> = new Set<Lang>(["ar", "ur", "ps", "fa"]);

export type Strings = {
  title: string; intro: string; scope: string; scopeAll: string; trappaLabel: string; trappaHint: string;
  enable: string; enabling: string; on: string; disable: string; test: string; testSent: string;
  recent: string; none: string; privacy: string;
  iosTitle: string; iosSteps: [string, string, string, string]; iosOld: string;
  unsupported: string; denied: string; error: string; language: string; save: string; saved: string;
};

const sv: Strings = {
  title: "Notiser från styrelsen",
  intro: "Få meddelanden från styrelsen direkt i mobilen, till exempel vid avstängt vatten eller andra viktiga händelser.",
  scope: "Vilka notiser vill du ha?", scopeAll: "Hela föreningen", trappaLabel: "Bara min trappa (valfritt)", trappaHint: "Skriv ditt trappnummer, siffror",
  enable: "Slå på notiser", enabling: "Slår på…", on: "Notiser är på", disable: "Stäng av notiser", test: "Skicka en testnotis till mig", testSent: "Testnotis skickad.",
  recent: "Senaste från styrelsen", none: "Inga meddelanden ännu.",
  privacy: "Vi sparar inga personuppgifter. Bara en anonym adress till din mobil sparas, och du kan stänga av notiser när som helst.",
  iosTitle: "Så här gör du på iPhone",
  iosSteps: ["Tryck på Dela-knappen längst ned i Safari.", "Välj ”Lägg till på hemskärmen”.", "Öppna ikonen som nu finns på hemskärmen.", "Tryck på ”Slå på notiser” och välj Tillåt."],
  iosOld: "Din iPhone behöver iOS 16.4 eller nyare för notiser. Uppdatera iOS i Inställningar och försök igen.",
  unsupported: "Din webbläsare stöder inte notiser. Prova Chrome eller Safari (iPhone: lägg till på hemskärmen).",
  denied: "Notiser är blockerade. Tillåt notiser för den här sidan i webbläsarens eller telefonens inställningar och försök igen.",
  error: "Något gick fel. Försök igen.", language: "Språk", save: "Spara", saved: "Sparat.",
};
const en: Strings = {
  title: "Notifications from the board",
  intro: "Get messages from the board straight to your phone, for example when the water is shut off or other important events.",
  scope: "Which notifications do you want?", scopeAll: "The whole association", trappaLabel: "Only my stairwell (optional)", trappaHint: "Enter your stairwell number, digits only",
  enable: "Turn on notifications", enabling: "Turning on…", on: "Notifications are on", disable: "Turn off notifications", test: "Send me a test notification", testSent: "Test notification sent.",
  recent: "Latest from the board", none: "No messages yet.",
  privacy: "We store no personal data. Only an anonymous address to your phone is saved, and you can turn notifications off at any time.",
  iosTitle: "How to do it on iPhone",
  iosSteps: ["Tap the Share button at the bottom of Safari.", "Choose “Add to Home Screen”.", "Open the icon now on your home screen.", "Tap “Turn on notifications” and choose Allow."],
  iosOld: "Your iPhone needs iOS 16.4 or newer for notifications. Update iOS in Settings and try again.",
  unsupported: "Your browser does not support notifications. Try Chrome or Safari (iPhone: add to the home screen).",
  denied: "Notifications are blocked. Allow notifications for this page in your browser or phone settings and try again.",
  error: "Something went wrong. Please try again.", language: "Language", save: "Save", saved: "Saved.",
};
const ar: Strings = {
  title: "إشعارات من مجلس الإدارة",
  intro: "احصل على رسائل مجلس الإدارة مباشرة على هاتفك، مثل انقطاع المياه أو أحداث مهمة أخرى.",
  scope: "أي الإشعارات تريد؟", scopeAll: "الجمعية بالكامل", trappaLabel: "درجي فقط (اختياري)", trappaHint: "اكتب رقم الدرج، أرقام فقط",
  enable: "تفعيل الإشعارات", enabling: "جارٍ التفعيل…", on: "الإشعارات مفعّلة", disable: "إيقاف الإشعارات", test: "أرسل لي إشعارًا تجريبيًا", testSent: "تم إرسال الإشعار التجريبي.",
  recent: "آخر الرسائل من مجلس الإدارة", none: "لا توجد رسائل بعد.",
  privacy: "لا نحفظ أي بيانات شخصية. يُحفظ فقط عنوان مجهول لهاتفك، ويمكنك إيقاف الإشعارات في أي وقت.",
  iosTitle: "الخطوات على iPhone",
  iosSteps: ["اضغط على زر المشاركة أسفل Safari.", "اختر «إضافة إلى الشاشة الرئيسية».", "افتح الأيقونة الموجودة الآن على الشاشة الرئيسية.", "اضغط «تفعيل الإشعارات» ثم اختر السماح."],
  iosOld: "يحتاج جهاز iPhone إلى iOS 16.4 أو أحدث للإشعارات. حدّث النظام من الإعدادات وحاول مرة أخرى.",
  unsupported: "متصفحك لا يدعم الإشعارات. جرّب Chrome أو Safari (على iPhone: أضف الصفحة إلى الشاشة الرئيسية).",
  denied: "الإشعارات محظورة. اسمح بالإشعارات لهذه الصفحة من إعدادات المتصفح أو الهاتف وحاول مرة أخرى.",
  error: "حدث خطأ. حاول مرة أخرى.", language: "اللغة", save: "حفظ", saved: "تم الحفظ.",
};
const ur: Strings = {
  title: "بورڈ کی طرف سے اطلاعات",
  intro: "بورڈ کے پیغامات سیدھے اپنے فون پر حاصل کریں، مثلاً پانی بند ہونے یا دیگر اہم واقعات پر۔",
  scope: "آپ کون سی اطلاعات چاہتے ہیں؟", scopeAll: "پوری ایسوسی ایشن", trappaLabel: "صرف میری سیڑھی (اختیاری)", trappaHint: "اپنی سیڑھی کا نمبر لکھیں، صرف ہندسے",
  enable: "اطلاعات آن کریں", enabling: "آن ہو رہی ہیں…", on: "اطلاعات آن ہیں", disable: "اطلاعات بند کریں", test: "مجھے ٹیسٹ اطلاع بھیجیں", testSent: "ٹیسٹ اطلاع بھیج دی گئی۔",
  recent: "بورڈ کے تازہ ترین پیغامات", none: "ابھی کوئی پیغام نہیں۔",
  privacy: "ہم کوئی ذاتی ڈیٹا محفوظ نہیں کرتے۔ صرف آپ کے فون کا ایک گمنام پتہ محفوظ ہوتا ہے، اور آپ کسی بھی وقت اطلاعات بند کر سکتے ہیں۔",
  iosTitle: "iPhone پر یہ کیسے کریں",
  iosSteps: ["Safari کے نیچے شیئر بٹن دبائیں۔", "«ہوم اسکرین میں شامل کریں» منتخب کریں۔", "ہوم اسکرین پر موجود آئیکن کھولیں۔", "«اطلاعات آن کریں» دبائیں اور اجازت دیں منتخب کریں۔"],
  iosOld: "اطلاعات کے لیے آپ کے iPhone میں iOS 16.4 یا نیا ورژن ہونا ضروری ہے۔ سیٹنگز میں iOS اپ ڈیٹ کریں اور دوبارہ کوشش کریں۔",
  unsupported: "آپ کا براؤزر اطلاعات کی سہولت نہیں دیتا۔ Chrome یا Safari آزمائیں (iPhone: ہوم اسکرین میں شامل کریں)۔",
  denied: "اطلاعات بلاک ہیں۔ براؤزر یا فون کی سیٹنگز میں اس صفحے کے لیے اطلاعات کی اجازت دیں اور دوبارہ کوشش کریں۔",
  error: "کچھ غلط ہو گیا۔ دوبارہ کوشش کریں۔", language: "زبان", save: "محفوظ کریں", saved: "محفوظ ہو گیا۔",
};
const ps: Strings = {
  title: "د بورډ خبرتیاوې",
  intro: "د بورډ پیغامونه مستقیم خپل موبایل ته ترلاسه کړئ، لکه کله چې اوبه بندې شي یا نور مهم پیښې.",
  scope: "کومې خبرتیاوې غواړئ؟", scopeAll: "ټوله ټولنه", trappaLabel: "یوازې زما زینې (اختیاري)", trappaHint: "د زینې شمیره ولیکئ، یوازې عددونه",
  enable: "خبرتیاوې چالان کړئ", enabling: "چالانېږي…", on: "خبرتیاوې چالان دي", disable: "خبرتیاوې بندې کړئ", test: "ماته یوه آزمایښتي خبرتیا واستوئ", testSent: "آزمایښتي خبرتیا ولېږل شوه.",
  recent: "د بورډ وروستي پیغامونه", none: "تر اوسه کوم پیغام نشته.",
  privacy: "موږ هېڅ شخصي معلومات نه ساتو. یوازې ستاسو د موبایل یو ناپېژندل شوی پته ساتل کېږي، او تاسو هر وخت کولای شئ خبرتیاوې بندې کړئ.",
  iosTitle: "په iPhone کې دا څنګه وکړئ",
  iosSteps: ["د Safari لاندې د شریکولو تڼۍ ته ټک ورکړئ.", "«کور پردې ته اضافه کړئ» وټاکئ.", "هغه آیکون پرانیزئ چې اوس په کور پرده کې دی.", "«خبرتیاوې چالان کړئ» ته ټک ورکړئ او اجازه ورکړئ وټاکئ."],
  iosOld: "د خبرتیاوو لپاره ستاسو iPhone ته iOS 16.4 یا نوی نسخه په کار ده. په تنظیماتو کې iOS تازه کړئ او بیا هڅه وکړئ.",
  unsupported: "ستاسو براوزر خبرتیاوې نه ملاتړ کوي. Chrome یا Safari وکاروئ (iPhone: کور پردې ته اضافه کړئ).",
  denied: "خبرتیاوې بندې دي. د براوزر یا موبایل په تنظیماتو کې د دې پاڼې لپاره خبرتیاوو ته اجازه ورکړئ او بیا هڅه وکړئ.",
  error: "یوه ستونزه رامنځته شوه. بیا هڅه وکړئ.", language: "ژبه", save: "خوندي کړئ", saved: "خوندي شو.",
};
const fa: Strings = {
  title: "اعلان‌های هیئت‌مدیره",
  intro: "پیام‌های هیئت‌مدیره را مستقیم روی موبایل خود دریافت کنید، مثلاً هنگام قطع آب یا رویدادهای مهم دیگر.",
  scope: "کدام اعلان‌ها را می‌خواهید؟", scopeAll: "کل انجمن", trappaLabel: "فقط راه‌پله من (اختیاری)", trappaHint: "شماره راه‌پله را بنویسید، فقط عدد",
  enable: "روشن کردن اعلان‌ها", enabling: "در حال روشن شدن…", on: "اعلان‌ها روشن است", disable: "خاموش کردن اعلان‌ها", test: "یک اعلان آزمایشی برایم بفرست", testSent: "اعلان آزمایشی ارسال شد.",
  recent: "آخرین پیام‌های هیئت‌مدیره", none: "هنوز پیامی نیست.",
  privacy: "ما هیچ اطلاعات شخصی ذخیره نمی‌کنیم. فقط یک نشانی ناشناس برای موبایل شما ذخیره می‌شود و هر زمان می‌توانید اعلان‌ها را خاموش کنید.",
  iosTitle: "روش کار در iPhone",
  iosSteps: ["دکمه اشتراک‌گذاری را در پایین Safari بزنید.", "«افزودن به صفحه اصلی» را انتخاب کنید.", "آیکونی را که اکنون روی صفحه اصلی است باز کنید.", "«روشن کردن اعلان‌ها» را بزنید و اجازه دادن را انتخاب کنید."],
  iosOld: "برای اعلان‌ها، iPhone شما به iOS 16.4 یا جدیدتر نیاز دارد. iOS را در تنظیمات به‌روز کنید و دوباره تلاش کنید.",
  unsupported: "مرورگر شما از اعلان‌ها پشتیبانی نمی‌کند. Chrome یا Safari را امتحان کنید (iPhone: به صفحه اصلی اضافه کنید).",
  denied: "اعلان‌ها مسدود است. در تنظیمات مرورگر یا گوشی اعلان‌ها را برای این صفحه مجاز کنید و دوباره تلاش کنید.",
  error: "مشکلی پیش آمد. دوباره تلاش کنید.", language: "زبان", save: "ذخیره", saved: "ذخیره شد.",
};
const sq: Strings = {
  title: "Njoftime nga bordi",
  intro: "Merrni mesazhet e bordit drejtpërdrejt në telefon, për shembull kur ndalohet uji ose për ngjarje të tjera të rëndësishme.",
  scope: "Cilat njoftime i dëshironi?", scopeAll: "I gjithë shoqata", trappaLabel: "Vetëm shkalla ime (opsionale)", trappaHint: "Shkruani numrin e shkallës, vetëm shifra",
  enable: "Aktivizo njoftimet", enabling: "Po aktivizohet…", on: "Njoftimet janë aktive", disable: "Çaktivizo njoftimet", test: "Më dërgo një njoftim provë", testSent: "Njoftimi provë u dërgua.",
  recent: "Të fundit nga bordi", none: "Ende nuk ka mesazhe.",
  privacy: "Ne nuk ruajmë të dhëna personale. Ruhet vetëm një adresë anonime për telefonin tuaj dhe mund t'i çaktivizoni njoftimet në çdo kohë.",
  iosTitle: "Si ta bëni në iPhone",
  iosSteps: ["Prekni butonin e ndarjes (Share) në fund të Safari.", "Zgjidhni «Add to Home Screen» (Shto në ekranin kryesor).", "Hapni ikonën që tani është në ekranin kryesor.", "Prekni «Aktivizo njoftimet» dhe zgjidhni Lejo."],
  iosOld: "iPhone juaj ka nevojë për iOS 16.4 ose më të ri për njoftime. Përditësoni iOS te Cilësimet dhe provoni përsëri.",
  unsupported: "Shfletuesi juaj nuk i mbështet njoftimet. Provoni Chrome ose Safari (iPhone: shtoni në ekranin kryesor).",
  denied: "Njoftimet janë të bllokuara. Lejoni njoftimet për këtë faqe te cilësimet e shfletuesit ose telefonit dhe provoni përsëri.",
  error: "Diçka shkoi keq. Provoni përsëri.", language: "Gjuha", save: "Ruaj", saved: "U ruajt.",
};
const tr: Strings = {
  title: "Yönetimden bildirimler",
  intro: "Yönetimin mesajlarını doğrudan telefonunuza alın, örneğin su kesintisi veya diğer önemli durumlarda.",
  scope: "Hangi bildirimleri istiyorsunuz?", scopeAll: "Tüm site", trappaLabel: "Sadece benim merdivenim (isteğe bağlı)", trappaHint: "Merdiven numaranızı yazın, sadece rakam",
  enable: "Bildirimleri aç", enabling: "Açılıyor…", on: "Bildirimler açık", disable: "Bildirimleri kapat", test: "Bana deneme bildirimi gönder", testSent: "Deneme bildirimi gönderildi.",
  recent: "Yönetimden son mesajlar", none: "Henüz mesaj yok.",
  privacy: "Kişisel veri saklamıyoruz. Yalnızca telefonunuza ait anonim bir adres saklanır ve bildirimleri istediğiniz zaman kapatabilirsiniz.",
  iosTitle: "iPhone'da nasıl yapılır",
  iosSteps: ["Safari'nin altındaki Paylaş düğmesine dokunun.", "«Ana Ekrana Ekle»yi seçin.", "Ana ekranda görünen simgeyi açın.", "«Bildirimleri aç»a dokunun ve İzin Ver'i seçin."],
  iosOld: "Bildirimler için iPhone'unuzda iOS 16.4 veya daha yenisi gerekir. Ayarlar'dan iOS'u güncelleyin ve tekrar deneyin.",
  unsupported: "Tarayıcınız bildirimleri desteklemiyor. Chrome veya Safari deneyin (iPhone: ana ekrana ekleyin).",
  denied: "Bildirimler engellenmiş. Tarayıcı veya telefon ayarlarından bu sayfa için bildirimlere izin verin ve tekrar deneyin.",
  error: "Bir şeyler ters gitti. Tekrar deneyin.", language: "Dil", save: "Kaydet", saved: "Kaydedildi.",
};

export const STRINGS: Record<Lang, Strings> = { sv, en, ar, ur, ps, fa, sq, tr };

export function detectLang(): Lang {
  const codes = LANGS.map((l) => l.code);
  const nav = (typeof navigator !== "undefined" ? navigator.language : "sv").toLowerCase().slice(0, 2);
  return (codes.includes(nav as Lang) ? nav : "sv") as Lang;
}
