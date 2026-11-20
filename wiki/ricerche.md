---
title: Ricerche
description: Novità verificate per Koala, una sezione al giorno, la più recente in cima. Ogni voce propone, non decide.
tags:
  - ricerche
---
# Ricerche

Scritte ogni mattina dall'automazione `koala-ricerche` seguendo la procedura «Ricerche quotidiane di un progetto» della skill Director (`references/ricerche-progetto.md`). Le ricerche propongono soltanto: niente qui è deciso.

## 20/11/2026

1. **Claude: l'abbonamento non paga l'uso dentro le app di terzi; OpenAI apre «Sign in with ChatGPT»**
   - **Che cosa:** Anthropic ha lanciato in beta il «linked billing»: un'app di terzi addebita l'uso dell'API all'organizzazione Claude Platform del cliente, senza chiavi scambiate. Le organizzazioni con il solo abbonamento Claude vengono rifiutate (403 `user_profile_not_billable`) e i crediti API mensili di Max non pagano queste richieste. Le richieste girano nell'organizzazione dell'app: conservazione e cifratura sono quelle dell'app, non del cliente. Dal lato OpenAI, l'Agents SDK per JavaScript `0.22.0-alpha.3` porta «Sign in with ChatGPT» nelle sessioni testuali.
   - **Perché conta:** è la domanda aperta per Jack su «Accedi con Claude» e abbonamenti. La strada ufficiale di Anthropic per un'app come Koala passa dall'API pagata dal cliente, non dal suo abbonamento; e con il linked billing i dati restano sotto le regole di Koala, quindi conservazione e accordo sul trattamento dei dati sono a carico nostro.
   - **Proposta:** aggiungere i due fatti alla domanda per Jack su «Accedi con Claude», come alternativa da valutare: linked billing per Claude, «Sign in with ChatGPT» per OpenAI.
   - **Fonti:** [Anthropic, Linked billing on the Claude Platform](https://claude.com/resources/articles/linked-billing-on-claude-platform), 17/11/2026; [documentazione delle condizioni](https://platform.claude.com/docs/en/manage-claude/oauth-apps/organization-billing-connections), letta il 20/11/2026; [openai-agents-js v0.22.0-alpha.3](https://github.com/openai/openai-agents-js/releases/tag/v0.22.0-alpha.3), 16/11/2026.

2. **Rizzo PII 2.2.0: dati personali in italiano riconosciuti in locale, anche nelle scansioni**
   - **Che cosa:** il modello `rizzo-pii-0.3B` (licenza MIT, italiano) riconosce 22 categorie di dati personali, compresi codice fiscale, partita IVA e dati catastali, e li sostituisce con segnaposto reversibili (`[CF_1]`, `[IBAN_1]`) tenendo la mappa. La 2.2.0 aggiunge un OCR locale su CPU per PDF scansionati e foto, con oscuramento sui pixel, circa 1 secondo a pagina.
   - **Perché conta:** Koala Gateway copre i dati personali prima di mandare le richieste ai venditori. Questo modello fa lo stesso lavoro in locale, pensato per i testi legali italiani, con la stessa idea di segnaposto e mappa.
   - **Proposta:** una prova su documenti inventati che confronti questo modello con il riconoscimento che usa oggi Koala Gateway (codice fiscale, partita IVA, IBAN, nomi), solo misura, senza adottarlo.
   - **Fonti:** [rilascio v2.2.0 su GitHub](https://github.com/Rizzo-AI-Academy/rizzo-pii/releases/tag/v2.2.0), 16/11/2026; [scheda del modello](https://huggingface.co/rizzoaiacademy/rizzo-pii-0.3B), aggiornata il 13/11/2026.

3. **Sicurezza: better-auth ed Electron del fork sono sotto le versioni corrette**
   - **Che cosa:** il fork usa `better-auth` 1.7.18 ed `electron` 45.2.3, come l'originale e come il ramo dell'unione di oggi. better-auth 1.7.26 rifiuta una sfida a due fattori scaduta prima di mandare il codice e cancella i valori di verifica scaduti. Electron 45.4.1 porta correzioni di Chromium, V8, ANGLE, Dawn, FFmpeg e PDFium; la 45.3.3 porta Node.js 24.22.3. Per Expo non è stata trovata nessuna versione di sicurezza nella settimana.
   - **Perché conta:** l'accesso passa da better-auth e l'app per Mac da Electron. La fusione notturna non porta questi aggiornamenti, perché l'originale è fermo alle stesse versioni.
   - **Proposta:** aggiornare solo questi due pacchetti in uno spazio nuovo dal fork, con la serie completa di prove, poi la procedura solita verso la copia dell'owner.
   - **Fonti:** [better-auth v1.7.26](https://github.com/better-auth/better-auth/releases/tag/v1.7.26), 18/11/2026; [Electron v45.4.1](https://github.com/electron/electron/releases/tag/v45.4.1), 19/11/2026; [Electron v45.3.3](https://github.com/electron/electron/releases/tag/v45.3.3), 14/11/2026.

4. **Concorrenti: permessi per strumento in Grok Bot; agenti personali e contabilità in ChatGPT**
   - **Che cosa:** Grok Bot 1.2.3 permette di impostare ogni strumento di un connettore su «Always allow», «Auto-review», «Needs approval» o «Blocked»; gli amministratori del team limitano gli strumenti del connettore GitHub; il bot tiene memorie separate per persone e organizzazioni, profilo, istruzioni permanenti e progetti. ChatGPT ha il plugin Accounting sul desktop (riconciliazione, bozze di fatture, chiusura del mese) e porta i «dots», agenti personali, in Business Standard negli Stati Uniti; la nuova app per telefono con i dots esclude per ora lo Spazio economico europeo.
   - **Perché conta:** Koala porta agenti Legale e Amministrazione alle piccole imprese, ha approvazioni per azione e un piano di memoria a livelli. Grok Bot è anche il riferimento grafico scelto dall'owner per il koala colorato.
   - **Proposta:** solo da sapere. Se servirà, confrontare i quattro livelli di permesso di Grok Bot con le approvazioni di Koala.
   - **Fonti:** [Grok Bot changelog v1.2.3](https://x.ai/changelog/bot), 18/11/2026; [ChatGPT release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes), 18/11 e 19/11/2026; [ChatGPT Business release notes](https://help.openai.com/en/articles/11391654-chatgpt-business-release-notes), 19/11/2026.

5. **OpenRouter: chiavi di gestione limitate e instradamento per Hugging Face**
   - **Che cosa:** una chiave di gestione di OpenRouter può ora essere in sola lettura, limitata a un solo workspace, o entrambe; prima aveva accesso pieno a tutta l'organizzazione. Lo stesso giorno le chat dei modelli su Hugging Face Inference Providers sono passate all'instradamento di OpenRouter (prezzo, velocità e affidabilità per richiesta, ripiego automatico), con 160 modelli di 38 laboratori.
   - **Perché conta:** OpenRouter è candidato come fornitore di riserva di Koala Gateway, decisione che spetta a owner e Jack. Una chiave limitata riduce il danno se trapela.
   - **Proposta:** se OpenRouter entra, scrivere fra le condizioni che Koala Gateway usa solo chiavi di gestione limitate al proprio workspace, in sola lettura dove basta.
   - **Fonti:** [Tighter Access Controls for Management Keys](https://openrouter.ai/blog/announcements/scoped-management-keys/), 16/11/2026; [OpenRouter Now Powers Inference on Hugging Face](https://openrouter.ai/blog/announcements/hugging-face-inference-providers/), 16/11/2026.

**Altro visto:** Claude Desktop con il canale di aggiornamento «Latest» (17/11, verificata); inferenza protetta in Europa: Orange Business Protected Mode in Francia (17/11, verificata), OVHcloud OCCAM e GPU B300 (19/11, verificata), Privatemode 1.64.0 (14/11) e Phala dstack 0.6.5 (16/11), non aperte; DeepInfra sul gateway europeo di Opper, ma con percorsi negli Stati Uniti (17/11, verificata); Perplexity Orchestrator API (17/11, non aperta); Qwen4 Max e Hy4 flash a prezzo scontato (16/11, non aperte); ANEEmbed 0.1.0, EmbeddingGemma 2 sul Neural Engine del Mac con 7 ms a domanda e 140–270 MB a riposo su M4 (16/11, verificata, progetto di una sola persona); AI Act, consultazione sul modello di valutazione d'impatto sui diritti fondamentali (16/11, non aperta); EDPB sulle clausole per i trasferimenti successivi (13/11, non aperta); linee guida congiunte AI Act e GDPR forse a inizio 2027 (19/11, non aperta); deontologia: laboratorio sull'IA dell'Ordine degli avvocati di Bari (18/11) e linee guida AgID per la pubblica amministrazione in Gazzetta (16/11), non aperte; Rakazo v0.12.0 e v0.13.0, già nel fork; un solo Grok per i prodotti di SpaceX Super Intelligence (14/11, da un post, non confermato); quotazione in borsa di Anthropic (19/11, da un post, non confermato).
