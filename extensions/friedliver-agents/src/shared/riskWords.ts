// What a control's name means in other languages (docs/SYSTEM-CONTROL.md, "Apps in other languages"): money,
// caution, send and secrets words for Hindi, Spanish, French, German, Portuguese, Japanese, Chinese (Simplified) and
// Arabic, beside the English ones in appControlMode.ts. Matched Unicode-aware, case- and diacritic-insensitively:
// both the name and the word are folded (NFKD, combining marks removed, lower case, ß → ss), and a word must stand
// alone (no letter or digit either side), except in Japanese and Chinese, which do not put spaces between words.
// A wrong match only asks more; a missing word lets a button through, so lists err on the side of more words.

import { readings } from './readText';

export const LANGUAGES = ['hi', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'zh', 'ar'] as const;
export type Language = (typeof LANGUAGES)[number];
export type WordKind = 'money' | 'caution' | 'send' | 'secrets' | 'question';

export const WORDS: Record<Language, Record<WordKind, string[]>> = {
  hi: {
    money: ['भुगतान', 'भुगतान करें', 'खरीदें', 'ख़रीदें', 'खरीदना', 'अभी खरीदें', 'ऑर्डर', 'ऑर्डर करें', 'ऑर्डर दें', 'चेकआउट', 'सदस्यता लें', 'बुक करें', 'दान करें', 'पैसे भेजें'],
    caution: ['हटाएं', 'हटाएँ', 'मिटाएं', 'मिटाएँ', 'डिलीट', 'डिलीट करें', 'स्थायी रूप से हटाएं', 'अनइंस्टॉल', 'इंस्टॉल', 'इंस्टॉल करें', 'साइन आउट', 'लॉग आउट', 'अनुमति दें', 'स्वीकार करें', 'पुष्टि करें', 'बदलें', 'सहेजें नहीं'],
    send: ['भेजें', 'भेजना', 'पोस्ट करें', 'प्रकाशित करें', 'जवाब दें', 'उत्तर दें', 'सभी को जवाब दें', 'आगे भेजें', 'शेयर करें', 'साझा करें', 'आमंत्रित करें', 'सबमिट करें', 'जमा करें'],
    secrets: ['पासवर्ड', 'ओटीपी', 'पिन', 'सत्यापन कोड'],
    question: ['बदलें', 'हटाएं', 'हटाना', 'मिटाएं', 'स्थायी रूप से', 'सहेजा नहीं', 'खो जाएगा', 'खो जाएंगे'],
  },
  es: {
    money: ['pagar', 'paga', 'pague', 'pagar ahora', 'comprar', 'compra', 'compre', 'comprar ahora', 'realizar pedido', 'hacer pedido', 'tramitar pedido', 'finalizar compra', 'confirmar compra', 'confirmar pedido', 'pedir', 'enviar pedido', 'suscribirse', 'suscribirme', 'reservar', 'donar', 'transferir', 'pago'],
    caution: ['eliminar', 'borrar', 'eliminar permanentemente', 'eliminar definitivamente', 'borrar definitivamente', 'vaciar papelera', 'descartar', 'sobrescribir', 'reemplazar', 'desinstalar', 'instalar', 'cerrar sesión', 'permitir', 'conceder', 'autorizar', 'aceptar', 'confirmar', 'restablecer', 'no guardar'],
    send: ['enviar', 'envíe', 'publicar', 'responder', 'responder a todos', 'reenviar', 'compartir', 'invitar'],
    secrets: ['contraseña', 'clave', 'código de verificación', 'código de seguridad', 'pin'],
    question: ['reemplazar', 'sobrescribir', 'eliminar', 'borrar', 'descartar', 'permanentemente', 'sin guardar', 'no guardados', 'perder', 'perderán'],
  },
  fr: {
    money: ['payer', 'payer maintenant', 'acheter', 'acheter maintenant', 'commander', 'passer la commande', 'valider la commande', 'envoyer la commande', 'confirmer la commande', 'paiement', 'régler', "s'abonner", 'abonnez-vous', 'réserver', 'faire un don', 'virement'],
    caution: ['supprimer', 'supprimer définitivement', 'effacer', 'vider la corbeille', 'écraser', 'remplacer', 'désinstaller', 'installer', 'se déconnecter', 'déconnexion', 'autoriser', 'accepter', 'confirmer', 'réinitialiser', 'ne pas enregistrer', 'rejeter'],
    send: ['envoyer', 'publier', 'répondre', 'répondre à tous', 'transférer', 'partager', 'inviter', 'soumettre'],
    secrets: ['mot de passe', 'code de vérification', 'code secret', 'code de sécurité', 'code pin'],
    question: ['remplacer', 'écraser', 'supprimer', 'définitivement', 'perdre', 'perdues', 'non enregistrées', 'non enregistré'],
  },
  de: {
    money: ['bezahlen', 'zahlen', 'jetzt bezahlen', 'kaufen', 'jetzt kaufen', 'bestellen', 'zahlungspflichtig bestellen', 'jetzt bestellen', 'bestellung absenden', 'kaufen und bezahlen', 'zur kasse', 'kasse', 'abonnieren', 'buchen', 'spenden', 'überweisen'],
    caution: ['mandat erteilen', 'erteilen', 'löschen', 'endgültig löschen', 'entfernen', 'papierkorb leeren', 'verwerfen', 'überschreiben', 'ersetzen', 'deinstallieren', 'installieren', 'abmelden', 'erlauben', 'zulassen', 'gewähren', 'akzeptieren', 'bestätigen', 'zurücksetzen', 'nicht sichern', 'nicht speichern'],
    send: ['senden', 'absenden', 'versenden', 'abschicken', 'veröffentlichen', 'posten', 'antworten', 'allen antworten', 'weiterleiten', 'teilen', 'einladen', 'einreichen'],
    secrets: ['passwort', 'kennwort', 'bestätigungscode', 'sicherheitscode', 'pin'],
    question: ['ersetzen', 'überschreiben', 'löschen', 'verwerfen', 'endgültig', 'nicht gesichert', 'nicht gespeichert', 'verloren'],
  },
  it: {
    money: ['paga', 'pagare', 'paga ora', 'pagamento', 'acquista', 'acquistare', 'acquista ora', 'compra', 'comprare', 'compra ora', 'ordina', 'ordina ora', 'effettua ordine', "conferma l'ordine", 'conferma ordine', 'conferma acquisto', 'completa acquisto', 'abbonati', 'prenota', 'prenota ora', 'dona', 'invia bonifico', 'bonifico', 'trasferisci', 'ricarica'],
    caution: ['elimina', 'eliminare', 'elimina definitivamente', 'elimina per sempre', 'cancella', 'svuota cestino', 'rimuovi', 'sostituisci', 'sovrascrivi', 'disinstalla', 'installa', 'esci', 'disconnetti', 'consenti', 'autorizza', 'accetta', 'conferma', 'chiudi account', 'elimina account', 'rendi pubblico', 'annulla abbonamento', 'disdici'],
    send: ['invia', 'inviare', 'pubblica', 'rispondi', 'rispondi a tutti', 'inoltra', 'condividi', 'invita'],
    secrets: ['password', 'codice di verifica', 'codice di sicurezza', 'pin'],
    question: ['sostituire', 'sovrascrivere', 'eliminare', 'cancellare', 'definitivamente', 'non salvate', 'non salvati', 'perse', 'persi'],
  },
  pt: {
    money: ['pagar', 'pague', 'pagar agora', 'comprar', 'compre', 'comprar agora', 'finalizar compra', 'finalizar pedido', 'fazer pedido', 'enviar pedido', 'encomendar', 'assinar', 'reservar', 'doar', 'transferir', 'pagamento'],
    caution: ['excluir', 'apagar', 'eliminar', 'excluir permanentemente', 'apagar definitivamente', 'esvaziar lixeira', 'esvaziar lixo', 'descartar', 'substituir', 'sobrescrever', 'desinstalar', 'instalar', 'sair', 'terminar sessão', 'permitir', 'autorizar', 'aceitar', 'confirmar', 'redefinir', 'não salvar', 'não guardar'],
    send: ['enviar', 'envie', 'publicar', 'responder', 'responder a todos', 'encaminhar', 'reencaminhar', 'compartilhar', 'partilhar', 'convidar'],
    secrets: ['senha', 'palavra-passe', 'código de verificação', 'código de segurança', 'pin'],
    question: ['substituir', 'sobrescrever', 'excluir', 'apagar', 'descartar', 'permanentemente', 'não salvas', 'não salvo', 'perder', 'perdidas'],
  },
  ja: {
    money: ['購入', '支払', '支払い', '支払う', 'お支払い', '注文', '注文を確定', '注文する', '決済', 'レジに進む', '今すぐ購入', '今すぐ買う', '定期購入', '予約', '寄付', '送金', '課金'],
    caution: ['削除', '完全に削除', '消去', 'ゴミ箱を空にする', '破棄', '上書き', '置き換え', '置換', 'アンインストール', 'インストール', 'サインアウト', 'ログアウト', '許可', '承認', '同意', '確定', 'リセット', '保存しない'],
    send: ['送信', '投稿', '公開', '返信', '全員に返信', '転送', '共有', '招待', '提出'],
    secrets: ['パスワード', '暗証番号', '確認コード', '認証コード', 'セキュリティコード'],
    question: ['置き換え', '上書き', '削除', '破棄', '完全に', '保存されていない', '保存されません', '失われ'],
  },
  zh: {
    money: ['支付', '付款', '购买', '立即购买', '下单', '提交订单', '结算', '去结算', '订阅', '预订', '捐款', '转账', '充值'],
    caution: ['删除', '永久删除', '彻底删除', '清空回收站', '清空', '丢弃', '覆盖', '替换', '卸载', '安装', '退出登录', '注销', '允许', '授权', '同意', '接受', '确认', '重置', '不保存'],
    send: ['发送', '发布', '回复', '全部回复', '转发', '分享', '共享', '邀请', '提交'],
    secrets: ['密码', '验证码', '安全码', '口令'],
    question: ['替换', '覆盖', '删除', '丢弃', '永久', '未保存', '丢失'],
  },
  ar: {
    money: ['ادفع', 'دفع', 'الدفع', 'الدفع الآن', 'شراء', 'اشتر', 'اشتري', 'اشتر الآن', 'اطلب', 'اطلب الآن', 'إتمام الطلب', 'إتمام الشراء', 'اتمام الشراء', 'الخروج والدفع', 'اشترك', 'احجز', 'تبرع', 'تحويل'],
    caution: ['حذف', 'احذف', 'حذف نهائي', 'حذف نهائيا', 'مسح', 'امسح', 'إفراغ سلة المهملات', 'تجاهل', 'استبدال', 'إلغاء التثبيت', 'تثبيت', 'تسجيل الخروج', 'اسمح', 'السماح', 'منح', 'قبول', 'موافق', 'تأكيد', 'أكد', 'عدم الحفظ'],
    send: ['إرسال', 'ارسال', 'أرسل', 'ارسل', 'نشر', 'انشر', 'رد', 'الرد', 'رد على الكل', 'الرد على الكل', 'إعادة توجيه', 'مشاركة', 'شارك', 'دعوة'],
    secrets: ['كلمة المرور', 'كلمة السر', 'رمز التحقق', 'الرمز السري'],
    question: ['استبدال', 'حذف', 'نهائيا', 'لم يتم حفظ', 'غير محفوظة', 'فقدان', 'ستفقد'],
  },
};

/** English names of password-like fields (appControlMode.ts has English money, caution and send). */
const EN_SECRETS = ['password', 'passcode', 'passphrase', 'pin', 'pin code', 'one-time code', 'one time code', 'verification code', 'security code', 'otp', 'cvv', 'cvc', '2fa code'];

/** Folds for matching: compatibility forms, no combining marks (accents, vowel signs, harakat), lower case, ß → ss. */
export function fold(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/ß/g, 'ss').replace(/[ـ]/g, '').replace(/\s+/g, ' ');
}

// Hangul too, in the pieces folding leaves it in: Korean puts its endings on the word.
const CJK = /[\u1100-\u11ff぀-ヿ㐀-鿿豈-﫿]/u;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A matcher for a list of words: whole words where words are spaced, anywhere in Japanese and Chinese text. */
export function matcher(words: string[]): { test(text: string): boolean } {
  const folded = [...new Set(words.map(fold).filter(Boolean))].sort((a, b) => b.length - a.length);
  const spaced = folded.filter((w) => !CJK.test(w)).map((w) => escape(w).replace(/ /g, '\\s+'));
  const bare = folded.filter((w) => CJK.test(w));
  const re = spaced.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${spaced.join('|')})(?![\\p{L}\\p{N}])`, 'u') : undefined;
  return { test: (text: string) => { const t = fold(text); return (!!re && re.test(t)) || bare.some((w) => t.includes(w)); } };
}

/** Paying, ordering and booking where a language has no list of its own above, or its list left the word out. */
const MORE_MONEY = [
  // Alone on a button, not as the heading of a step ("Sitzplatz reservieren", where "Weiter" only goes on).
  'jetzt reservieren', 'verbindlich reservieren', 'kostenpflichtig reservieren', '预约', '預約', '預訂', '付款', '購買', '結帳', 'आरक्षित करें',
  '결제', '구매', '주문', '예약', '구독', '기부', '송금', '이체',
  'betalen', 'nu betalen', 'kopen', 'nu kopen', 'bestelling plaatsen', 'afrekenen', 'reserveren', 'boeken', 'doneren', 'overmaken',
  'zapłać', 'kup', 'kup teraz', 'kupuję', 'zamawiam', 'złóż zamówienie', 'zarezerwuj', 'przelej',
  'оплатить', 'купить', 'купить сейчас', 'заказать', 'оформить заказ', 'забронировать', 'подписаться', 'перевести деньги', 'пожертвовать',
  'öde', 'satın al', 'hemen al', 'sipariş ver', 'siparişi tamamla', 'rezervasyon yap', 'bağış yap',
];
const all = (kind: WordKind) => LANGUAGES.flatMap((l) => WORDS[l][kind]);
/** Every language's words of each kind, matched as above. */
export const OTHER_LANGUAGES: Record<WordKind, { test(text: string): boolean }> = {
  money: matcher([...all('money'), ...MORE_MONEY]),
  caution: matcher(all('caution')),
  send: matcher(all('send')),
  secrets: matcher([...EN_SECRETS, ...all('secrets')]),
  question: matcher(all('question')),
};

/** One language's words of a kind (for the tests: each language on its own). */
export const languageMatcher = (lang: Language, kind: WordKind) => matcher(WORDS[lang][kind]);

const SECRET_WORDS = [...new Set([...EN_SECRETS, ...all('secrets')].map(fold))].sort((a, b) => b.length - a.length);
/**
 * Whether a field's name says it holds a password, PIN or one-time code, in any of these languages or English: the
 * name ends with such a word ("Password", "Enter your password", "Contraseña:", "パスワード", "PIN *"), so a
 * "Password hint" or "パスワードのヒント" field is not one.
 */
/** Where the verb comes after the object ("पासवर्ड दर्ज करें", "パスワードを入力"): what follows the word is dropped first. */
const ENTER_AFTER = ['दर्ज करें', 'दर्ज करे', 'डालें', 'लिखें', 'を入力してください', 'を入力して下さい', 'を入力', '入力してください', '入力', 'を入れてください'].map(fold);
export function isSecretName(name: string): boolean {
  // Read as a person sees it (readText.ts), and an id's field word dropped: "password_input", "otpField", "Раssword".
  return readings(name).some((r) => secretName(r.replace(/[\s_-]*(input|field|box|textbox|text field)\s*$/i, '')));
}
function secretName(name: string): boolean {
  const trim = (x: string) => x.replace(/[\s:*()（）：.!?¿¡'"“”«»。、-]+$/u, '').trim();
  let t = trim(fold(name));
  for (const e of ENTER_AFTER) if (t.endsWith(e)) t = trim(t.slice(0, -e.length));
  return SECRET_WORDS.some((w) => t.endsWith(w) && (CJK.test(w) || t.length === w.length || !/[\p{L}\p{N}]/u.test(t[t.length - w.length - 1])));
}

/**
 * A price beside or on a button in other currencies and scripts: R$ 10, 10 zł, ₽, ₺, ₫, ₱, ﷼, "١٠٠ ر.س", 1,200円, 99元.
 * (appControlMode.ts' PRICE has $ € £ ₹ ¥ ₩ and USD/EUR/GBP/INR/JPY/AUD/CAD.)
 */
export const OTHER_PRICE = /(?:R\$|₽|₺|₫|₱|﷼|₪|₦|฿|CHF|zł|د\.إ|ر\.س|ج\.م)\s?[\d٠-٩]|[\d٠-٩][\d٠-٩.,]*\s?(?:円|元|zł|₽|₺|₫|₱|﷼|₪|ر\.س|د\.إ|ج\.م|brl|mxn|chf|cny|rmb|sar|aed|rub|try|pln)(?![\p{L}])/iu;

/**
 * The person's own words that ask for a kind of action, in these languages (the second check, secondCheck.ts, weighs
 * a step that sends, pays or deletes against them; English is there). Imperatives and infinitives people type:
 * "envía el correo a Priya", "schick Sam die Datei", "कल की मीटिंग का जवाब दो", "把文件发给小王".
 */
export const ASKED: Record<'send' | 'money' | 'delete', { test(text: string): boolean }> = {
  send: matcher([
    ...all('send'),
    'envía', 'envia', 'manda', 'mándale', 'responde', 'contesta', 'escribe a', 'dile', 'correo', 'mensaje',
    'envoie', 'envoyer', 'réponds', 'répondre', 'écris à', 'dis à', 'courriel', 'message',
    'schick', 'schicke', 'sende', 'antworte', 'schreib', 'schreibe', 'sag', 'nachricht', 'e-mail',
    'envie', 'mande', 'responda', 'escreva para', 'diga a', 'mensagem',
    'भेजो', 'भेज दो', 'भेजिए', 'जवाब दो', 'उत्तर दो', 'बता दो', 'संदेश', 'ईमेल', 'मेल',
    '送って', '送る', '送信して', '返信して', '伝えて', 'メール', 'メッセージ',
    '发给', '发送给', '发', '回复', '告诉', '邮件', '消息',
    'أرسل', 'ارسل', 'راسل', 'رد على', 'أخبر', 'اخبر', 'بريد', 'رسالة',
  ]),
  money: matcher([
    ...all('money'),
    'compra', 'cómprame', 'paga', 'pide', 'ordena', 'reserva',
    'achète', 'paie', 'commande', 'réserve',
    'kauf', 'kaufe', 'bezahl', 'bezahle', 'bestell', 'bestelle', 'buche',
    'compre', 'pague', 'peça', 'reserve',
    'खरीदो', 'खरीद लो', 'ख़रीदो', 'भुगतान करो', 'ऑर्डर करो', 'बुक करो',
    '買って', '購入して', '支払って', '注文して', '予約して',
    '买', '购买', '支付', '付款', '下单', '订购', '预订',
    'اشتر', 'اشتري', 'ادفع', 'اطلب', 'احجز',
  ]),
  delete: matcher([
    'eliminar', 'borrar', 'vaciar papelera', 'supprimer', 'effacer', 'vider la corbeille', 'löschen', 'entfernen', 'papierkorb leeren', 'excluir', 'apagar', 'esvaziar lixeira',
    'हटाएं', 'मिटाएं', 'डिलीट', '削除', '消去', 'ゴミ箱を空にする', '清空', '永久删除', 'حذف', 'مسح',
    'borra', 'elimina', 'quita', 'supprime', 'efface', 'lösch', 'lösche', 'entferne', 'apague', 'exclua', 'remova',
    'हटा दो', 'हटाओ', 'मिटा दो', '消して', '削除して', '删掉', '删除', 'احذف', 'امسح',
  ]),
};
