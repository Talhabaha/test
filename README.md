# Arena

Tarayıcıda oynanan, gerçek zamanlı, gladyatör arenası. TypeScript, Node.js, Colyseus ve HTML5 Canvas kullanır.

## Çalıştırma

Node.js 22.12 veya üstü gerekir.

```
npm install
npm run dev
```

`http://localhost:5173` adresini iki ayrı pencerede aç. İkisinde de aynı modu seç; tur, ikinci oyuncu katılınca başlar.

Tek port üzerinden derlenmiş sürüm: `npm run build`, ardından `npm start` (`http://localhost:2567`, `PORT` ile değişir).

## Modlar

| Mod | Oyuncu |
|---|---|
| 1v1 | 2 |
| Free for all | 2-6 |

İki modda da tur ikinci oyuncu katılınca başlar.

## Kontroller

| Girdi | Eylem |
|---|---|
| WASD | Hareket |
| Sol tık | Vuruş |
| Sağ tık (basılı) | Kalkan; yalnızca baktığı yönden gelen vuruşu bloklar, hareketi yavaşlatır |
| Shift | Roll; 1,5 saniyede bir, sırasında hasar alınabilir |

Herkesin 5 canı vardır; ayakta son kalan kazanır. Tur 2 dakika sürer. Turun 1:45'inde güvenli çember daralmaya başlar ve dışında kalan elenir. Süre dolunca sudden death başlar; daralma 2:15'e kadar sürer. O ana kadar kazanan çıkmazsa ayaktaki herkes saniyede 1 can kaybeder. Son kalanlar aynı anda elenirse tur berabere biter. Elenen veya tur ortasında katılan oyuncu sonraki turu bekler. Yeni tur 8 saniyelik sonuç ekranından sonra başlar.

## Yapı

- `src/shared/constants.ts`: denge ayarları ve ağ mesajı tipi
- `src/server/simulation.ts`: fizik ve kurallar, ağdan bağımsız
- `src/server/ArenaRoom.ts`: Colyseus odası
- `src/client/`: yalnızca girdi ve çizim

İstemci yalnızca hareket yönü, nişan açısı ve tuş durumu gönderir. Konum, hasar ve kazanan sunucuda hesaplanır.

## Testler

```
npm run typecheck
npm test
```
