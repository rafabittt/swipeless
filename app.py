"""Swipeless como app de Mac.

O servidor roda por dentro e a interface abre numa janela própria (WebKit), sem
navegador e sem Terminal. O pacote Swipeless.app sai de scripts/build-mac.sh.
Para testar sem empacotar: uv run --with pymobiledevice3 --with pywebview python app.py
"""

from __future__ import annotations

import sys
import threading
from pathlib import Path

import webview

import server
import updater

# Porta fixa: a página guarda o rascunho por endereço, então ele só continua entre
# uma abertura e outra se o endereço for o mesmo. 5188 não briga com o 5178 do Terminal.
APP_PORT = 5188
LOG = Path.home() / ".swipeless" / "app.log"


def main() -> None:
    if getattr(sys, "frozen", False):
        # Aberto pelo Finder não há terminal: erros vão para ~/.swipeless/app.log.
        LOG.parent.mkdir(parents=True, exist_ok=True)
        sys.stdout = sys.stderr = open(LOG, "a", buffering=1, encoding="utf-8")

    server.APP_MODE = True
    httpd, url = server.start(APP_PORT)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    print(f"Swipeless.app em {url}")

    webview.settings["ALLOW_DOWNLOADS"] = True  # Exportar JSON
    window = webview.create_window(
        "Swipeless",
        url,
        width=1440,
        height=900,
        min_size=(1024, 680),
        background_color="#EBE7DE",
    )
    # Busca versão nova no GitHub (só empacotado). Para trocar o app, fecha a janela e sai.
    updater.start(window.destroy)
    webview.start(private_mode=False)  # guarda o rascunho entre aberturas
    httpd.shutdown()


if __name__ == "__main__":
    main()
