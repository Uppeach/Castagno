# castagno

Un castagno in riva a un lago campano, disegnato con i caratteri, che vive sull'orologio vero. Con un paesaggio sonoro lento.

Non c'è un video e non c'è un server: la scena e il suono si generano nel browser a partire dall'ora e dalla data. Chi lo guarda nello stesso momento vede lo stesso cielo e sente le stesse note.

## Cosa succede

- Il sole e la luna sono calcolati per la campagna intorno a Napoli: albe, tramonti e fasi sono quelli veri.
- Le stagioni seguono gli equinozi e i solstizi astronomici. Il castagno mette le foglie, le colora, le perde. Il lago riflette tutto.
- Il meteo cambia giorno per giorno: nuvole, nebbia sul lago, pioggia, brina, qualche nevicata d'inverno.
- Ogni tanto capita qualcosa: storni al tramonto d'autunno, fumo dai camini dei borghi, stelle cadenti (fitte intorno al 12 agosto), un arcobaleno dopo la pioggia, una vela, un airone, le gru in migrazione, un pesce che salta, una volpe di notte, le rondini d'estate, il pescatore che esce all'alba.
- Il calendario si festeggia: fuochi d'artificio a mezzanotte di Capodanno, luminarie nei borghi dall'8 dicembre all'Epifania, la luna piena che sorge dorata sul lago, e il 16 agosto la festa di San Rocco nel borgo del campanile, con archi di luci, campane a festa e fuochi alle 23:30.
- Si può toccare: un tocco sul lago lancia un sasso (cerchi e una nota della tonalità del momento, grave a sinistra e acuta a destra), un tocco sulla chioma fa cadere qualche foglia.

## Il suono

Tocca **♪ ascolta**, in basso a destra.

- **Nastri lenti** alla maniera di *Music for Airports*: pianoforte lontano e canna, loop di 27–79 secondi che non tornano mai in fase.
- **La stessa partitura di [lunazione](https://github.com/Uppeach/Lunazione)**: capitoli di 20 minuti, tonalità che girano sul circolo delle quinte. Le due radio, ascoltate insieme, restano consonanti.
- **La natura** segue la scena: vento e foglie, sciabordio, pioggia e gocce sul lago, uccelli per stagione (all'alba di più), grilli e cicale d'estate, una civetta d'inverno, le campane dei borghi a mezzogiorno e dopo il tramonto.

Tutti i suoni sono sintetizzati. Ogni strato della natura è pensato per essere sostituito da un foley vero.

## Comandi

- Tocca la riga di stato (o premi **T**) per il pannello: data e ora, velocità, stagione fissa.
- **H** nasconde le scritte, **S** accende e spegne il suono. Sul telefono: pulsante nel pannello, tocco sullo schermo per farle tornare.

## Sul sito ospitato funzionano anche

- l'installazione sullo schermo home del telefono;
- l'apertura senza rete dopo la prima visita;
- la correzione automatica degli orologi sbagliati, letta dal server.

## File

| File | A cosa serve |
|---|---|
| `index.html` | la scena: cielo, colline, lago, castagno, eventi |
| `suono.js` | nastri lenti, canneto, natura |
| `partitura.js` | la partitura di lunazione, copiata identica |
| `sw.js` | tiene una copia per l'apertura senza rete |
| `manifest.webmanifest`, `icon-*.png` | nome e icona quando lo installi sul telefono |

Ispirato dalle animazioni ASCII di [@dwcminh.ascii](https://instagram.com/dwcminh.ascii). Il codice è scritto da zero e non contiene nulla del suo.
