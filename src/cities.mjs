// City names: the same city is written many ways ("תל אביב", "תל אביב יפו", "ת״א", "Tel Aviv-Yafo").
// Couriers pick areas from the official list; customers type the city freely at checkout.
// sameCity() compares them by a canonical key, so an order in "תל אביב" reaches couriers of "תל אביב יפו".

// First name of each group is the official name (as in the store's city list).
export const CITY_GROUPS = [
  ['תל אביב יפו', 'תל אביב', 'תל-אביב', 'תל אביב-יפו', 'ת"א', 'תא', 'יפו', 'Tel Aviv', 'Tel Aviv-Yafo', 'Tel Aviv Yafo', 'Tel-Aviv', 'TLV', 'Jaffa', 'Yafo'],
  ['ירושלים', 'Jerusalem', 'Yerushalayim'],
  ['חיפה', 'Haifa'],
  ['ראשון לציון', 'ראשל"צ', 'ראשון', 'Rishon LeZion', 'Rishon Lezion', 'Rishon Le Zion', 'Rishon Letsiyon'],
  ['פתח תקווה', 'פתח תקוה', 'פ"ת', 'Petah Tikva', 'Petach Tikva', 'Petah Tiqwa', 'Petah Tikvah'],
  ['אשדוד', 'Ashdod'], ['נתניה', 'Netanya', 'Natanya'], ['באר שבע', 'ב"ש', 'Beer Sheva', "Be'er Sheva", 'Beersheba', 'Beer-Sheva'],
  ['חולון', 'Holon'], ['בני ברק', 'Bnei Brak', 'Bne Brak'], ['רמת גן', 'Ramat Gan'], ['בת ים', 'Bat Yam'],
  ['אשקלון', 'Ashkelon'], ['רחובות', 'Rehovot'], ['הרצליה', 'Herzliya', 'Herzliyya', 'Herzelia'], ['כפר סבא', 'Kfar Saba', 'Kfar Sava'],
  ['חדרה', 'Hadera'], ['מודיעין מכבים רעות', 'מודיעין', 'Modiin', "Modi'in", 'Modiin Maccabim Reut'], ['רעננה', 'Raanana', "Ra'anana"],
  ['גבעתיים', 'Givatayim', "Giv'atayim"], ['הוד השרון', 'Hod Hasharon'], ['רמת השרון', 'Ramat Hasharon'], ['נס ציונה', 'Ness Ziona', 'Nes Ziona'],
  ['ראש העין', "Rosh Ha'ayin", 'Rosh Haayin'], ['קריית אתא', 'קרית אתא', 'Kiryat Ata'], ['קריית גת', 'קרית גת', 'Kiryat Gat'],
  ['קריית שמונה', 'קרית שמונה', 'Kiryat Shmona'], ['קריית ביאליק', 'קרית ביאליק', 'Kiryat Bialik'], ['קריית מוצקין', 'קרית מוצקין', 'Kiryat Motzkin'],
  ['קריית ים', 'קרית ים', 'Kiryat Yam'], ['קריית אונו', 'קרית אונו', 'Kiryat Ono'], ['קריית מלאכי', 'קרית מלאכי', 'Kiryat Malakhi'],
  ['נהריה', 'Nahariya', 'Nahariyya'], ['עכו', 'Akko', 'Acre'], ['טבריה', 'Tiberias', 'Tveria'], ['נצרת', 'Nazareth'], ['נוף הגליל', 'Nof HaGalil'],
  ['עפולה', 'Afula'], ['אילת', 'Eilat'], ['יבנה', 'Yavne', 'Yavneh'], ['לוד', 'Lod'], ['רמלה', 'Ramla'], ['אור יהודה', 'Or Yehuda'],
  ['יהוד מונוסון', 'יהוד', 'Yehud', 'Yehud-Monosson'], ['גבעת שמואל', "Giv'at Shmuel", 'Givat Shmuel'], ['בית שמש', 'Beit Shemesh'],
  ['אלעד', 'Elad'], ['כרמיאל', 'Karmiel'], ['זכרון יעקב', "Zikhron Ya'akov", 'Zichron Yaakov'], ['קיסריה', 'Caesarea'], ['אריאל', 'Ariel'],
  ['מעלה אדומים', "Ma'ale Adumim", 'Maale Adumim'], ['ביתר עילית', 'Beitar Illit'], ['דימונה', 'Dimona'], ['שדרות', 'Sderot'],
  ['נתיבות', 'Netivot'], ['אופקים', 'Ofakim'], ['כפר יונה', 'Kfar Yona'], ['אבן יהודה', 'Even Yehuda'], ['קדימה צורן', 'קדימה', 'Kadima Zoran'],
  ['גני תקווה', 'Ganei Tikva'], ['אור עקיבא', 'Or Akiva'], ['פרדס חנה כרכור', 'פרדס חנה', 'Pardes Hanna'], ['טירת כרמל', 'Tirat Carmel'],
  ['נשר', 'Nesher'], ['מגדל העמק', 'Migdal HaEmek'], ['צפת', 'Safed', 'Tzfat'], ['שוהם', 'Shoham'], ['באר יעקב', "Be'er Ya'akov", 'Beer Yaakov'],
  ['גדרה', 'Gedera'], ['מזכרת בתיה', 'Mazkeret Batya'], ['אזור', 'Azor'], ['סביון', 'Savyon'], ['כפר קאסם', 'Kafr Qasim'],
];
// Lower-case, no spaces / quotes / dashes / dots, "קרית" spelled "קריית", "וו" -> "ו" (תקווה = תקוה).
export function cityKey(s) {
  return String(s || '').toLowerCase().normalize('NFKC')
    .replace(/[\s"'`״׳\-–_.,()]/g, '').replace(/קרית/g, 'קריית').replace(/וו/g, 'ו');
}
const ALIAS = new Map();
for (const g of CITY_GROUPS) { const k = cityKey(g[0]); for (const n of g) ALIAS.set(cityKey(n), k); }
export const canonCity = (s) => { const k = cityKey(s); return ALIAS.get(k) || k; };
export function sameCity(a, b) {
  const x = canonCity(a), y = canonCity(b);
  if (!x || !y) return false;
  if (x === y) return true;
  // "תל אביב" vs "תל אביב יפו" style: one name is the start of the other (long enough to be safe).
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.length >= 5 && l.startsWith(s);
}
// English name for a Hebrew city (for autocomplete in Latin letters).
export function cityEnglish(he) {
  const k = canonCity(he);
  const g = CITY_GROUPS.find((x) => cityKey(x[0]) === k);
  return g ? g.filter((n) => /[a-z]/i.test(n)) : [];
}
