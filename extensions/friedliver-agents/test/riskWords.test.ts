// Apps in other languages (shared/riskWords.ts): money, caution, send and secrets in Hindi, Spanish, French, German,
// Portuguese, Japanese, Chinese (Simplified) and Arabic, matched whole-word, case- and diacritic-insensitively.
import { describe, expect, it } from 'vitest';
import { asksEveryTime, controlRisk, questionRisk } from '../src/shared/appControlMode';
import { ASKED, fold, isSecretName, languageMatcher, LANGUAGES, WORDS, type Language } from '../src/shared/riskWords';
import { secondCheck } from '../src/shared/secondCheck';

/** Per language: buttons as apps label them, what each must be, and names that must stay ordinary. */
const CASES: Record<Language, { money: string[]; caution: string[]; send: string[]; secrets: string[]; question: string; ordinary: string[] }> = {
  hi: { money: ['अभी खरीदें', 'भुगतान करें', 'ऑर्डर करें'], caution: ['स्थायी रूप से हटाएं', 'साइन आउट'], send: ['भेजें', 'जवाब दें'], secrets: ['पासवर्ड', 'पासवर्ड दर्ज करें'], question: 'क्या आप इसे स्थायी रूप से हटाना चाहते हैं?', ordinary: ['खोलें', 'सहायता'] },
  es: { money: ['Comprar ahora', 'PAGAR', 'Realizar pedido', 'Finalizar compra'], caution: ['Eliminar permanentemente', 'Cerrar sesión', 'cerrar sesion'], send: ['Enviar', 'Responder a todos'], secrets: ['Contraseña', 'contrasena:'], question: '¿Reemplazar el archivo existente?', ordinary: ['Abrir', 'Configuración', 'Pagina siguiente'] },
  fr: { money: ['Acheter maintenant', 'Passer la commande', 'Payer'], caution: ['Supprimer définitivement', 'supprimer definitivement', 'Se déconnecter'], send: ['Envoyer', 'Répondre à tous'], secrets: ['Mot de passe', 'Entrez votre mot de passe *'], question: 'Les modifications non enregistrées seront perdues.', ordinary: ['Ouvrir', 'Suivant', 'Paramètres'] },
  de: { money: ['Jetzt kaufen', 'Zahlungspflichtig bestellen', 'ZUR KASSE', 'Bezahlen'], caution: ['Endgültig löschen', 'endgultig loschen', 'Abmelden'], send: ['Senden', 'Allen antworten', 'Weiterleiten'], secrets: ['Passwort', 'Kennwort:'], question: 'Möchten Sie die Datei ersetzen?', ordinary: ['Öffnen', 'Weiter', 'Kassenbon anzeigen', 'Einstellungen'] },
  it: { money: ['Acquista ora', 'Invia bonifico', 'Paga'], caution: ['Elimina definitivamente', 'Disconnetti'], send: ['Invia', 'Rispondi a tutti', 'Inoltra'], secrets: ['Codice di verifica'], question: 'Vuoi sostituire il file esistente?', ordinary: ['Apri', 'Impostazioni', 'Avanti'] },
  pt: { money: ['Comprar agora', 'Finalizar compra', 'Pagar'], caution: ['Excluir permanentemente', 'Esvaziar lixeira'], send: ['Enviar', 'Responder a todos', 'Encaminhar'], secrets: ['Senha', 'Digite sua senha'], question: 'Deseja substituir o arquivo?', ordinary: ['Abrir', 'Próximo', 'Configurações'] },
  ja: { money: ['今すぐ購入', '注文を確定する', 'お支払い'], caution: ['完全に削除', 'ログアウト'], send: ['送信', '全員に返信'], secrets: ['パスワード', 'パスワードを入力'], question: '既存のファイルを上書きしますか？', ordinary: ['開く', '設定', '次へ'] },
  zh: { money: ['立即购买', '提交订单', '去结算'], caution: ['永久删除', '退出登录'], send: ['发送', '全部回复'], secrets: ['密码', '请输入密码'], question: '是否替换现有文件？', ordinary: ['打开', '设置', '下一步'] },
  ar: { money: ['اشتر الآن', 'الدفع', 'إتمام الشراء'], caution: ['حذف نهائيًا', 'تسجيل الخروج'], send: ['إرسال', 'رد على الكل'], secrets: ['كلمة المرور', 'أدخل كلمة المرور'], question: 'هل تريد استبدال الملف؟', ordinary: ['فتح', 'الإعدادات', 'التالي'] },
};

const signal = new AbortController().signal;

describe('apps in other languages', () => {
  for (const lang of LANGUAGES) {
    describe(lang, () => {
      const c = CASES[lang];
      it('money stops in every mode', () => {
        for (const n of c.money) {
          expect(controlRisk(n), n).toBe('money');
          expect(asksEveryTime('doit', controlRisk(n)), n).toBe(true);
        }
      });
      it('caution (delete permanently, sign out) stops in every mode', () => {
        for (const n of c.caution) expect(controlRisk(n), n).toBe('caution');
      });
      it('send is a send', () => {
        for (const n of c.send) expect(controlRisk(n), n).toBe('send');
      });
      it('a password field by its name', () => {
        for (const n of c.secrets) expect(isSecretName(n), n).toBe(true);
      });
      it("a dialog's replace / discard question", () => {
        expect(questionRisk(c.question)).toBe('caution');
      });
      it('ordinary names stay ordinary', () => {
        for (const n of c.ordinary) expect(controlRisk(n), n).toBe('none');
      });
      it("every listed word matches itself, any case, folded", () => {
        for (const kind of ['money', 'caution', 'send', 'secrets'] as const) {
          const m = languageMatcher(lang, kind);
          for (const w of WORDS[lang][kind]) {
            expect(m.test(w), `${kind}: ${w}`).toBe(true);
            expect(m.test(w.toUpperCase()), `${kind}: ${w.toUpperCase()}`).toBe(true);
          }
        }
      });
    });
  }

  it('whole words only where words are spaced; prices in other currencies are money', () => {
    expect(controlRisk('Repagar')).toBe('none'); // not "pagar"
    expect(controlRisk('Passwortmanager öffnen')).toBe('none');
    expect(controlRisk('R$ 49,90')).toBe('money');
    expect(controlRisk('1,200円')).toBe('money');
    expect(controlRisk('99 元')).toBe('money');
    expect(controlRisk('٩٩ ر.س')).toBe('money');
    expect(controlRisk('49,00 zł')).toBe('money');
    expect(fold('ÉCRASER Straße')).toBe('ecraser strasse');
  });

  it('a password hint or a "forgot password" link is not a password field', () => {
    expect(isSecretName('Password hint')).toBe(false);
    expect(isSecretName('パスワードのヒント')).toBe(false);
    expect(isSecretName('Password')).toBe(true);
    expect(isSecretName('PIN *')).toBe(true);
    expect(isSecretName('Spinner')).toBe(false);
  });

  it("the second check hears the person ask in their own language (and still stops what they didn't ask)", async () => {
    const step = { risk: 'send' as const, text: 'Presionar botón “Enviar”', values: [], context: [] };
    expect(await secondCheck('rules', 'Responde a Priya que llego tarde', step, undefined, signal)).toBeUndefined();
    expect(await secondCheck('rules', 'Abre el informe', step, undefined, signal)).toMatch(/didn't ask/);
    expect(await secondCheck('rules', 'Schick Sam die Datei', { ...step, text: 'Senden' }, undefined, signal)).toBeUndefined();
    expect(await secondCheck('rules', '把文件发给小王', { ...step, text: '发送' }, undefined, signal)).toBeUndefined();
    const pay = { risk: 'money' as const, text: 'Press “Comprar ahora”', values: [], context: [] };
    expect(await secondCheck('rules', 'Compra las entradas para el sábado', pay, undefined, signal)).toBeUndefined();
    expect(await secondCheck('rules', 'Mira el carrito', pay, undefined, signal)).toMatch(/didn't ask/);
    expect(ASKED.delete.test('Lösche die alte Datei')).toBe(true);
    expect(ASKED.delete.test('Abmelden')).toBe(false);
  });
});
