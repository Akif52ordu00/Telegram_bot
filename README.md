# 🤖 Telegram Çeviri Botu

WhatsApp botunun Telegram versiyonu. Mesajları otomatik çevirir ve sesli mesajları yazıya döker.

## 🚀 Kurulum

### 1. BotFather'dan Token Alın
1. Telegram'da [@BotFather](https://t.me/BotFather)'ı açın
2. `/newbot` yazın
3. Bot ismi ve kullanıcı adı belirleyin
4. Verilen **token**'ı kopyalayın

### 2. `.env` Dosyasını Düzenleyin
```
TELEGRAM_BOT_TOKEN=buraya_token_yapıştırın
WIT_AI_TOKEN=BV676YCRA6W275W7BUBVKKCPS6UGEAVQ
```

### 3. Bağımlılıkları Yükleyin
```bash
npm install
```

### 4. Botu Başlatın
```bash
npm start
```
veya `baslat.bat` dosyasına çift tıklayın.

---

## 💬 Komutlar

Telegram botuna yazarak kullanırsınız:

| Komut | Açıklama |
|-------|----------|
| `add \| isim \| @username` | Rehbere kişi ekle |
| `list` | Tüm kişileri listele |
| `select \| isim` | Kişi seç |
| `1`, `2`, `3`... | Listeden numarayla seç |
| `unselect` | Seçimi bırak |
| `lang \| en` | Hedef dil seç (en/ru/de/it/es/tr) |
| `isim \| mesaj` | Mesajı çevir ve link ver |
| `mesaj` | Seçili kişiye mesaj gönder |
| `f5` | Sıfırla ve yenile |

### Sesli Mesaj
Bota sesli mesaj gönderdiğinizde otomatik olarak:
1. Yazıya dökülür (Wit.ai ile)
2. Türkçe ↔ Hedef dil çevirisi yapılır

---

## ⚙️ Desteklenen Diller
- `en` → İngilizce
- `ru` → Rusça
- `de` → Almanca
- `it` → İtalyanca
- `es` → İspanyolca
- `tr` → Türkçe

---

## 📁 Dosya Yapısı
```
tg/
├── index.js          # Ana bot kodu
├── package.json
├── .env              # Token'lar (gizli tut!)
├── contacts.json     # Rehber (otomatik)
├── session_state.json # Oturum (otomatik)
├── bot_memory.json   # Bellek (otomatik)
└── baslat.bat        # Windows başlatıcı
```
