# AirDeck

Telefonunuzu aynı Wi-Fi üzerinden bilgisayara bağlayıp **kablosuz mouse, Türkçe klavye, medya kumandası ve yatay oyun kolu** olarak kullanmanızı sağlayan küçük, yerel bir araç.

Telefona herhangi bir uygulama indirmeniz gerekmez; bilgisayarda `baslat.bat` dosyasını açıp ekrandaki QR kodu okutmanız yeterlidir.

---

## Özellikler

- **Uygulama Kurmadan Çalışır:** Telefon tarayıcısında açılır. İsterseniz *"Ana Ekrana Ekle"* diyerek tam ekran uygulama gibi kullanabilirsiniz.
- **Hassas Touchpad:**
  - 1 parmak sürükle → İvmeli fare hareketi
  - Tek dokunuş → Sol tık · Çift dokunuş → Çift tık
  - 2 parmak dokunuş → Sağ tık · 2 parmak sürükle → Kaydırma (scroll)
  - 3 parmak dokunuş → Orta tık (linki yeni sekmede aç / sekmeyi kapat)
  - Kenar kaydırma şeridi → Yatarken tek elle kaydırma (sağ/sol ele göre yer değiştirilebilir)
  - Sürükle kilidi (`Tut`) → Pencere taşıma ve metin seçme
- **Ergonomik Yazma Modu (Üst Kalem İkonu):** Uzun mesajlar, aramalar veya sesli dikte için sanal klavyeye tam oturan geniş metin alanı; **Taslak → Gönder** veya **Canlı Klavye** seçimi, başparmak hizasında `◄ / ► / Sil / Tümünü Seç / Kopyala / Yapıştır / Geri Al` şeridi ve tek tıkla **`Sadece Yaz`** / **`Yaz + Enter ↵`**. Win32 Unicode girişi sayesinde `ğ, ü, ş, ı, İ, ö, ç` karakterleri klavye düzeninden bağımsız eksiksiz gider.
- **Yüksek FPS Canlı Ekran İzleme & Dokunarak Kontrol (`Ekran` Sekmesi):**
  - Monitörü göremediğinizde bilgisayar ekranını gerçek Windows imleciyle birlikte anlık olarak telefon ekranında izleyin (`Akıcı` ~30 FPS, `Turbo` ~45 FPS veya `HD` kalite seçimi + canlı FPS göstergesi + tam ekran yatay mod).
  - **Dokunarak Tıkla** (ekranda dokunduğunuz noktaya doğrudan tıklar, 2 parmakla sağ tık & kaydırma) veya **İmleç Modu** (canlı ekran üzerinde trackpad gibi kontrol).
  - Yayın yalnızca `Ekran` sekmesi açıkken çalışır; sekmeden çıktığınızda CPU tüketimi sıfıra düşer.
- **Yatay Oyun Modu (2 Profil):**
  - **Genel WASD:** Sol elde parmağınızın altında açılan sanal `WASD` joystick (en dışa itince otomatik `Shift` koşu), `L2 Nişan`, `Eğil (C)`, `Ctrl`; sağ elde 360° kamera bakışı, `R2 Ateş` ve el altı kavisli `Space`, `E`, `F`, `R`, `Q`.
  - **League of Legends (LoL):** Sol elde `Q W E R`, `D F`, `1–4`, `Üs (B)`, `Mağaza (P)`, `Saldır (A)`, `Space`; sağ elde tek dokunuşla **Sağ Tık (Yürü/Saldır)** yapan imleç yüzeyi.
  - Oyunlar için donanım `ScanCode` (`KEYEVENTF_SCANCODE`) kullanır; bağlantı koparsa basılı tüm tuşları otomatik bırakır.
- **Gece & Yatak Konforu:** Mat donanım tasarımı, tek dokunuşla **Gece Kısık Ekran Modu**, **Ekranı Açık Tut (Wake Lock)**, ses/silme/ok tuşlarında **basılı tutunca akıcı tekrar** ve **15 / 30 / 60 / 90 dk kapatma zamanlayıcısı**.
- **%100 Yerel & PIN Korumalı:** Bulut veya hesap yok; veri yalnızca kendi Wi-Fi ağınızda kalır ve 4 haneli PIN ile korunur.

---

## Kurulum

### Gereksinimler
- Windows 10 veya 11
- Node.js 20+ ([nodejs.org](https://nodejs.org))
- Bilgisayar ve telefonun aynı Wi-Fi ağında olması

### Adımlar

```bash
git clone https://github.com/kitsunesgh/air-deck.git
cd air-deck
npm install
npm start
```

Alternatif olarak klasördeki **`baslat.bat`** dosyasına çift tıklayabilirsiniz; sunucuyu başlatır ve QR kod ekranını (`http://localhost:4545/pc`) otomatik açar.

Sabit bir PIN kullanmak isterseniz:
```powershell
$env:AIRDECK_PIN="2580"; npm start
```

---

## Sık Karşılaşılan Durumlar

**Telefondan sayfa açılmıyorsa:**  
Windows Güvenlik Duvarı `4545` portunu engelliyor olabilir. Yönetici PowerShell’de şu komutu bir kez çalıştırın:
```powershell
New-NetFirewallRule -DisplayName "AirDeck" -Direction Inbound -Protocol TCP -LocalPort 4545 -Action Allow
```

**Telefon bağlanıyor ama fare oynamıyorsa:**  
Sunucunun kısıtlı/arka plan bir servis yerine doğrudan kendi masaüstü oturumunuzda (`baslat.bat` ile) çalıştığından emin olun.

---

## Proje Yapısı

```text
air-deck/
├── server/
│   ├── index.ts              # Express + WebSocket (/ws) sunucusu, LAN IP, QR & PIN
│   ├── inputDriver.ts        # Windows girdi sürücüsü köprüsü ve kapatma zamanlayıcısı
│   ├── screenStreamer.ts     # Ardışık kare akışlı, düşük gecikmeli canlı ekran yayın yöneticisi
│   ├── winInputHelper.ps1    # Win32 SendInput (fare, mutlak tık, Unicode, ScanCode oyun tuşları)
│   └── winScreenHelper.ps1   # .NET GDI canlı ekran & gerçek imleç yakalayıcı
├── public/
│   ├── index.html            # Telefon PWA arayüzü (Kumanda, Oyun, Kısayollar, Ayarlar)
│   ├── app.js                # Çoklu dokunmatik trackpad, joystick, LoL modu ve WebSocket istemcisi
│   ├── styles.css            # Mat donanım koyu arayüz stilleri
│   ├── pc.html               # PC QR eşleştirme ekranı
│   └── manifest.json         # PWA tanımı
└── baslat.bat                # Windows tek tık başlatıcı
```

---

## Lisans

[MIT](LICENSE)
