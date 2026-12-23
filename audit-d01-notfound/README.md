# D-01: prazan 404 HTML kada strana pozove `notFound()`

Minimalni primer za Next.js 16.5.2 (verzija sajta) i React 19.2.3. Nije deo sajta: Next.js ga ne gradi i ništa ga ne uvozi.

## Pokretanje

Kopirati ovaj folder van projekta, pa u kopiji pokrenuti:

    npm install
    npm run build
    npm start          # u drugom terminalu: ./proveri.sh

Za proveru novije verzije promeniti brojeve u `package.json`.

## Rezultat 22.12.2026.

| Adresa | Status | HTML bez JavaScripta |
|---|---|---|
| `/ok-ili-404/nepostojeca` (`notFound()` u strani) | 404 | prazno, `<html id="__next_error__">` |
| `/nema/takve/rute` (nijedna ruta ne odgovara) | 404 | pun sadržaj, `<html lang="sr-Latn">` |

Isti rezultat na 16.1.6 i na 16.5.2; obe verzije su pokrenute.

Ispravljeno je kada obe adrese pokažu „ima sadržaj“ i status 404.

## Prijave

- Glavna, otvorena: https://github.com/vercel/next.js/issues/62228
- Potvrda za 16.5.3 i 16.6.0-canary.28, zatvorena kao duplikat glavne: https://github.com/vercel/next.js/issues/100596
- Ista greška, otvorena: https://github.com/vercel/next.js/issues/99287
- Predložena ispravka, nije spojena 22.12.2026: https://github.com/vercel/next.js/pull/100648
