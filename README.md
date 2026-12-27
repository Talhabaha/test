# Co-op Survivors (test sürümü)

Tarayıcıda oynanan, 1-6 kişilik, gerçek zamanlı co-op survivors oyunu. Kurallar ve sayılar tasarım dokümanından gelir.

## Çalıştırma

Node.js 22 veya üstü gerekir.

```
npm install
npm start
```

Sonra tarayıcıda `http://localhost:2567` adresini aç. Aynı ağdaki arkadaşların, terminalde yazan ikinci adresten girer. Tek başına birkaç oyuncu denemek için birden fazla sekme aç.

| Komut | İş |
| --- | --- |
| `npm start` | İstemciyi derler, oyunu başlatır |
| `npm run start:boss` | Turu 9:45'ten, evrimleşmiş silahlarla başlatır |
| `npm run build:solo` | Tek kişilik, sunucusuz sürümü tek dosyaya derler: `dist-solo/index.html`. Lobisinde hile serbest bir test odası var |
| `npm test` | Kural ve oda testleri |
| `npm run typecheck` | Tip kontrolü |
| `npm run simulate -- --players=4 --runs=5` | Bot'larla tur oynatır, denge ve sunucu yükünü yazar |
| `npm run dev:server` ve `npm run dev:client` | Geliştirme modu, iki ayrı terminalde (`http://localhost:5173`) |

## Yapı

- `src/shared/config.ts`: bütün denge sayıları. Dokümanda olmayan değerler `[code]` ile işaretli.
- `src/shared/protocol.ts`: istemci ve sunucu mesajları
- `src/server/sim/`: oyun kuralları (ağdan bağımsız)
- `src/server/survivorsRoom.ts`, `snapshot.ts`: Colyseus odası, oyuncu başına görüş alanıyla sınırlı veri
- `src/client/`: girdi (klavye, dokunmatik joystick), Canvas çizimi, arayüz. `art/` pixel art görseller: PNG atlaslar kendi 3D modellerimizden üretildi, boyutu oyuna göre değişen şekiller kodla çizilir. `online.ts` sunucuya bağlanır, `solo.ts` aynı kuralları tarayıcıda çalıştırır. `testRoom.ts` onun hile paneli, kuralları `sim/testWorld.ts` içinde. `hudArt.ts` HUD'ın tabela, kasa ve ikonlarını çizer; yazı tipi Jersey 10 (OFL, lisansı `art/` içinde).
