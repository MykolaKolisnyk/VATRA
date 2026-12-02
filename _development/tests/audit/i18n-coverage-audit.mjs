// VATRA release gate for unpublished i18n dictionaries.
// Runs entirely offline. It never loads user data, Supabase or translation APIs.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";


// Exercise the actual shared name formatter without initializing browser or network code.
const nameRuntime=await readFile("assets/js/lang.js","utf8");
const nameSource=nameRuntime.slice(nameRuntime.indexOf("  const nameForms="),nameRuntime.indexOf("  window.VATRA_LANGUAGE = {"));
assert.ok(nameSource.includes("function nameCase")&&nameSource.includes("function personLabel"));
const names=Function("const current='uk';"+nameSource+";return {nameCase,personLabel,personPhrase};")();
for(const [name,kind,expected] of [
 ["Микола","genitive","Миколи"],["Микола","accusative","Миколу"],["Микола","dative","Миколі"],
 ["Мар’яна","genitive","Мар’яни"],["Мар'яна","accusative","Мар'яну"],["Маряна","accusative","Маряну"],
 ["Андрій","genitive","Андрія"],["Ілля","genitive","Іллі"],["ОЛЬГА","dative","ОЛЬЗІ"],
 ["Марія","genitive","Марії"],["Любов","accusative","Любов"],["Петро","genitive","Петра"]
])assert.equal(names.nameCase(name,kind),expected);
assert.equal(names.nameCase("Микола Колісник","genitive"),"Миколи");
assert.equal(names.nameCase("Мар’яна","accusative","en"),"Мар’яна");
assert.equal(names.personLabel("Alex","genitive"),"користувача «Alex»");
assert.equal(names.personLabel("12345","accusative"),"");
const phraseCases=[
 ["uk","Микола","profilePhoto","Фотографія профілю Миколи"],["uk","Мар’яна","block","Заблокувати Мар’яну"],
 ["en","Anna","profilePhoto","Profile photo of Anna"],["pl","Anna","block","Zablokuj Annę"],["pl","Jan","photo","Zdjęcie Jana"],["pl","ANNA","unblock","Odblokuj ANNĘ"],
 ["de","Anna","block","Anna blockieren"],["de","Anna","postPhoto","Foto aus einem Beitrag von Anna"],
 ["fr","Anna","photo","Photo d’Anna"],["fr","Marie","profilePhoto","Photo de profil de Marie"],
 ["it","Anna","profilePhoto","Foto del profilo di Anna"],["ka","გიორგი","profilePhoto","გიორგის პროფილის ფოტო"],["ka","მარიამი","block","მარიამის დაბლოკვა"],
 ["bg","Иван","profilePhoto","Профилна снимка на Иван"],["bg","Мария","block","Блокиране на Мария"]
];
for(const [locale,name,kind,expected] of phraseCases)assert.equal(names.personPhrase(kind,name,locale),expected);
assert.equal(names.personLabel("Alex","dative","pl"),"osobie „Alex”");
assert.equal(names.personPhrase("block","Unknown","pl"),"Zablokuj osobę „Unknown”");
assert.equal(names.nameCase("Микола","genitive","de"),"Микола");
assert.equal(names.personPhrase("photo","12345","fr"),"");
const eventSource=await readFile("assets/js/notifications.js","utf8");
const events=Function("window","language","format",eventSource.slice(eventSource.indexOf("const notificationTemplates={"),eventSource.indexOf("async function authorNames("))+";return {messageFor,localizedEvents,notificationTemplates};");
for(const locale of ["pl","de","fr","it","ka","bg"]){
 const api=events({VATRA_LANGUAGE:names},()=>locale,(uk,en,values)=>uk.replace("{name}",values.name));
 assert.deepEqual(Object.keys(api.localizedEvents[locale]),Object.keys(api.notificationTemplates));
 for(const kind of Object.keys(api.notificationTemplates)){
  const message=api.messageFor(kind,locale==="ka"?"გიორგი":"Anna","unknown");
  assert.ok(message&&!message.includes("{name}"),locale+" "+kind);
 }
}
assert.equal(events({VATRA_LANGUAGE:names},()=>"pl",()=>{}).messageFor("post_like","Anna","unknown"),"Polubienie Twojego posta od Anny");
assert.equal(events({VATRA_LANGUAGE:names},()=>"pl",()=>{}).messageFor("post_share","Anna","unknown"),"Udostępnienie Twojego posta przez Annę");
assert.equal(events({VATRA_LANGUAGE:names},()=>"ka",()=>{}).messageFor("member_story","გიორგი","unknown"),"გიორგის ახალი ისტორია");
const unread=Function("language",eventSource.slice(eventSource.indexOf("const unreadForms="),eventSource.indexOf("const relativeFormatters="))+";return unreadLabel;")(()=>"uk");
for(const [locale,n,expected] of [
 ["uk",1,"1 непрочитане сповіщення"],["uk",2,"2 непрочитані сповіщення"],["uk",5,"5 непрочитаних сповіщень"],["uk",21,"21 непрочитане сповіщення"],
 ["pl",1,"1 nieprzeczytane powiadomienie"],["pl",22,"22 nieprzeczytane powiadomienia"],["pl",12,"12 nieprzeczytanych powiadomień"],
 ["en",1,"1 unread notification"],["de",2,"2 ungelesene Benachrichtigungen"],["fr",2,"2 notifications non lues"],["it",1,"1 notifica non letta"],["ka",5,"5 წაუკითხავი შეტყობინება"],["bg",2,"2 непрочетени известия"]
])assert.equal(unread(n,locale),expected);



const read=async code=>JSON.parse(await readFile("assets/i18n/"+code+".json","utf8"));
const uk=await read("uk");
const en=await read("en");
const codes=["pl","de","fr","it","ka","bg"];
const cookiesMarkup=await readFile("cookies.html","utf8");
const commerceMarkup=await readFile("commerce.html","utf8");
assert.ok(!cookiesMarkup.includes("Збереження обраної української або англійської мови"),
 "Cookies must not imply VATRA offers only two language options");
assert.ok(commerceMarkup.includes("ручну модерацію VATRA")&&commerceMarkup.includes("До схвалення"),
 "Marketplace rules must state manual approval before listings become public");
for(const [code,dictionary] of [["uk",uk],["en",en]]){
 const notice=dictionary.__pages.cookies.nodes.n65.text["0"];
 const process=dictionary.__pages.commerce.nodes["copy-appeals"].text["0"];
 assert.ok(notice&&!/обраної української або англійської|selected Ukrainian or English/.test(notice),
  code+": cookie language description must remain future-proof");
 assert.ok(code==="uk"?process.includes("«На перевірці»")&&process.toLowerCase().includes("модератор"):
  process.includes("Pending review")&&process.includes("moderator"),
  code+": marketplace moderation copy must describe decision before publication");
}

const privacyHtml=await readFile("privacy.html","utf8");
assert.ok(!/\bGDPR\b|\bFacebook\b/i.test(privacyHtml),
 "VATRA privacy HTML must not contain imported platform notices");
for(const [locale,catalog] of [["uk",uk],["en",en]]){
 const nodes=catalog.__pages.privacy.nodes;
 assert.ok(!/\bGDPR\b|\bFacebook\b/i.test(JSON.stringify(nodes)),
  locale+": privacy translations must be specific to VATRA");
 for(const name of ["Supabase","GitHub Pages","Cloudflare Turnstile","jsDelivr"]){
  assert.ok(nodes.n67.text["0"].includes(name),locale+": missing data provider "+name);
 }
 assert.ok(nodes.n69.text["0"].includes("Frankfurt")||nodes.n69.text["0"].includes("Франкфурт"),
  locale+": missing Supabase project region");
}

const targetPages=Object.keys(uk.__pages);
// Newly introduced legal material is live only in UK/EN. Other locales remain disabled pending legal translation.
const pendingLegalPages=new Set();
const pendingLegalTermsKeys=new Set();
const pendingLegalReaderKeys=new Set();
const retiredBindingsByPage={};
assert.ok(uk.__pages.commerce&&en.__pages.commerce,"Published commerce page requires both active locales");
const activePages=["index","404","feed","profile","offline","verify",
 "create-account","forgot","reset","terms","privacy","cookies","maintenance","commerce","documents","rules","verification"];
const dynamicKeys=Object.keys(en).filter(key=>key!=="__pages");
// Account sign-in, validation, recovery, connection, post and session status
// messages must be localized as one coherent release batch across all six languages.
const criticalStart=dynamicKeys.indexOf("Зачекайте…");
const criticalEnd=dynamicKeys.indexOf("Зміна email до підтвердження створить інший акаунт. Початковий непідтверджений акаунт не зміниться.");
assert.ok(criticalStart>=0&&criticalEnd>criticalStart,"Missing dynamic status anchors in reference dictionary");
const criticalMessages=dynamicKeys.slice(criticalStart,criticalEnd+1);
// The retired "Учасник VATRA" alias was removed in favor of the shared user label.
assert.equal(criticalMessages.length,73,"Unexpected change in high-priority auth/status message set");
assert.ok(!Object.hasOwn(en,"Учасник VATRA")&&en["Користувач VATRA"]==="VATRA user",
 "Account fallback must use the canonical VATRA user label");
for(const code of codes){
 const dictionary=await read(code);
 assert.ok(!Object.hasOwn(dictionary,"Учасник VATRA")&&typeof dictionary["Користувач VATRA"]==="string"&&dictionary["Користувач VATRA"].trim(),
  code+": canonical user label must replace the retired member alias");
}
// All first-visit Vatryk tour steps, controls, hints and milestone states
// should be translated together, without partial Ukrainian tutorial content.
const tourStart=dynamicKeys.indexOf("Твоя стрічка");
const tourEnd=dynamicKeys.indexOf("Поділися моментом у короткій історії. Історії зникають через 24 години.");
assert.ok(tourStart>=0&&tourEnd>=tourStart,"Missing tour anchors in reference dictionary");
const tourMessages=dynamicKeys.slice(tourStart,tourEnd+1);
assert.equal(tourMessages.length,67,"Unexpected change in Vatryk tour translation group");


const langJs=await readFile("assets/js/lang.js","utf8");
const socialShell=await readFile("assets/js/social-shell.js","utf8");
const socialShellKeys=[
 "Зрозуміло",
 "Цей розділ готується до запуску у VATRA. Поки він не має активних даних або повідомлень.",
 "Перегляд історії",
 "Закрити",
 "Результати пошуку",
 "Очистити пошук",
 "Шукаємо у VATRA…",
 "Люди",
 "Публікації",
 "Медіапублікація",
 "Дописи спільнот",
 "Стрічка VATRA",
 "Збігів немає. Спробуйте інший запит.",
 "Показати всі результати",
 "Не вдалося виконати пошук.",
 "Готово",
 "Редагувати",
 "Історія запитів",
 "Назад до VATRA",
 "Шукати: ",
 "Видалити пошук: ",
 "Немає збігів в історії",
 "Історія пошуку порожня",
 "Нещодавні",
 "Очистити всю історію",
 "Історії",
 "Меню акаунта",
 "Кількість запитів: {count}",
 "Ваша історія"
];
assert.ok(socialShell.includes("window.VATRA_LANGUAGE?.translate?.(uk)")&&
 socialShell.includes("const t=tr;")&&
 socialShell.includes('tr("Кількість запитів: {count}","Searches: {count}")')&&
 socialShell.includes("window.VATRA_LANGUAGE.ready.then(boot)"),
 "Shared social shell must localize controls after loading the matching catalog");
for(const key of socialShellKeys){
 assert.ok(typeof en[key]==="string"&&en[key].trim(),
  "English social-shell translation missing: "+key);
}

const giftRuntime=await readFile("assets/js/gifts.js","utf8");
const giftViewerRuntime=await readFile("assets/js/gift-viewer.js","utf8");
const giftCatalogueRuntime=await readFile("assets/js/gift-catalog.js","utf8");
const giftsMarkup=await readFile("gifts.html","utf8");
const giftKeys=[
 "У колекції",
 "Безкоштовний",
 "У цій колекції поки немає подарунків.",
 "Подарунки",
 "Не вдалося завантажити колекцію.",
 "Не вдалося відкрити подарунки. Оновіть сторінку.",
 "Перший вогник",
 "Перший вогник VATRA — знак початку вашої історії. Його отримує кожен, хто приєднався до VATRA.",
 "Привітальний подарунок",
 "Закрити подарунок",
 "Стрічка",
 "Техпідтримка",
 "← На профіль",
 "КОЛЕКЦІЯ VATRA",
 "Подарунки",
 "Збирайте особливі подарунки та зберігайте теплі моменти.",
 "Мої",
 "Безкоштовні"
];
assert.equal(giftKeys.length,18,"Unexpected gifts translation key count");
for(const source of [giftRuntime,giftViewerRuntime]){
 assert.ok(source.includes("window.VATRA_LANGUAGE?.translate?.(uk)")&&
  source.includes('const language=()=>window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";')&&
  !source.includes('const en=()=>document.documentElement.lang==="en";'),
  "Gift cards and gift viewer must use a shared locale dictionary");
}
for(const key of giftKeys){
 assert.ok(typeof en[key]==="string"&&en[key].trim(),
  "Missing English gift translation: "+key);
 assert.ok(giftRuntime.includes(key)||giftViewerRuntime.includes(key)||
  giftCatalogueRuntime.includes(key)||
  giftsMarkup.includes('data-social-uk="'+key+'"'),
  "Gift translation has no source reference: "+key);
}

const postMediaRuntime=await readFile("assets/js/post-media.js","utf8");
assert.ok(postMediaRuntime.includes("window.VATRA_LANGUAGE?.translate?.(uk)")&&
 postMediaRuntime.includes('const language=()=>window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";')&&
 !postMediaRuntime.includes('const tr=(uk,en)=>document.documentElement.lang==="en"?en:uk;'),
 "Post media must use the shared locale dictionary");
// Read labels from actual post media controls, including aria and error strings.
const postMediaKeys=[...new Set([...postMediaRuntime.matchAll(/\b(?:tr|translate)\(\s*("(?:\\.|[^"\\])*")\s*,\s*("(?:\\.|[^"\\])*")\s*\)/g)]
 .map(match=>JSON.parse(match[1])))];
assert.equal(postMediaKeys.length,55,"Post media runtime includes retry, photo controls and video preparation");
for(const key of ["Виберіть відео до 50 МБ.","Не вдалося обробити відео. Спробуйте менший або інший файл.","Виберіть JPEG, PNG, WebP або відео."])assert.ok(postMediaKeys.includes(key),"Missing video preparation label: "+key);
for(const key of ["Фотографія з публікації","Відкрити оригінал"])assert.ok(postMediaKeys.includes(key),"Missing photo viewer label: "+key);
for(const key of ["Редагувати опис","Введіть опис","Зберегти","Скасувати","Показати більше","Показати менше"])assert.ok(postMediaKeys.includes(key),"Missing description label: "+key);
for(const key of ["Масштаб фотографії","Наблизити","Віддалити","Показати менше"])assert.ok(postMediaKeys.includes(key),"Missing zoom label: "+key);
assert.ok(postMediaKeys.includes("Повторити"),"Media retry action must be translated");
for(const key of postMediaKeys){
 assert.ok(typeof en[key]==="string"&&en[key].trim(),
  "English post media translation missing: "+key);
 assert.equal(en[key].endsWith(" "),key.endsWith(" "),
  "English post media prefix whitespace mismatch: "+key);
}
const postInteractionsRuntime=await readFile("assets/js/post-interactions.js","utf8");
assert.ok(postInteractionsRuntime.includes("window.VATRA_LANGUAGE?.translate?.(uk)")&&
 postInteractionsRuntime.includes('const language=()=>window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";')&&
 postInteractionsRuntime.includes('dateLocales[language()]||"uk-UA"')&&
 !postInteractionsRuntime.includes('const tr=(uk,en)=>document.documentElement.lang==="en"?en:uk;'),
 "Post interaction controls and dates must use the selected locale");
const postEngagementKeys=[
 "Для друзів",
 "Лише я",
 "Учасники спільноти",
 "Публічно",
 "Дії з публікацією",
 "Керування публікацією",
 "Архівувати",
 "Взаємодія з публікацією",
 "Подобається",
 "Коментарі",
 "Поділитися",
 "Зберегти",
 "Прибрати зі збереженого",
 "Не вдалося змінити збереження.",
 "Не вдалося змінити збереження. Спробуйте ще раз.",
 "Не вдалося змінити вподобання."
];
assert.equal(postEngagementKeys.length,16,"Unexpected count of engagement translations");
for(const key of postEngagementKeys){
 assert.ok(postInteractionsRuntime.includes(key)&&typeof en[key]==="string"&&en[key].trim(),
  "Missing English post engagement string: "+key);
}
const communityRuntime=(await Promise.all(["community-core","communities","club"].map(name=>readFile("assets/js/"+name+".js","utf8")))).join("\n");
const communityPages=[
 await readFile("communities.html","utf8"),
 await readFile("club.html","utf8")
];
const communityKeys=[
 "Не вдалося відкрити VATRA",
 "Не вдалося відкрити сторінку. Оновіть її.",
 "Спільноти",
 "Назва: 3–80 символів. Опис: до 1200 символів.",
 "Створення спільноти…",
 "Не вдалося створити спільноту. Повторіть спробу.",
 "Без опису",
 "За цим запитом спільнот не знайдено.",
 "Спільнот поки немає. Створіть першу!",
 "Не вдалося завантажити список спільнот.",
 "Відписатися",
 "Підписатися",
 "У спільноті ще немає дописів. Створіть перший!",
 "Підпишіться на спільноту, щоб читати її дописи.",
 "Не вдалося завантажити публікації.",
 "Не вдалося перевірити підписку.",
 "Не вдалося змінити підписку.",
 "Додайте текст, фото або відео (до 20000 символів).",
 "Не вдалося опублікувати допис.",
 "Спільноту не знайдено",
 "Ця спільнота не існує або її видалено.",
 "Спільноту не знайдено",
 "Не вдалося завантажити спільноту.",
 "Опису поки немає.",
 "Створити спільноту",
 "Назва спільноти",
 "Опис (необов’язково)",
 "Створити",
 "Усі спільноти",
 "Спільнота",
 "Про спільноту",
 "Допис у спільноту",
 "Публікації спільноти",
 "Завантажити ще",
 "Допис у спільноті",
 "Ваш допис",
 "Фото / відео",
 "Прибрати файл",
 "Скасувати",
 "Опублікувати",
 "Наприклад, Українська музика",
 "Про що ваша спільнота?"
];
assert.equal(communityKeys.length,42,"Unexpected community localization key count");
assert.ok(communityRuntime.includes('const activeLocale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";')&&
 communityRuntime.includes("window.VATRA_LANGUAGE?.translate?.(uk)")&&
 communityRuntime.includes("element.textContent=t(element.dataset.communityUk,element.dataset.communityEn)")&&
 communityRuntime.includes("new Intl.DateTimeFormat(locale,{")&&
 !communityRuntime.includes('const english=document.documentElement.lang==="en";'),
 "Community controls and dates must use the selected locale");
for(const key of communityKeys){
 assert.ok(typeof en[key]==="string"&&en[key].trim(),
  "English community locale missing: "+key);
 assert.ok(communityRuntime.includes(key)||communityPages.some(html=>html.includes('data-community-uk="'+key+'"')),
  "Community translation key is no longer in source: "+key);
}

const composerRuntime=await readFile("assets/js/post-composer-ui.js","utf8");
const composerKeys=[
 "Новий пост",
 "Чернетки",
 "Мої чернетки на цьому пристрої",
 "Закрити редактор",
 "Додайте фото або відео",
 "Завантажити з пристрою",
 "Фото JPG, PNG, WebP або відео MP4, WebM",
 "Напишіть що-небудь…",
 "Налаштування публікації",
 "Перевірте допис та виберіть, хто його побачить.",
 "Публікація з’явиться одразу після натискання «Опублікувати».",
 "Ваші чернетки",
 "Чернетки зберігаються лише в цьому браузері. Фото та відео не зберігаються.",
 "ⓘ  Поради щодо публікації",
 "Діліться своїм, поважайте приватність інших та обирайте видимість допису перед публікацією.",
 "Зберегти чернетку",
 "Налаштування",
 "Без тексту",
 "Видалити чернетку",
 "Чернеток поки немає.",
 "Напишіть текст для збереження чернетки.",
 "Текст збережено. Доданий файл потрібно вибрати знову при публікації.",
 "Чернетку збережено в цьому браузері.",
 "Неможливо зберегти чернетку в цьому браузері."
];
assert.equal(composerKeys.length,24,"Unexpected composer translation key count");
assert.ok(composerRuntime.includes("window.VATRA_LANGUAGE?.translate?.(uk)")&&
 !composerRuntime.includes('const en=()=>document.documentElement.lang==="en";'),
 "Post composer must use the shared locale dictionary, not only UK/EN");
for(const key of composerKeys){
 assert.ok(typeof en[key]==="string"&&en[key].trim(),"Missing English composer label: "+key);
 assert.ok(composerRuntime.includes("t("+JSON.stringify(key)),
  "Composer no longer uses the localized key: "+key);
}

const friendsRuntime=await readFile("assets/js/friends.js","utf8");
const friendsKeys=[
 "Дію виконано, але список не оновився. Оновіть сторінку.",
 "Не вдалося виконати дію.",
 "Ваш друг у VATRA",
 "Хоче додатися до друзів",
 "Запит надіслано",
 "Прийняти",
 "Видалити з друзів",
 "Відхилити",
 "Скасувати запит",
 "За запитом нічого не знайдено.",
 "Друзів поки немає.",
 "Немає нових запитів у друзі.",
 "Немає надісланих запитів.",
 "Приватність друзів",
 "Друзі",
 "Списки друзів інших користувачів приватні.",
 "Не вдалося завантажити друзів.",
 "Не вдалося відкрити друзів. Оновіть сторінку."
];
assert.equal(friendsKeys.length,18,"Unexpected friend-area translation key count");
assert.ok(friendsRuntime.includes("window.VATRA_LANGUAGE?.translate?.(uk)")&&
 friendsRuntime.includes('const language=()=>window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";')&&
 !friendsRuntime.includes('const en=()=>document.documentElement.lang==="en";'),
 "Friend-page messages must use the active dictionary, not UK/EN branches");
for(const key of friendsKeys){
 assert.ok(typeof en[key]==="string"&&en[key].trim(),
  "English friend-page translation missing: "+key);
}

const notificationRuntime=await readFile("assets/js/notifications.js","utf8");
const notificationKeys=[
  "{name} хоче додатися до вас у друзі",
  "{name} прийняв вашу заявку в друзі",
  "{name} відхилив вашу заявку в друзі",
  "{name} вподобав вашу публікацію",
  "{name} вподобав ваш коментар",
  "{name} вподобав ваше фото профілю",
  "{name} вподобав ваш коментар під фото",
  "{name} прийняла вашу заявку в друзі",
  "{name} відхилила вашу заявку в друзі",
  "{name} вподобала вашу публікацію",
  "{name} вподобала ваш коментар",
  "{name} вподобала ваше фото профілю",
  "{name} вподобала ваш коментар під фото",
  "Вашу заявку в друзі прийнято: {name}",
  "Вашу заявку в друзі відхилено: {name}",
  "Вашу публікацію вподобано: {name}",
  "Ваш коментар вподобано: {name}",
  "Ваше фото профілю вподобано: {name}",
  "Ваш коментар під фото вподобано: {name}",
  "{name}: нова подія",
  "Сповіщення: {count} непрочитаних",
  "Користувач VATRA ID {id}",
  "Сторінка {page}",
  "Видалити сповіщення",
  "Акаунт видалено",
  "Акаунт заблоковано",
  "Сповіщень поки немає.",
  "Не вдалося завантажити сповіщення. Спробуйте ще раз.",
  "Ваші сповіщення",
  "Відкрити всі сповіщення",
  "Сповіщення",
  "Не вдалося завантажити сповіщення. Оновіть сторінку.",
  "Поки немає сповіщень",
  "Нові сповіщення з'являться тут.",
  "Налаштування сповіщень"
];
const interpolationTokens=value=>[...value.matchAll(/\{(name|count|page|id)\}/g)]
 .map(match=>match[1]).sort();
assert.ok(notificationKeys.length>=20,"Missing notification translation audit coverage");
assert.ok(notificationRuntime.includes("window.VATRA_LANGUAGE?.translate?.(uk)")&&
 notificationRuntime.includes("const notificationTemplates={")&&
 notificationRuntime.includes("const messageFor=(kind,name,form)=>")&&
 notificationRuntime.includes("const feminineEvents={")&&
 notificationRuntime.includes("const neutralEvents={")&&
 notificationRuntime.includes("format(text,en,{name:first})")&&
 notificationRuntime.includes("unreadLabel(n)")&&notificationRuntime.includes("new Intl.PluralRules(code)")&&
 notificationRuntime.includes('format("Користувач VATRA ID {id}"')&&
 notificationRuntime.includes('format("Сторінка {page}"')&&
 notificationRuntime.includes("const timeValue=date=>{")&&
 notificationRuntime.includes("const plural=(n,a,b,c)=>")&&
 notificationRuntime.includes('language()==="en"'),
 "Notification runtime must use dictionaries, interpolation and locale-aware dates");
for(const key of notificationKeys){
 assert.ok(typeof en[key]==="string"&&en[key].trim(),
  "English notification text missing: "+key);
 assert.deepEqual(interpolationTokens(en[key]),interpolationTokens(key),
  "English notification placeholder mismatch: "+key);
}

const feedRuntime=await readFile("assets/js/feed.js","utf8");
const profileRuntime=await readFile("assets/js/profile.js","utf8");
const socialPageKeys=["VATRA — Стрічка","У розробці","У мережі"];
for(const key of socialPageKeys){
 assert.ok(typeof en[key]==="string"&&en[key].trim(),
  "English Feed/profile shell translation missing: "+key);
}
for(const source of [feedRuntime,profileRuntime]){
 assert.ok(source.includes('const activeLocale=window.VATRA_LANGUAGE?.locale||document.documentElement.lang||"uk";')&&
  source.includes('element.textContent=t(element.dataset.socialUk,element.dataset.socialEn);')&&
  source.includes('const locale=dateLocales[activeLocale]||"uk-UA";')&&
  source.includes('t("VATRA — Стрічка","VATRA — Feed")'),
  "Feed/profile must apply translated shell controls and native date formats");
}
assert.ok(profileRuntime.includes('t("У мережі","Online")'),
 "Online presence label must be localized");

const verifyRuntime=await readFile("assets/js/verify.js","utf8");
const signupRuntime=await readFile("assets/js/create-account.js","utf8");
const verificationKeys=[
 "Підтвердження пошти не завершено",
 "Якщо пошту вже підтверджено, увійдіть за email і паролем. Інакше запросіть новий лист на пристрої реєстрації.",
 "Перейти до входу",
 "Вітаємо, {name}!"
];
for(const key of verificationKeys){
 assert.ok(typeof en[key]==="string"&&en[key].trim(),
  "English verification translation missing: "+key);
 assert.ok(verifyRuntime.includes('translate("'+key+'")'),
  "Verification message must come from locale dictionary: "+key);
}
assert.ok(verifyRuntime.includes('replace("{name}",name)'),
 "Localized named greeting must interpolate the displayed name");
const formSelectRuntime=await readFile("assets/js/form-select.js","utf8");
const signupHtml=await readFile("create-account.html","utf8");
const idRuntime=await readFile("assets/js/settings.js","utf8");
assert.ok(signupRuntime.includes('preferred_locale:window.VATRA_LANGUAGE?.locale||"uk"')&&
 signupRuntime.includes('VATRA_FORM_SELECT.fillBirthdays(')&&
 formSelectRuntime.includes('const locale=window.VATRA_LANGUAGE?.locale||"uk"')&&
 formSelectRuntime.includes('new Intl.DateTimeFormat(dateLocales[locale]||"uk-UA"')&&
 signupHtml.includes('assets/js/form-select.js')&&
 idRuntime.includes('VATRA_FORM_SELECT')&&
 ["uk-UA","en-US","pl-PL","de-DE","fr-FR","it-IT","ka-GE","bg-BG"].every(locale=>formSelectRuntime.includes(locale)),
 "Signup and VATRA ID must share locale-aware date names while signup retains preferred locale metadata");

const authRuntimeSource=await readFile("assets/js/auth-core.js","utf8");
const pendingPasswordLocaleKeys=[
 "Використайте щонайменше 12 символів.",
 "Використайте не більше 128 символів.",
 "Додайте малу латинську літеру (a–z).",
 "Додайте велику латинську літеру (A–Z).",
 "Додайте цифру (0–9).",
 "Додайте спеціальний символ (наприклад, ! або @).",
 "Вилучити збережений акаунт",
 "Введіть пароль.",
 "Встановіть новий пароль"
];
const signInRuntime=await readFile("assets/js/log-in.js","utf8");
const recoveryRuntime=await readFile("assets/js/recovery.js","utf8");
for(const key of pendingPasswordLocaleKeys){
 assert.ok(typeof en[key]==="string"&&en[key].trim(),
  "Missing English auth and recovery text: "+key);
}
for(const key of pendingPasswordLocaleKeys.slice(0,6)){
 assert.ok(authRuntimeSource.includes('return "'+key+'";'),
  "Password policy must return the untranslated source key: "+key);
}
assert.ok(signInRuntime.includes('translate("Вилучити збережений акаунт")')&&
 signInRuntime.includes('feedback("Введіть пароль.","error")'),
 "Saved account actions must use locale dictionaries");
assert.ok(recoveryRuntime.includes('translate("Повторити через")')&&
 recoveryRuntime.includes('translate("Встановіть новий пароль")'),
 "Recovery steps and countdown must use locale dictionaries");

const authRuntimeKeys=[
 "Виберіть новий пароль, який відрізняється від попереднього.",
 "Пароль не відповідає вимогам сервера. Перевірте правила під полем пароля.",
 "Створення акаунтів тимчасово недоступне."
];
assert.ok(langJs.includes('translate: raw => (typeof errors[raw] === "string" && errors[raw]) ? errors[raw] : raw'),
 "All prepared locales must use the same dynamic dictionary lookup");
for(const key of authRuntimeKeys){
 assert.ok(authRuntimeSource.includes('return "'+key+'";'),
  "Auth runtime must emit the Ukrainian translation key: "+key);
 assert.ok(typeof en[key]==="string"&&en[key].trim(),
  "English auth runtime translation is missing: "+key);
}


assert.ok(langJs.includes('supportedLanguages=["uk","en","pl","de","fr","it","ka","bg"]')&&
 langJs.includes("const validLanguage=value=>supportedLanguages.includes(value);"),
 "Language selection must accept only the eight fully published locales");
const pickerEntries=langJs.slice(langJs.indexOf("  const languages = ["),
 langJs.indexOf("  const flagGroups="));
const pickerCodes=[...pickerEntries.matchAll(/\["([a-z]{2})","[^"]+","[^"]+","[a-z]{2}"(,true)?\]/g)]
 .map(match=>({code:match[1],enabled:!!match[2]}));
assert.deepEqual(pickerCodes.map(item=>item.code),["uk","en",...codes],
 "Only eight requested language options may remain");
assert.deepEqual(pickerCodes.filter(item=>item.enabled).map(item=>item.code),["uk","en",...codes],
 "All eight verified languages must be selectable");
for(const code of codes){
 const dictionary=await read(code);
 assert.ok(!/GDPR|DSGVO|RGPD|RODO/i.test(JSON.stringify(dictionary.__pages?.privacy?.nodes?.n77?.text||{})),
  code+": pending privacy translation must not include obsolete EU notice");
 const status=dictionary.__translation_status;
 assert.deepEqual(status.translated_static_pages,activePages,
  code+": localized static page manifest must match all thirteen page catalogs");
 assert.equal(status.dynamic_strings_complete,true,
  code+": dynamic UI translations must be complete before launch");
 assert.equal(status.shared_catalog_complete,true,
  code+": all shared UK-source translation keys must be present before publishing");
 assert.equal(status.email_templates_complete,false,
  code+": untranslated Supabase email templates must not be marked ready");
 assert.equal(status.legal_review_complete,false,
  code+": legal translations require expert review before launch");
 assert.deepEqual(Object.keys(dictionary.__pages).sort(),[...activePages].sort(),
  code+": all 17 published page catalogs must be complete");
 let texts=0,unchanged=0;
 for(const page of activePages){
  const source=uk.__pages[page];
  const original=["terms","privacy","cookies"].includes(page)?{...source,nodes:Object.fromEntries(Object.entries(source.nodes).filter(([key])=>!pendingLegalReaderKeys.has(key)&&!(page==="terms"&&pendingLegalTermsKeys.has(key))))}:source;
  const localized=dictionary.__pages[page];
  assert.ok(localized,code+": missing "+page);
  assert.deepEqual(Object.keys(localized.meta||{}).sort(),Object.keys(original.meta||{}).sort(),
   code+": metadata keys mismatch on "+page);
  const retired=(retiredBindingsByPage[page]||[]);
 assert.deepEqual(Object.keys(localized.nodes||{}).filter(key=>!Object.prototype.hasOwnProperty.call(original.nodes,key)).sort(),retired.slice().sort(),
  code+": unpublished locale has unexpected retired bindings on "+page);
 assert.deepEqual(Object.keys(localized.nodes||{}).filter(key=>!retired.includes(key)).sort(),Object.keys(original.nodes||{}).sort(),
  code+": node keys mismatch on "+page);
  for(const [id,node] of Object.entries(original.nodes||{})){
   const translated=localized.nodes[id];
   for(const field of ["text","attrs"]){
    assert.deepEqual(Object.keys(translated[field]||{}).sort(),Object.keys(node[field]||{}).sort(),
     code+": missing "+page+" "+id+" "+field);
    for(const [attribute,sourceText] of Object.entries(node[field]||{})){
     const value=translated[field][attribute];
     assert.equal(typeof value,"string",code+": non-string "+page+"/"+id+"/"+attribute);
     assert.ok(value.trim(),code+": empty translation "+page+"/"+id+"/"+attribute);
     texts++;
     if(value.trim()===sourceText.trim())unchanged++;
    }
   }
  }
 }
 assert.ok(unchanged<texts*0.08,
  code+": too many strings remain in source language ("+unchanged+"/"+texts+")");
 let untranslatedTour=0;
 for(const source of tourMessages){
  const output=dictionary[source];
  assert.ok(typeof output==="string"&&output.trim(),
   code+": untranslated Vatryk tutorial text: "+source);
  if(output.trim()===source.trim())untranslatedTour++;
 }
 assert.ok(untranslatedTour<tourMessages.length*0.05,
  code+": too much Ukrainian text in Vatryk tutorial: "+untranslatedTour);
 let untranslatedCritical=0;
 for(const source of criticalMessages){
  const output=dictionary[source];
  assert.ok(typeof output==="string"&&output.trim(),
   code+": missing critical UI status: "+source);
  if(output.trim()===source.trim())untranslatedCritical++;
 }
 assert.ok(untranslatedCritical<criticalMessages.length*0.05,
  code+": account and status messages must not remain in Ukrainian: "+
   untranslatedCritical+"/"+criticalMessages.length);
 for(const key of [...authRuntimeKeys,...pendingPasswordLocaleKeys,...verificationKeys]){
  assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim()!==key,
   code+": auth/recovery runtime message not localized: "+key);
 }
 // Some short strings are legitimately identical in Ukrainian and another
 // language (for example Bulgarian "Готово"). Require presence here and use
 // the whole-dictionary untranslated-ratio gate below to catch omissions.
 for(const key of [...socialShellKeys,...socialPageKeys]){
  assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim(),
   code+": social-shell text missing: "+key);
 }
 for(const key of postEngagementKeys){
  assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim(),
   code+": missing post engagement translation: "+key);
 }
 for(const key of postMediaKeys){
  assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim(),
   code+": missing post media translation: "+key);
  assert.equal(dictionary[key].endsWith(" "),key.endsWith(" "),
   code+": post media prefix whitespace mismatch: "+key);
 }
 for(const key of giftKeys){
  assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim(),
   code+": missing gift translation: "+key);
 }
 for(const key of communityKeys){
  assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim(),
   code+": missing community locale: "+key);
 }
 for(const key of composerKeys){
  assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim(),
   code+": missing composer label: "+key);
 }
 for(const key of friendsKeys){
  assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim(),
   code+": missing friend-page message: "+key);
 }
 for(const key of notificationKeys){
  assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim(),
   code+": missing notification message: "+key);
  assert.deepEqual(interpolationTokens(dictionary[key]),interpolationTokens(key),
   code+": notification placeholder mismatch: "+key);
 }
 const missing=dynamicKeys.filter(key=>typeof dictionary[key]!=="string"||!dictionary[key].trim());
 assert.deepEqual(missing,[],code+": shared source key coverage must be complete");
 const covered=dynamicKeys.length;
 // Bulgarian shares these correctly translated words with Ukrainian.
 const identicalLocaleKeys=code==="bg"?new Set(["Звук","Село","Селище","Текст","Карпати","Ширина","Температура","Шум","Шрифт","Океан","Мед"]):new Set();
 const untranslated=dynamicKeys.filter(key=>dictionary[key].trim()===key.trim()&&!identicalLocaleKeys.has(key));
 assert.ok(untranslated.length<=8,
  code+": unexpectedly many shared phrases remain in Ukrainian: "+untranslated.join(" | "));
 for(const key of Object.keys(dictionary).filter(key=>!key.startsWith("__")))
  assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim(),
   code+": invalid shared translation for "+key);
 assert.deepEqual(targetPages.sort(),Object.keys(dictionary.__pages).sort(),
  code+": all static pages must be present in the catalog");
 console.log("VATRA "+code+": "+activePages.length+"/"+targetPages.length+
  " static page catalogs; "+texts+" UI fields; "+covered+"/"+dynamicKeys.length+
  " shared translation keys; locale-specific JavaScript, legal review and email templates pending");
}
console.log("VATRA eight-language page and dynamic locale integrity: OK; beta email templates excluded");

const clipsRuntime=await readFile("assets/js/clips.js","utf8");
const clipsDynamicKeys=[...new Set([...clipsRuntime.matchAll(/\bt\(\s*("(?:\\.|[^"\\])*")\s*,\s*("(?:\\.|[^"\\])*")/g)]
 .map(match=>JSON.parse(match[1])))];
assert.ok(clipsDynamicKeys.length>=28,"Clips localization coverage must include all dynamic controls");
for(const code of ["en",...codes]){
 const dictionary=code==="en"?en:await read(code);
 for(const key of clipsDynamicKeys)assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim(),
  code+": missing Clips translation: "+key);
}
console.log("VATRA Clips: complete dynamic label coverage in seven non-Ukrainian locales.");

const homeMarkup=await readFile("index.html","utf8");
for(const code of ["uk","en","pl","de","fr","it","ka","bg"]){
 const meta=(await read(code)).__pages.index.meta;
 assert.ok(meta.title.startsWith("VATRA — ")&&meta.title.length>15,code+": descriptive VATRA home title");
 assert.equal(meta["og:title"],meta.title);assert.equal(meta["twitter:title"],meta.title);
 assert.equal(meta["og:description"],meta.description);assert.equal(meta["twitter:description"],meta.description);
 if(code==="uk"){
  assert.ok(homeMarkup.includes("<title>VATRA</title>"));
  assert.ok(homeMarkup.includes('<meta name="description" content="'+meta.description+'">'));
 }
}

const photoEditorRuntime=await readFile("assets/js/photo-editor.js","utf8");
const photoEditorKeys=[...new Set([...photoEditorRuntime.matchAll(/\bt\(\s*("(?:\\.|[^"\\])*")\s*,\s*("(?:\\.|[^"\\])*")/g)].map(match=>JSON.parse(match[1])))];
assert.ok(photoEditorKeys.length>=60,"Photo editor dynamic labels missing from audit");
for(const code of ["en",...codes]){
 const dictionary=code==="en"?en:await read(code);
 for(const key of photoEditorKeys)assert.ok(typeof dictionary[key]==="string"&&dictionary[key].trim(),code+": missing photo editor translation: "+key);
 assert.notEqual(dictionary["Інтенсивність"],dictionary["Непрозорість"],code+": opacity and intensity must be distinct controls");
}
console.log("VATRA photo editor: "+photoEditorKeys.length+" labels covered in seven non-Ukrainian locales.");
