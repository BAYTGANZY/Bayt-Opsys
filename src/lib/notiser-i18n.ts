/** Texter för den publika SMS-sidan (/notiser) på åtta språk. Svenska är standard och reserv. */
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
  title: string; intro: string; phoneLabel: string; phoneHint: string; trappaLabel: string; trappaHint: string;
  consent: string; sendCode: string; sending: string;
  codeTitle: string; codeSent: string; codeLabel: string; verify: string; verifying: string; resend: string; wrongNumber: string;
  registered: string; registeredText: string; stop: string; stopping: string; stopped: string; again: string;
  unsubTitle: string; unsubText: string; unsubInvalid: string; unsubAlready: string;
  errPhone: string; errWrong: string; errExpired: string; errAttempts: string; errRate: string; errDisabled: string; errConsent: string; error: string;
  language: string; chooseForening: string; noForening: string;
};

const sv: Strings = {
  title: "SMS från föreningen",
  intro: "Få viktig information från föreningen som SMS, till exempel vid avstängt vatten. Du bekräftar ditt nummer med en kod.",
  phoneLabel: "Mobilnummer", phoneHint: "07X XXX XX XX", trappaLabel: "Trappa (valfritt)", trappaHint: "Bara siffror",
  consent: "Jag godkänner att mitt mobilnummer används enbart för information från föreningen. Numret sparas tills jag avslutar, och jag kan avsluta när som helst.",
  sendCode: "Skicka kod", sending: "Skickar…",
  codeTitle: "Skriv in koden", codeSent: "Vi har skickat en kod med SMS till", codeLabel: "Kod med 6 siffror", verify: "Bekräfta", verifying: "Bekräftar…", resend: "Skicka ny kod", wrongNumber: "Fel nummer?",
  registered: "Du är registrerad", registeredText: "Du får SMS från föreningen på det här numret.", stop: "Avsluta SMS", stopping: "Avslutar…", stopped: "Du får inga fler SMS från föreningen.", again: "Anmäl igen",
  unsubTitle: "Avsluta SMS", unsubText: "Vill du sluta få SMS från föreningen?", unsubInvalid: "Länken är ogiltig eller har redan använts.", unsubAlready: "Du har redan avslutat.",
  errPhone: "Skriv ett svenskt mobilnummer, till exempel 070 123 45 67.", errWrong: "Koden stämmer inte.", errExpired: "Koden har gått ut. Skicka en ny.", errAttempts: "För många felaktiga försök. Skicka en ny kod.", errRate: "För många försök. Vänta en stund och försök igen.", errDisabled: "SMS är inte aktiverat för den här föreningen.", errConsent: "Du måste godkänna villkoren.",
  error: "Något gick fel. Försök igen.",
  language: "Språk", chooseForening: "Välj förening", noForening: "Ingen förening hittades.",
};
const en: Strings = {
  title: "SMS from the association",
  intro: "Get important information from the association by SMS, for example when the water is shut off. You confirm your number with a code.",
  phoneLabel: "Mobile number", phoneHint: "07X XXX XX XX", trappaLabel: "Stairwell (optional)", trappaHint: "Digits only",
  consent: "I agree that my mobile number is used only for information from the association. The number is stored until I unsubscribe, and I can unsubscribe at any time.",
  sendCode: "Send code", sending: "Sending…",
  codeTitle: "Enter the code", codeSent: "We have sent a code by SMS to", codeLabel: "6-digit code", verify: "Confirm", verifying: "Confirming…", resend: "Send a new code", wrongNumber: "Wrong number?",
  registered: "You are registered", registeredText: "You will receive SMS from the association on this number.", stop: "Stop SMS", stopping: "Stopping…", stopped: "You will not receive any more SMS from the association.", again: "Sign up again",
  unsubTitle: "Stop SMS", unsubText: "Do you want to stop receiving SMS from the association?", unsubInvalid: "The link is invalid or has already been used.", unsubAlready: "You have already unsubscribed.",
  errPhone: "Enter a Swedish mobile number, for example 070 123 45 67.", errWrong: "The code is not correct.", errExpired: "The code has expired. Send a new one.", errAttempts: "Too many wrong attempts. Send a new code.", errRate: "Too many attempts. Wait a while and try again.", errDisabled: "SMS is not enabled for this association.", errConsent: "You must accept the terms.",
  error: "Something went wrong. Please try again.",
  language: "Language", chooseForening: "Choose association", noForening: "No association found.",
};
const ar: Strings = {
  title: "رسائل SMS من الجمعية",
  intro: "احصل على معلومات مهمة من الجمعية عبر رسالة SMS، مثلاً عند انقطاع المياه. تؤكد رقمك برمز.",
  phoneLabel: "رقم الهاتف المحمول", phoneHint: "07X XXX XX XX", trappaLabel: "المدخل (اختياري)", trappaHint: "أرقام فقط",
  consent: "أوافق على استخدام رقم هاتفي فقط لإرسال معلومات من الجمعية. يُحفظ الرقم حتى أُلغي الاشتراك، ويمكنني الإلغاء في أي وقت.",
  sendCode: "إرسال الرمز", sending: "جارٍ الإرسال…",
  codeTitle: "أدخل الرمز", codeSent: "أرسلنا رمزاً عبر SMS إلى", codeLabel: "رمز من 6 أرقام", verify: "تأكيد", verifying: "جارٍ التأكيد…", resend: "إرسال رمز جديد", wrongNumber: "رقم خاطئ؟",
  registered: "أنت مسجّل", registeredText: "ستصلك رسائل SMS من الجمعية على هذا الرقم.", stop: "إيقاف الرسائل", stopping: "جارٍ الإيقاف…", stopped: "لن تصلك رسائل SMS أخرى من الجمعية.", again: "التسجيل من جديد",
  unsubTitle: "إيقاف الرسائل", unsubText: "هل تريد التوقف عن تلقي رسائل SMS من الجمعية؟", unsubInvalid: "الرابط غير صالح أو سبق استخدامه.", unsubAlready: "لقد ألغيت الاشتراك بالفعل.",
  errPhone: "أدخل رقم هاتف سويدياً، مثلاً 070 123 45 67.", errWrong: "الرمز غير صحيح.", errExpired: "انتهت صلاحية الرمز. أرسل رمزاً جديداً.", errAttempts: "محاولات خاطئة كثيرة. أرسل رمزاً جديداً.", errRate: "محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً.", errDisabled: "خدمة SMS غير مفعّلة لهذه الجمعية.", errConsent: "يجب الموافقة على الشروط.",
  error: "حدث خطأ. حاول مرة أخرى.",
  language: "اللغة", chooseForening: "اختر الجمعية", noForening: "لم يتم العثور على جمعية.",
};
const ur: Strings = {
  title: "ایسوسی ایشن کی طرف سے SMS",
  intro: "ایسوسی ایشن کی اہم معلومات SMS کے ذریعے حاصل کریں، مثلاً پانی بند ہونے پر۔ آپ ایک کوڈ سے اپنے نمبر کی تصدیق کرتے ہیں۔",
  phoneLabel: "موبائل نمبر", phoneHint: "07X XXX XX XX", trappaLabel: "سیڑھی/داخلہ (اختیاری)", trappaHint: "صرف ہندسے",
  consent: "میں اتفاق کرتا/کرتی ہوں کہ میرا موبائل نمبر صرف ایسوسی ایشن کی معلومات کے لیے استعمال ہو۔ نمبر اس وقت تک محفوظ رہے گا جب تک میں رکنیت ختم نہ کروں، اور میں کسی بھی وقت ختم کر سکتا/سکتی ہوں۔",
  sendCode: "کوڈ بھیجیں", sending: "بھیجا جا رہا ہے…",
  codeTitle: "کوڈ درج کریں", codeSent: "ہم نے SMS کے ذریعے کوڈ بھیجا ہے:", codeLabel: "6 ہندسوں کا کوڈ", verify: "تصدیق کریں", verifying: "تصدیق ہو رہی ہے…", resend: "نیا کوڈ بھیجیں", wrongNumber: "غلط نمبر؟",
  registered: "آپ رجسٹرڈ ہیں", registeredText: "آپ کو اس نمبر پر ایسوسی ایشن کے SMS ملیں گے۔", stop: "SMS بند کریں", stopping: "بند کیا جا رہا ہے…", stopped: "اب آپ کو ایسوسی ایشن کے SMS نہیں ملیں گے۔", again: "دوبارہ رجسٹر کریں",
  unsubTitle: "SMS بند کریں", unsubText: "کیا آپ ایسوسی ایشن کے SMS موصول کرنا بند کرنا چاہتے ہیں؟", unsubInvalid: "لنک غلط ہے یا پہلے ہی استعمال ہو چکا ہے۔", unsubAlready: "آپ پہلے ہی رکنیت ختم کر چکے ہیں۔",
  errPhone: "سویڈش موبائل نمبر لکھیں، مثلاً 070 123 45 67۔", errWrong: "کوڈ درست نہیں ہے۔", errExpired: "کوڈ کی مدت ختم ہو گئی۔ نیا بھیجیں۔", errAttempts: "بہت زیادہ غلط کوششیں۔ نیا کوڈ بھیجیں۔", errRate: "بہت زیادہ کوششیں۔ کچھ دیر انتظار کریں۔", errDisabled: "اس ایسوسی ایشن کے لیے SMS فعال نہیں ہے۔", errConsent: "آپ کو شرائط ماننا ہوں گی۔",
  error: "کچھ غلط ہو گیا۔ دوبارہ کوشش کریں۔",
  language: "زبان", chooseForening: "ایسوسی ایشن منتخب کریں", noForening: "کوئی ایسوسی ایشن نہیں ملی۔",
};
const ps: Strings = {
  title: "د ټولنې SMS",
  intro: "د ټولنې مهمې خبرې د SMS په توګه ترلاسه کړئ، لکه د اوبو د بندیدو په وخت کې. تاسو خپل شمیره د کوډ په واسطه تاییدوئ.",
  phoneLabel: "د موبايل شمېره", phoneHint: "07X XXX XX XX", trappaLabel: "ننوتل/زینې (اختیاري)", trappaHint: "یوازې شمېرې",
  consent: "زه موافق یم چې زما د موبايل شمېره یوازې د ټولنې د معلوماتو لپاره وکارول شي. شمېره تر هغه ساتل کیږي چې زه یې بندوم، او زه کولای شم هر وخت یې بند کړم.",
  sendCode: "کوډ ولېږئ", sending: "لیږل کیږي…",
  codeTitle: "کوډ ولیکئ", codeSent: "موږ د SMS په واسطه کوډ ولیږه دې شمېرې ته:", codeLabel: "۶ رقمي کوډ", verify: "تایید", verifying: "تاییدیږي…", resend: "نوی کوډ ولېږئ", wrongNumber: "غلطه شمېره؟",
  registered: "تاسو ثبت شوي یاست", registeredText: "تاسو به پدې شمېره د ټولنې SMS ترلاسه کړئ.", stop: "SMS بند کړئ", stopping: "بندیږي…", stopped: "تاسو به نور د ټولنې SMS ترلاسه نه کړئ.", again: "بیا ثبت شئ",
  unsubTitle: "SMS بند کړئ", unsubText: "ایا غواړئ د ټولنې SMS ترلاسه کول بند کړئ؟", unsubInvalid: "لینک ناسم دی یا مخکې کارول شوی.", unsubAlready: "تاسو دمخه بند کړی دی.",
  errPhone: "یوه سویډنی موبايل شمېره ولیکئ، لکه 070 123 45 67.", errWrong: "کوډ سم نه دی.", errExpired: "کوډ پای ته رسیدلی. نوی ولېږئ.", errAttempts: "ډیرې ناسمې هڅې. نوی کوډ ولېږئ.", errRate: "ډیرې هڅې. لږ انتظار وکړئ.", errDisabled: "د دې ټولنې لپاره SMS فعال نه دی.", errConsent: "تاسو باید شرایط ومنئ.",
  error: "یو څه غلط شول. بیا هڅه وکړئ.",
  language: "ژبه", chooseForening: "ټولنه وټاکئ", noForening: "هیڅ ټولنه ونه موندل شوه.",
};
const fa: Strings = {
  title: "پیامک از انجمن",
  intro: "اطلاعات مهم انجمن را به صورت پیامک دریافت کنید، مثلاً هنگام قطع آب. شماره‌تان را با یک کد تأیید می‌کنید.",
  phoneLabel: "شماره موبایل", phoneHint: "07X XXX XX XX", trappaLabel: "راه‌پله/ورودی (اختیاری)", trappaHint: "فقط عدد",
  consent: "موافقم که شماره موبایلم فقط برای اطلاع‌رسانی انجمن استفاده شود. شماره تا زمان لغو اشتراک ذخیره می‌شود و می‌توانم هر زمان لغو کنم.",
  sendCode: "ارسال کد", sending: "در حال ارسال…",
  codeTitle: "کد را وارد کنید", codeSent: "کدی با پیامک ارسال کردیم به", codeLabel: "کد ۶ رقمی", verify: "تأیید", verifying: "در حال تأیید…", resend: "ارسال کد جدید", wrongNumber: "شماره اشتباه است؟",
  registered: "شما ثبت‌نام شده‌اید", registeredText: "پیامک‌های انجمن را روی این شماره دریافت می‌کنید.", stop: "لغو پیامک", stopping: "در حال لغو…", stopped: "دیگر پیامکی از انجمن دریافت نخواهید کرد.", again: "ثبت‌نام دوباره",
  unsubTitle: "لغو پیامک", unsubText: "می‌خواهید دریافت پیامک از انجمن را متوقف کنید؟", unsubInvalid: "پیوند نامعتبر است یا قبلاً استفاده شده است.", unsubAlready: "شما قبلاً لغو کرده‌اید.",
  errPhone: "یک شماره موبایل سوئدی وارد کنید، مثلاً 070 123 45 67.", errWrong: "کد درست نیست.", errExpired: "کد منقضی شده است. کد جدید بفرستید.", errAttempts: "تلاش‌های نادرست زیاد. کد جدید بفرستید.", errRate: "تلاش‌های زیاد. کمی صبر کنید.", errDisabled: "پیامک برای این انجمن فعال نیست.", errConsent: "باید شرایط را بپذیرید.",
  error: "مشکلی پیش آمد. دوباره تلاش کنید.",
  language: "زبان", chooseForening: "انجمن را انتخاب کنید", noForening: "انجمنی پیدا نشد.",
};
const sq: Strings = {
  title: "SMS nga shoqata",
  intro: "Merrni informacione të rëndësishme nga shoqata me SMS, për shembull kur ndërpritet uji. Numrin e konfirmoni me një kod.",
  phoneLabel: "Numri i celularit", phoneHint: "07X XXX XX XX", trappaLabel: "Hyrja/shkallët (opsionale)", trappaHint: "Vetëm numra",
  consent: "Pranoj që numri im i celularit të përdoret vetëm për informacione nga shoqata. Numri ruhet derisa të çregjistrohem dhe mund të çregjistrohem në çdo kohë.",
  sendCode: "Dërgo kodin", sending: "Po dërgohet…",
  codeTitle: "Shkruani kodin", codeSent: "Kemi dërguar një kod me SMS te", codeLabel: "Kod me 6 shifra", verify: "Konfirmo", verifying: "Po konfirmohet…", resend: "Dërgo kod të ri", wrongNumber: "Numër i gabuar?",
  registered: "Jeni regjistruar", registeredText: "Do të merrni SMS nga shoqata në këtë numër.", stop: "Ndalo SMS", stopping: "Po ndalet…", stopped: "Nuk do të merrni më SMS nga shoqata.", again: "Regjistrohu përsëri",
  unsubTitle: "Ndalo SMS", unsubText: "Dëshironi të ndaloni marrjen e SMS nga shoqata?", unsubInvalid: "Lidhja është e pavlefshme ose është përdorur tashmë.", unsubAlready: "Keni ndaluar tashmë.",
  errPhone: "Shkruani një numër celulari suedez, p.sh. 070 123 45 67.", errWrong: "Kodi nuk është i saktë.", errExpired: "Kodi ka skaduar. Dërgoni një tjetër.", errAttempts: "Shumë tentativa të gabuara. Dërgoni kod të ri.", errRate: "Shumë tentativa. Prisni pak dhe provoni përsëri.", errDisabled: "SMS nuk është aktivizuar për këtë shoqatë.", errConsent: "Duhet të pranoni kushtet.",
  error: "Diçka shkoi keq. Provoni përsëri.",
  language: "Gjuha", chooseForening: "Zgjidhni shoqatën", noForening: "Nuk u gjet asnjë shoqatë.",
};
const tr: Strings = {
  title: "Dernekten SMS",
  intro: "Dernekten önemli bilgileri SMS ile alın, örneğin su kesintisinde. Numaranızı bir kodla doğrularsınız.",
  phoneLabel: "Cep telefonu numarası", phoneHint: "07X XXX XX XX", trappaLabel: "Merdiven (isteğe bağlı)", trappaHint: "Sadece rakam",
  consent: "Cep telefonu numaramın yalnızca dernekten gelen bilgiler için kullanılmasını kabul ediyorum. Numara ben çıkana kadar saklanır ve istediğim zaman çıkabilirim.",
  sendCode: "Kod gönder", sending: "Gönderiliyor…",
  codeTitle: "Kodu girin", codeSent: "SMS ile bir kod gönderdik:", codeLabel: "6 haneli kod", verify: "Doğrula", verifying: "Doğrulanıyor…", resend: "Yeni kod gönder", wrongNumber: "Yanlış numara mı?",
  registered: "Kayıtlısınız", registeredText: "Bu numaraya dernekten SMS alacaksınız.", stop: "SMS'i durdur", stopping: "Durduruluyor…", stopped: "Dernekten artık SMS almayacaksınız.", again: "Tekrar kaydol",
  unsubTitle: "SMS'i durdur", unsubText: "Dernekten SMS almayı durdurmak istiyor musunuz?", unsubInvalid: "Bağlantı geçersiz veya daha önce kullanılmış.", unsubAlready: "Zaten çıktınız.",
  errPhone: "İsveç cep telefonu numarası yazın, örneğin 070 123 45 67.", errWrong: "Kod doğru değil.", errExpired: "Kodun süresi doldu. Yenisini gönderin.", errAttempts: "Çok fazla yanlış deneme. Yeni kod gönderin.", errRate: "Çok fazla deneme. Biraz bekleyin.", errDisabled: "Bu dernek için SMS etkin değil.", errConsent: "Koşulları kabul etmelisiniz.",
  error: "Bir şeyler ters gitti. Tekrar deneyin.",
  language: "Dil", chooseForening: "Dernek seçin", noForening: "Dernek bulunamadı.",
};

export const STRINGS: Record<Lang, Strings> = { sv, en, ar, ur, ps, fa, sq, tr };

export function detectLang(): Lang {
  const codes = LANGS.map((l) => l.code);
  const nav = (typeof navigator !== "undefined" ? navigator.language : "sv").toLowerCase().slice(0, 2);
  return (codes.includes(nav as Lang) ? nav : "sv") as Lang;
}
