# AirDeck — Telefonunu Kablosuz Mouse, Klavye & Yatak Kumandasına Çevir

> Yatağında veya koltuğunda uzanırken bilgisayarına kalkmadan eriş: **Telefona hiçbir uygulama kurmadan**, aynı Wi-Fi üzerinden sadece QR kodu okutarak telefon ekranını düşük gecikmeli **dokunmatik touchpad, tam Türkçe klavye ve medya/uyku kumandasına** dönüştür.

![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011-2563eb?style=flat-square)
![Bağlantı](https://img.shields.io/badge/Wi--Fi-WebSocket%20%3C1ms-22c55e?style=flat-square)
![Kurulum](https://img.shields.io/badge/Telefon-Uygulama%20Gerektirmez%20(PWA)-f59e0b?style=flat-square)
![Lisans](https://img.shields.io/badge/Lisans-MIT-64748b?style=flat-square)

---

## Ne İşe Yarar?

- **Telefona Uygulama Kurulumu Yok:** Bilgisayarda tek komut çalışır, telefon kamerasıyla QR kodu okutunca doğrudan tarayıcıda açılır. İstersen *"Ana Ekrana Ekle"* diyerek tam ekran uygulama gibi kullanabilirsin.
- **Akıcı Çoklu Dokunmatik Touchpad:**
  - **1 parmak sürükle:** Hıza duyarlı (ivmeli) hassas fare hareketi.
  - **Tek dokunuş:** Sol tık · **Çift dokunuş:** Çift tık.
  - **2 parmak dokunuş:** Sağ tık · **2 parmak kaydırma:** Sayfa kaydırma (scroll).
  - **Sağ kenar kaydırma şeridi:** Yatarken tek başparmakla zahmetsiz kaydırma.
  - **Sürükle Kilidi:** Pencere taşımak veya metin seçmek için tek tıkla tut/bırak.
- **Tam Türkçe Klavye & Sesle Yazım Desteği:** Telefonun kendi klavyesini (otomatik düzeltme, kaydırarak yazma, sesle dikte) kullanır; Win32 Unicode girişi sayesinde **`ğ, ü, ş, ı, İ, ö, ç`** karakterleri klavye düzeninden bağımsız eksiksiz yazılır.
- **Tam Ekran Yatay Oyun Modu (Genel WASD & League of Legends):**
  - **Genel WASD (3D / Aksiyon / Hikaye):** Sol başparmakta dinamik sanal joystick (`WASD` + ileri itince otomatik `Shift` koşu) ve `L2 Nişan`, sağ yarıda 360° kamera bakışı + `R2 Ateş` + el altı kavisli aksiyon düğmeleri (`Space`, `E`, `F`, `R`, `Q`, `C`, `Ctrl`).
  - **League of Legends (LoL):** Sol elde el altı düzeninde büyük `Q W E R` yetenek tuşları, `D F` sihirdar büyüleri, `1-4` eşya/totem, `B` üs, `P` mağaza, `A` saldırı ve `Space` kamera ortalama; sağ elde tek dokunuşla **Sağ Tık (Yürü / Saldır)** yapan hassas imleç yüzeyi.
  - **Donanım ScanCode Desteği (`KEYEVENTF_SCANCODE`):** DirectInput / RawInput kullanan AAA oyunlarda basılı tutulan tuşlar eksiksiz çalışır; bağlantı koparsa tüm tuşlar otomatik bırakılır.
- **Yatak / Film Kumandası & Konfor Özellikleri:** Ses aç/kıs/sessiz (basılı tutunca akıcı tekrar), oynat/duraklat, `-5sn` / `+5sn`, Tam Ekran (`F`), Altyazı (`C`), **Gece Kısık Ekran Modu**, **Sol/Sağ El Scroll Şeridi**, **Ekranı Açık Tut (Wake Lock)**, Ekranı Kilitle (`Win+L`) ve **15 / 30 / 60 / 90 dk sonra bilgisayarı kapatma (uyku zamanlayıcı)**.
- **4 Haneli PIN Güvenliği & %100 Yerel:** Bulut yok, hesap yok, veri internetten geçmez. Sadece aynı Wi-Fi ağında ve PIN koduyla (veya QR kodla) erişilebilir.
- **Ekstra C++ Derleyicisi Gerektirmez:** `robotjs` / `node-gyp` derleme hataları olmadan Windows’un kendi `user32.dll` (`SendInput`) API’si üzerinden `<1 ms` tepki süresiyle çalışır.

---

## Kurulum (2 Dakika)

### Gereksinimler
- **Windows 10 veya 11**
- **Node.js 20+** ([nodejs.org](https://nodejs.org))
- Bilgisayar ve telefonun **aynı Wi-Fi ağına** bağlı olması

### 1. Projeyi İndir ve Bağımlılıkları Yükle

```bash
git clone https://github.com/kitsunesgh/air-deck.git
cd air-deck
npm install
```

### 2. Başlat

```bash
npm start
```

> **Windows için daha kolay yol:** Klasördeki **`baslat.bat`** dosyasına çift tıklayabilirsin. Sunucuyu başlatır ve QR kodlu eşleştirme ekranını (`http://localhost:4545/pc`) otomatik açar.

### 3. Telefonunu Bağla
1. Terminalde veya **`http://localhost:4545/pc`** ekranında çıkan **QR kodu** telefonunun kamerasıyla okut.
2. QR kodun içinde güvenlik PIN’i hazır geldiği için telefonun tek dokunuşta otomatik bağlanır.
3. İstersen sabit bir PIN kullanmak için ortam değişkeni verebilirsin:
   ```powershell
   $env:AIRDECK_PIN="2580"; npm start
   ```

---

## Telefondan Bağlanmıyorsa? (Windows Güvenlik Duvarı)

Windows Güvenlik Duvarı yerel ağdan gelen `4545` portunu ilk seferde engelleyebilir. Yönetici olarak açtığın PowerShell’de şu tek komutu bir kez çalıştırman yeterli:

```powershell
New-NetFirewallRule -DisplayName "AirDeck" -Direction Inbound -Protocol TCP -LocalPort 4545 -Action Allow
```

> **İpucu:** Telefon tarayıcısında menüden **"Ana Ekrana Ekle"** (iOS Safari: *Paylaş → Ana Ekrana Ekle*, Android Chrome: *⋮ → Ana ekrana ekle*) yaparsan AirDeck tam ekran yerel uygulama gibi açılır.

---

## Proje Yapısı

```text
air-deck/
├── server/
│   ├── index.ts              # Express + WebSocket (/ws) sunucusu, LAN IP tespiti, QR & PIN doğrulama
│   ├── inputDriver.ts        # Kalıcı Windows girdi sürücüsü köprüsü ve kapatma zamanlayıcısı
│   └── winInputHelper.ps1    # Win32 SendInput (fare, scroll, Unicode Türkçe metin, kısayol, medya)
├── public/
│   ├── index.html            # Telefon PWA arayüzü (Touchpad, Klavye, Medya, Ayarlar)
│   ├── app.js                # Çoklu dokunmatik ivmeli touchpad ve WebSocket istemcisi
│   ├── styles.css            # Gece kullanıma uygun OLED koyu tema
│   ├── pc.html               # Bilgisayar QR eşleştirme ve canlı bağlantı ekranı
│   └── manifest.json         # PWA tam ekran tanımı
└── baslat.bat                # Windows tek tık başlatıcı
```

---

## Lisans

[MIT](LICENSE)
