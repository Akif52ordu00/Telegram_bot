const TelegramBot = require('node-telegram-bot-api');
const { translate: googleTranslate } = require('google-translate-api-x');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const crypto = require('crypto');
const http = require('http');
require('dotenv').config();

// ─── DURUM DEĞİŞKENLERİ ───────────────────────────────────────────────────────
let botStatus = 'INITIALIZING';
let lastLogs = [];

function addLog(msg) {
    const timestamp = new Date().toLocaleTimeString('tr-TR');
    lastLogs.unshift(`[${timestamp}] ${msg}`);
    if (lastLogs.length > 20) lastLogs.pop();
    console.log(msg);
}

// ─── HTTP STATUS API ───────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (req.url === '/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: botStatus, logs: lastLogs }));
    } else {
        res.writeHead(404); res.end();
    }
});

const PORT = 3002;
server.listen(PORT, () => addLog(`🚀 API Sunucusu http://localhost:${PORT} üzerinde çalışıyor.`));

// ─── SABITLER VE DOSYALAR ──────────────────────────────────────────────────────
const CONTACTS_FILE = path.join(__dirname, 'contacts.json');
const SESSION_FILE = path.join(__dirname, 'session_state.json');
const USERMAP_FILE = path.join(__dirname, 'user_map.json');
const WIT_AI_TOKEN = process.env.WIT_AI_TOKEN;

if (!WIT_AI_TOKEN) console.warn('⚠️  WIT_AI_TOKEN bulunamadı. Sesli mesaj çevirisi çalışmayacak.');

// ─── KULLANICI EŞLEŞTİRME (Username -> Chat ID) ──────────────────────────────
function loadUserMap() {
    try {
        if (fs.existsSync(USERMAP_FILE)) {
            const data = fs.readFileSync(USERMAP_FILE, 'utf8');
            return data ? JSON.parse(data) : {};
        }
    } catch (e) { }
    return {};
}
function saveUserMap(m) { fs.writeFileSync(USERMAP_FILE, JSON.stringify(m, null, 2)); }
let userMap = loadUserMap();

const SUPPORTED_LANGS = {
    'en': 'İngilizce',
    'ru': 'Rusça',
    'de': 'Almanca',
    'it': 'İtalyanca',
    'es': 'İspanyolca',
    'tr': 'Türkçe'
};

// ─── REHBER ───────────────────────────────────────────────────────────────────
function loadContacts() {
    try {
        if (fs.existsSync(CONTACTS_FILE)) {
            const data = fs.readFileSync(CONTACTS_FILE, 'utf8');
            return data ? JSON.parse(data) : {};
        }
    } catch (e) { console.error('Rehber okunurken hata:', e.message); }
    return {};
}
function saveContacts(c) { fs.writeFileSync(CONTACTS_FILE, JSON.stringify(c, null, 2)); }

// ─── OTURUM DURUMU ─────────────────────────────────────────────────────────────
function loadSessionState() {
    try {
        if (fs.existsSync(SESSION_FILE)) {
            const data = fs.readFileSync(SESSION_FILE, 'utf8');
            return data ? JSON.parse(data) : { selectedContact: null, targetLanguage: 'ru' };
        }
    } catch (e) { }
    return { selectedContact: null, targetLanguage: 'ru' };
}
function saveSessionState(s) { fs.writeFileSync(SESSION_FILE, JSON.stringify(s, null, 2)); }

// ─── ÇEVİRİ FONKSİYONU ────────────────────────────────────────────────────────
async function translate(text, from = 'auto', to = 'ru') {
    try {
        const result = await googleTranslate(text, { from, to });
        let detected = result.from?.language?.iso || from;
        if (detected === 'auto') detected = 'bilinmeyen';
        return { text: result.text, lang: detected };
    } catch (error) {
        console.error('❌ Çeviri Hatası:', error.message);
        return { text: `[Hata: Çeviri yapılamadı] ${text}`, lang: 'error' };
    }
}

// Türkçe karakter kontrolü
function isTurkish(text) {
    return /[çğıöşüÇĞİÖŞÜ]/i.test(text);
}

// ─── HELP METNİ ────────────────────────────────────────────────────────────────
function helpText(targetLanguage) {
    return `📋 KOMUTLAR:

➕ Kişi Ekle:
add | isim | @telegram_username

📖 Kişi Listele:
list

📌 Kişi Seç:
select | isim veya 1, 2... (numara ile)

🔓 Seçimi Bırak:
unselect

🌐 Dil Seç:
lang | ru veya lang | en
(Mevcut: ${SUPPORTED_LANGS[targetLanguage] || targetLanguage})

📤 Mesaj Gönder:
Kişi seçiliyken sadece Türkçe yaz → otomatik çevrilir!
Veya: isim | mesaj

🔄 Yenile / Sıfırla:
f5

💡 İpucu: Kişiyi seçtikten sonra direkt Türkçe yazmanız yeterli.`;
}

// ─── ANA BOT MANTIĞI ───────────────────────────────────────────────────────────
const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TELEGRAM_TOKEN) {
    console.error('❌ TELEGRAM_BOT_TOKEN .env dosyasında bulunamadı!');
    process.exit(1);
}

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// Her chat için session
const sessions = {};

function getSession(chatId) {
    if (!sessions[chatId]) {
        const state = loadSessionState();
        sessions[chatId] = {
            selectedContact: state.selectedContact,
            targetLanguage: state.targetLanguage || 'ru',
            contacts: loadContacts(),
            awaitingContinuation: false  // devam sorusu bekleniyor mu
        };
    }
    return sessions[chatId];
}

function persistSession(chatId) {
    const s = sessions[chatId];
    if (s) {
        saveSessionState({ selectedContact: s.selectedContact, targetLanguage: s.targetLanguage });
        saveContacts(s.contacts);
    }
}

// ─── MESAJ GÖNDERME YARDIMCISI ─────────────────────────────────────────────────
async function sendTranslatedMessage(chatId, session, text, targetName) {
    let rawUsername = session.contacts[targetName];
    if (!rawUsername) {
        await bot.sendMessage(chatId, `❌ "${targetName}" rehberde bulunamadı.`);
        return;
    }
    const username = rawUsername.replace('@', '').toLowerCase();

    // Çevir
    const { text: translatedText, lang: detectedLang } = await translate(text, 'auto', session.targetLanguage);

    const langLabel = SUPPORTED_LANGS[session.targetLanguage] || session.targetLanguage;
    const detectedLabel = SUPPORTED_LANGS[detectedLang] || detectedLang;

    // Hedef kişinin Chat ID'sini bul
    const targetChatId = userMap[username];

    if (targetChatId) {
        try {
            // KARŞI TARAFA OTOMATİK GÖNDER!
            await bot.sendMessage(targetChatId, translatedText);

            const reply = [
                `✅ *@${username}* kişisine gönderildi!`,
                ``,
                `🇹🇷 Orijinal:`,
                `${text}`,
                ``,
                `🌐 Çeviri (${langLabel}):`,
                `${translatedText}`
            ].join('\n');
            await bot.sendMessage(chatId, reply,);
            addLog(`✅ OTOMATİK GÖNDERİLDİ -> @${username}: ${text} → ${translatedText}`);
        } catch (error) {
            await bot.sendMessage(chatId, `❌ Gönderilemedi! Karşı taraf botu engellemiş veya durdurmuş olabilir.`);
        }
    } else {
        // HATA: Karşı taraf bota hiç yazmamış
        const reply = [
            `⚠️ OTOMATİK GÖNDERİM BAŞARISIZ!`,
            ``,
            `@${username} kullanıcısı bu bota henüz hiç mesaj atmamış.`,
            `Botların birine otomatik fırlatabilmesi için karşı tarafın önce bota bağlanması ZORUNLUDUR.`,
            ``,
            `Lütfen arkadaşınıza şu linke tıklayıp /start demesini söyleyin:`,
            `https://t.me/AkifCeviri_bot`
        ].join('\n');

        const encodedText = encodeURIComponent(translatedText);
        const tgUrl = `https://t.me/${username}?text=${encodedText}`;

        await bot.sendMessage(chatId, reply, {
            reply_markup: {
                inline_keyboard: [[
                    { text: `Geçici Olarak Kendim Göndereyim`, url: tgUrl }
                ]]
            }
        });
        addLog(`⚠️ ID BULUNAMADI -> @${username}`);
    }
}

bot.on('polling_error', (err) => console.error('Polling hatası:', err.message));

// ─── /start KOMUTU ─────────────────────────────────────────────────────────────
bot.onText(/\/start/, async (msg) => {
    const chatId = msg.chat.id;
    const session = getSession(chatId);
    botStatus = 'READY';
    addLog(`✅ /start komutu - Chat: ${chatId}`);

    // Önceden seçili kişi varsa devam sorusu sor
    if (session.selectedContact && session.contacts[session.selectedContact]) {
        const username = session.contacts[session.selectedContact];
        session.awaitingContinuation = true;

        await bot.sendMessage(chatId,
            `👋 Tekrar hoş geldiniz!\n\n📌 *${session.selectedContact.toUpperCase()}* (@${username}) kişisi ile sohbete devam etmek istiyor musunuz?`,
            {
                parse_mode: 'Markdown',
                reply_markup: {
                    inline_keyboard: [[
                        { text: '✅ Evet, devam et', callback_data: 'continue_yes' },
                        { text: '❌ Hayır, sıfırla', callback_data: 'continue_no' }
                    ]]
                }
            }
        );
    } else {
        await bot.sendMessage(chatId, helpText(session.targetLanguage),);
    }
});

// /help komutu
bot.onText(/\/help/, async (msg) => {
    const chatId = msg.chat.id;
    const session = getSession(chatId);
    await bot.sendMessage(chatId, helpText(session.targetLanguage),);
});

// ─── SESLI MESAJ ───────────────────────────────────────────────────────────────
bot.on('voice', async (msg) => {
    const chatId = msg.chat.id;
    const session = getSession(chatId);

    if (!WIT_AI_TOKEN) {
        await bot.sendMessage(chatId, '❌ Sesli mesaj desteği için WIT_AI_TOKEN gerekli.');
        return;
    }

    await bot.sendMessage(chatId, '🎙️ Sesli mesaj işleniyor...');
    addLog(`🎙️ Sesli mesaj alındı - Chat: ${chatId}`);

    try {
        const fileId = msg.voice.file_id;
        const fileInfo = await bot.getFile(fileId);
        const fileUrl = `https://api.telegram.org/file/bot${TELEGRAM_TOKEN}/${fileInfo.file_path}`;

        const audioResponse = await axios.get(fileUrl, { responseType: 'arraybuffer' });
        const audioBuffer = Buffer.from(audioResponse.data);

        const witResponse = await axios.post('https://api.wit.ai/speech?v=20230215', audioBuffer, {
            headers: {
                'Authorization': `Bearer ${WIT_AI_TOKEN}`,
                'Content-Type': 'audio/ogg',
            },
            responseType: 'text'
        });

        let responseData = witResponse.data;
        if (typeof responseData !== 'string') responseData = JSON.stringify(responseData);
        const lines = responseData.trim().split('\n');
        let transcriptText = '';

        try {
            const lastLine = JSON.parse(lines[lines.length - 1]);
            transcriptText = lastLine.text;
        } catch (e) {
            const match = responseData.match(/"text":\s*"(.*?)"/);
            if (match) transcriptText = match[1];
        }

        if (!transcriptText) {
            await bot.sendMessage(chatId, '⚠️ Ses anlaşılamadı veya boş.');
            return;
        }

        addLog(`📝 Yazıya Döküldü: ${transcriptText}`);

        // Seçili kişi varsa direkt çeviri yap
        if (session.selectedContact && session.contacts[session.selectedContact]) {
            await sendTranslatedMessage(chatId, session, transcriptText, session.selectedContact);
        } else {
            // Sadece yazıya dök ve çevir
            const targetLang = isTurkish(transcriptText) ? session.targetLanguage : 'tr';
            const { text: translatedText } = await translate(transcriptText, 'auto', targetLang);
            await bot.sendMessage(chatId,
                `🎙️ *Sesli Mesaj:*\n\n📝 *Metin:* ${transcriptText}\n\n🌐 *Çeviri:* ${translatedText}`,

            );
        }

        addLog(`✨ Sesli çeviri tamamlandı.`);
    } catch (error) {
        console.error('❌ Sesli mesaj hatası:', error.response ? error.response.data : error.message);
        await bot.sendMessage(chatId, '❌ Sesli mesaj işlenirken hata oluştu.');
    }
});

// ─── METİN MESAJLARI ───────────────────────────────────────────────────────────
bot.on('message', async (msg) => {
    // 💡 KULLANICI İSİMLERİNİ KAYDET (Otomatik atabilmek için ChatID lazım)
    if (msg.from && msg.from.username) {
        const uname = msg.from.username.replace('@', '').toLowerCase();
        if (userMap[uname] !== msg.chat.id) {
            userMap[uname] = msg.chat.id;
            saveUserMap(userMap);
            addLog(`📝 Yeni UID Kaydedildi: @${uname} -> ${msg.chat.id}`);
        }
    }

    if (!msg.text) return;
    if (msg.text.startsWith('/')) return;

    const chatId = msg.chat.id;
    const session = getSession(chatId);
    const input = msg.text.trim();
    const parts = input.split('|').map(p => p.trim());

    try {
        // ── 1. EKLEME ──────────────────────────────────────────────────────────
        if (parts[0].toLowerCase() === 'add' && parts.length === 3) {
            const username = parts[1].replace('@', '').trim();
            const name = parts[2].toLowerCase();
            session.contacts[name] = username;
            persistSession(chatId);
            await bot.sendMessage(chatId,
                `✅ *${parts[2]}* → @${username} rehbere eklendi.\n\nSeçmek için: \`select | ${name}\``,

            );
            return;
        }

        // ── 2. LİSTELEME ──────────────────────────────────────────────────────
        if (parts[0].toLowerCase() === 'list') {
            const entries = Object.entries(session.contacts);
            if (entries.length === 0) {
                await bot.sendMessage(chatId,
                    '📖 Rehber boş.\n\nEklemek için:\n`add | isim | @username`',

                );
            } else {
                const list = entries.map(([name, user], i) =>
                    `${i + 1}. *${name.toUpperCase()}* → @${user}${session.selectedContact === name ? ' ✅' : ''}`
                ).join('\n');
                await bot.sendMessage(chatId,
                    `📖 *Kayıtlı Kişiler:*\n\n${list}\n\n_Seçmek için numara yazın (ör. \`1\`)_`,

                );
            }
            return;
        }

        // ── Sayısal seçim ──────────────────────────────────────────────────────
        if (parts.length === 1 && /^\d+$/.test(parts[0])) {
            const index = parseInt(parts[0]) - 1;
            const entries = Object.entries(session.contacts);
            if (index >= 0 && index < entries.length) {
                const [targetName, username] = entries[index];
                session.selectedContact = targetName;
                persistSession(chatId);
                await bot.sendMessage(chatId,
                    `📌 *AKTİF KİŞİ:* ${targetName.toUpperCase()} (@${username})\n\nArtık direkt Türkçe yazabilirsiniz, otomatik çevrilecek!`,

                );
            } else {
                await bot.sendMessage(chatId, '❌ Geçersiz sıra numarası.');
            }
            return;
        }

        // ── 3. SEÇME ──────────────────────────────────────────────────────────
        if (parts[0].toLowerCase() === 'select' && parts.length === 2) {
            const targetName = parts[1].toLowerCase();
            if (session.contacts[targetName]) {
                session.selectedContact = targetName;
                persistSession(chatId);
                const username = session.contacts[targetName];
                await bot.sendMessage(chatId,
                    `📌 *AKTİF KİŞİ:* ${targetName.toUpperCase()} (@${username})\n\nArtık direkt Türkçe yazabilirsiniz, otomatik çevrilecek!`,

                );
            } else {
                await bot.sendMessage(chatId, `❌ "${targetName}" rehberde bulunamadı.`);
            }
            return;
        }

        // ── 4. SEÇİMİ İPTAL ───────────────────────────────────────────────────
        if (parts[0].toLowerCase() === 'unselect') {
            session.selectedContact = null;
            persistSession(chatId);
            await bot.sendMessage(chatId, '🔓 Kişi seçimi iptal edildi.');
            return;
        }

        // ── 5. DİL SEÇİMİ ─────────────────────────────────────────────────────
        if (parts[0].toLowerCase() === 'lang' && parts.length === 2) {
            const lang = parts[1].toLowerCase();
            if (SUPPORTED_LANGS[lang]) {
                session.targetLanguage = lang;
                persistSession(chatId);
                await bot.sendMessage(chatId,
                    `✅ Hedef dil: *${SUPPORTED_LANGS[lang]}* (${lang})`,

                );
            } else {
                await bot.sendMessage(chatId,
                    `❌ Geçersiz dil. Desteklenenler:\n${Object.entries(SUPPORTED_LANGS).map(([k, v]) => `\`${k}\` → ${v}`).join('\n')}`,

                );
            }
            return;
        }

        // ── 6. YENİLE ─────────────────────────────────────────────────────────
        if (parts[0].toLowerCase() === 'f5') {
            session.selectedContact = null;
            session.contacts = loadContacts();
            session.targetLanguage = 'ru';
            persistSession(chatId);
            await bot.sendMessage(chatId, '✅ Sıfırlandı. Rehber yeniden yüklendi.');
            await bot.sendMessage(chatId, helpText(session.targetLanguage),);
            return;
        }

        // ── 7. PIPE FORMAT: isim | mesaj ──────────────────────────────────────
        if (parts.length === 2) {
            const targetName = parts[0].toLowerCase();
            const text = parts[1];

            const reservedCmds = ['add', 'list', 'select', 'unselect', 'lang', 'f5'];
            if (reservedCmds.includes(targetName)) return;

            if (session.contacts[targetName]) {
                // Otomatik seç
                if (session.selectedContact !== targetName) {
                    session.selectedContact = targetName;
                    persistSession(chatId);
                    await bot.sendMessage(chatId, `📌 OTOMATİK SEÇİLDİ: ${targetName.toUpperCase()}`);
                }
                await sendTranslatedMessage(chatId, session, text, targetName);
            } else {
                await bot.sendMessage(chatId, `❌ "${targetName}" rehberde bulunamadı.\n\nRehberi görmek için: \`list\``,);
            }
            return;
        }

        // ── 8. OTOMATİK ÇEVİRİ — Seçili kişi varsa direkt mesaj ──────────────
        if (parts.length === 1 && session.selectedContact) {
            const text = parts[0];

            // Komut değilse çevir
            const reservedCmds = ['add', 'list', 'select', 'unselect', 'lang', 'f5'];
            if (reservedCmds.includes(text.toLowerCase())) return;

            await sendTranslatedMessage(chatId, session, text, session.selectedContact);
            return;
        }

        // ── Bilinmeyen komut ──────────────────────────────────────────────────
        if (input.trim() !== '') {
            const hint = session.selectedContact
                ? `💡 Seçili kişi: *${session.selectedContact.toUpperCase()}* — direkt Türkçe yazmanız yeterli!`
                : '💡 Önce bir kişi seçin: `list` yazın';
            await bot.sendMessage(chatId,
                `❓ Anlaşılamadı.\n\n${hint}\n\nTüm komutlar için: /help`,

            );
        }

    } catch (error) {
        console.error('❌ Hata:', error);
        await bot.sendMessage(chatId, `❌ Bir hata oluştu: ${error.message}`);
    }
});

// ─── CALLBACK QUERY (inline keyboard butonları) ────────────────────────────────
bot.on('callback_query', async (query) => {
    const chatId = query.message.chat.id;
    const session = getSession(chatId);

    // Devam sorusu cevabı
    if (query.data === 'continue_yes') {
        session.awaitingContinuation = false;
        const username = session.contacts[session.selectedContact];
        await bot.answerCallbackQuery(query.id, { text: '✅ Devam ediliyor!' });
        await bot.sendMessage(chatId,
            `✅ *${session.selectedContact.toUpperCase()}* (@${username}) ile devam edilyor.\n\nDil: *${SUPPORTED_LANGS[session.targetLanguage] || session.targetLanguage}*\n\nDirekt Türkçe yazın, otomatik çevrilecek! 🚀`,
            { parse_mode: 'Markdown' }
        );
    } else if (query.data === 'continue_no') {
        session.awaitingContinuation = false;
        session.selectedContact = null;
        persistSession(chatId);
        await bot.answerCallbackQuery(query.id, { text: '🔓 Sıfırlandı.' });
        await bot.sendMessage(chatId, helpText(session.targetLanguage), { parse_mode: 'Markdown' });
    }
});

botStatus = 'READY';
addLog('✅ Telegram Çeviri Botu (@AkifCeviri_bot) başlatıldı!');
console.log('');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('🤖 TELEGRAM ÇEVİRİ BOTU ÇALIŞIYOR');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('Bot: @AkifCeviri_bot');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('Telegram\'da /start yaz.');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
