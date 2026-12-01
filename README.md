# TestMark — Registro Prove e Monitoraggio Attività Studenti

Applicazione web per docenti ottimizzata per **tablet** e desktop, progettata per registrare rapidamente lo svolgimento di **compiti grafici**, **interrogazioni orali** e **consegne pratiche**, monitorare assenze e prove non svolte e gestire gli elenchi delle classi completamente in locale.

- **URL di pubblicazione (GitHub Pages):** https://adrianoruzza.github.io/TestMark/
- **Repository GitHub:** https://github.com/adrianoruzza/TestMark
- **Architettura:** 100% client-side (React + TypeScript + Vite + Tailwind CSS), senza backend né chiavi API.

## Funzionalità principali

- Gestione per classi indipendenti con selettore rapido, ordinamento alfabetico automatico, rinomina in linea e intestazioni fisse.
- Registrazione rapida in cella (**Svolto**, **Assente**, **Non svolto**, **Non registrato**) con tocco/clic, menu rapido diretto (`▾` o tasto destro) e scorciatoie (`S`, `A`, `N`, `Canc`).
- Zoom continuo dell'area di lavoro con gesture pinch-to-zoom, slider, controlli +/- e ripristino esatto al 100%.
- **UNDO / REDO** completo su tutte le modifiche ai dati (pulsanti nella barra superiore + `Ctrl+Z`, `Ctrl+Y`, `Ctrl+Shift+Z`).
- Salvataggio automatico permanente in **IndexedDB** con indicatore cromatico sull'icona floppy (grigio chiaro a salvataggio completato, grigio scuro durante modifiche in corso o in caso di errore).
- Backup rapido su disco (`.json`) e **caricamento automatico del backup più recente da cartella** con controllo rigoroso di integrità e conferma preventiva.
- Inserimento manuale e importazione elenchi studenti da **Excel (`.xlsx`)**, **Word (`.docx`)** e **Testo (`.txt`)** con anteprima modificabile e filtro duplicati.
- Spostamento e copia di studenti tra classi con conservazione dello storico.
- **Resoconto** filtrabile delle prove svolte, assenze e non svolte, stampabile ed esportabile in **Excel (`.xlsx`)**.

## Installazione e avvio locale

Prerequisiti: **Node.js 20+** e **npm**.

```bash
npm install
npm run dev
```

Comandi disponibili:

- `npm run dev` — Avvia il server di sviluppo locale su `http://localhost:3000/`.
- `npm run lint` — Esegue la verifica statica TypeScript (`tsc --noEmit`).
- `npm run build` — Compila la build di produzione in `dist/` con base path `/TestMark/`.
- `npm run preview` — Avvia un'anteprima locale della build di produzione all'indirizzo `http://localhost:4173/TestMark/`.

## Configurazione GitHub Pages (`/TestMark/`) e PWA

Il progetto è predisposto per il deploy all'indirizzo esatto `https://adrianoruzza.github.io/TestMark/` e per l'installazione come **Progressive Web App (PWA)**:

- `vite.config.ts` imposta automaticamente `base: '/TestMark/'` in build/preview, genera `dist/manifest.webmanifest` (`start_url: '/TestMark/'`, `scope: '/TestMark/'`, `display: 'standalone'`), genera il Service Worker Workbox (`dist/sw.js`) con pulizia automatica delle cache obsolete e copia `dist/index.html` in `dist/404.html` per evitare errori 404.
- `public/` contiene `.nojekyll`, `favicon.ico`, `testmark-favicon-32-v3.png` (32×32), `testmark-apple-touch-icon-v3.png` (180×180), `testmark-icon-192-v3.png`, `testmark-icon-512-v3.png` e `testmark-icon-maskable-512-v3.png` (con safe-zone per Android).
- `.github/workflows/deploy-pages.yml` esegue automaticamente `npm run lint`, `npm run build` (con `VITE_BASE_PATH=/TestMark/`), verifica tutti gli artefatti statici e PWA e pubblica `dist/` su GitHub Pages a ogni push su `main`.

## Pubblicazione passo passo su GitHub

1. Accedi a GitHub con l'account **`adrianoruzza`** e crea un nuovo repository vuoto chiamato esattamente **`TestMark`** (senza README, `.gitignore` o licenza precompilati).
2. Dal terminale nella cartella del progetto esegui:
   ```bash
   git add .
   git commit -m "Aggiornamento TestMark per GitHub Pages e PWA"
   git branch -M main
   git remote add origin https://github.com/adrianoruzza/TestMark.git
   git push -u origin main
   ```
   *(Se il remoto `origin` è già presente, usa `git remote set-url origin https://github.com/adrianoruzza/TestMark.git` prima del push.)*
3. Nel repository `adrianoruzza/TestMark` su GitHub apri **Settings → Pages**.
4. In **Build and deployment → Source** seleziona **GitHub Actions**.
5. Apri la scheda **Actions**: il workflow **Build e Deploy TestMark su GitHub Pages** partirà automaticamente (o può essere avviato manualmente con **Run workflow**).
6. Al termine del deploy, l'applicazione sarà attiva su **https://adrianoruzza.github.io/TestMark/**.

## Installazione come app (PWA)

Apri **https://adrianoruzza.github.io/TestMark/** dal browser del dispositivo:

- **Tablet e smartphone Android (Chrome / Edge):** tocca il pulsante discreto **Installa** nella barra superiore (oppure il menu `⋮` → *Installa app* / *Aggiungi a schermata Home*).
- **iPad e iPhone (Safari su iPadOS / iOS):** tocca il pulsante **Installa** nella barra superiore per le istruzioni rapide, oppure tocca direttamente **Condividi** nella barra di Safari → **Aggiungi alla schermata Home** → **Aggiungi**.
- **Desktop (Chrome / Edge):** clicca **Installa** nella barra superiore dell'app (oppure l'icona di installazione nella barra degli indirizzi).

### Funzionamento offline e aggiornamenti
- Dopo la prima apertura online, TestMark funziona anche **offline** (registrazione prove, UNDO/REDO, resoconto, import/export Excel e backup JSON) grazie al precaching Workbox degli asset statici.
- Quando viene pubblicata una nuova versione su GitHub Pages, l'app mostra un avviso discreto in basso a sinistra (**"Nuova versione disponibile — Aggiorna"**): l'aggiornamento ricarica solo il codice applicativo lasciando **intatti tutti i dati salvati in IndexedDB**.

## Privacy e sicurezza dei dati

- **Architettura 100% locale e indipendente:** TestMark non utilizza Google Drive, OAuth 2.0, servizi cloud esterni, backend né chiavi API.
- **Nessuna credenziale o segreto** è presente nel repository o nei file generati in `dist/` (il workflow GitHub Actions blocca automaticamente il deploy se rileva chiavi, token, source map o riferimenti OAuth/Drive).
- Tutti i dati degli studenti e delle classi vengono salvati esclusivamente in locale nel browser (**IndexedDB** come archivio principale, copia di sicurezza sincronizzata e preferenze interfaccia in `localStorage`, mai nella cache del Service Worker e mai inviati a server esterni).
- L'importazione dei backup `.json` applica limiti di dimensione (15 MB), validazione rigorosa della struttura e protezione contro chiavi oggetto malevole; l'esportazione Excel neutralizza automaticamente eventuali formule pericolose nelle celle testuali.
- Il file `.gitignore` esclude automaticamente file `.env*`, file di configurazione/credenziali (`firebase-*.json`, `google-services.json`, `*service-account*.json`, `*client_secret*.json`, `oauth*.json`, `*.pem`, `*.key`), cartelle temporanee e file di elenchi/backup degli studenti (`*.xlsx`, `*.xls`, `*.docx`, `*.csv`, `registro-prove-backup-*.json`, `studenti*.txt`, `backups/`, `exports/`).
- Esegui periodicamente un **Backup completo (`.json`)** o un’esportazione **Excel (`.xlsx`)** per conservare una copia personale dei tuoi archivi o trasferirli tra dispositivi diversi.
