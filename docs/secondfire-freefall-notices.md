# Freefall e dipendenze

Secondfire distribuisce il [motore di Freefall 0.3.0](https://github.com/walidboulanouar/freefall/tree/8fc22dd0255aebf05d1aa777dd2920ebdcdd472a) senza modificare il suo codice. I moduli di collegamento di Secondfire restano separati. La licenza qui sotto si riferisce a Freefall.

Nell'app per computer scegliere **Aiuto**, poi **Mostra le licenze di Freefall**. Il file `THIRD-PARTY-NOTICES.txt` raccoglie i testi originali. Accanto si trova `Freefall-LICENSE.txt`. Sul computer del bot entrambi sono in `/opt/secondfire-freefall/`. Telefono e browser non distribuiscono il motore.

## Freefall

```text
MIT License

Copyright (c) 2026 Freefall contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Componenti distribuiti con il motore

La preparazione dei pacchetti verifica gli archivi e usa i testi inclusi nelle versioni installate. Ogni collegamento porta alla distribuzione del componente, con il relativo codice sorgente.

| Componente                                                                     | Licenza o avviso                                                                                   |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| [AnyIO 4.16.0](https://pypi.org/project/anyio/4.16.0/)                         | MIT                                                                                                |
| [certifi 2026.11.20](https://pypi.org/project/certifi/2026.11.20/)             | Mozilla Public License 2.0 per la raccolta dei certificati                                         |
| [h11 0.16.0](https://pypi.org/project/h11/0.16.0/)                             | MIT                                                                                                |
| [HTTP Core 1.0.9](https://pypi.org/project/httpcore/1.0.9/)                    | BSD a tre clausole                                                                                 |
| [HTTPX 0.29.0](https://pypi.org/project/httpx/0.29.0/)                         | BSD a tre clausole                                                                                 |
| [idna 3.20](https://pypi.org/project/idna/3.20/)                               | BSD a tre clausole                                                                                 |
| [Pillow 13.0.0](https://pypi.org/project/pillow/13.0.0/)                       | MIT-CMU e avvisi delle librerie native, fra cui FreeType e il software dell'Independent JPEG Group |
| [python-socks 3.2.2](https://pypi.org/project/python-socks/3.2.2/)             | Apache 2.0                                                                                         |
| [typing_extensions 4.16.0](https://pypi.org/project/typing-extensions/4.16.0/) | PSF 2.0                                                                                            |
| [websockets 15.0.1](https://pypi.org/project/websockets/15.0.1/)               | BSD a tre clausole                                                                                 |

Il computer personale include [CPython 3.13.18, distribuzione del 24 novembre 2026](https://github.com/astral-sh/python-build-standalone/releases/tag/20261124). Il file degli avvisi riporta la licenza dell'interprete installato e i [testi del rilascio](https://github.com/astral-sh/python-build-standalone/tree/48d61fcd7d85d7013b95576f62f779008c316a63) per le librerie della piattaforma. La preparazione esclude gli strumenti di installazione, Tk e il modulo Berkeley DB.

Il computer del bot usa Python e i pacchetti di sistema dell'immagine Debian. I relativi avvisi rimangono in `/usr/share/doc/` e le licenze comuni in `/usr/share/common-licenses/`. La raccolta comprende anche gli avvisi di PyGObject, AT-SPI, XInput, Python Xlib e delle librerie X11 incluse con Pillow per Linux.
