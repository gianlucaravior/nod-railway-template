# Nod VPS Template

Ein GitHub-Template, um [Nod](https://github.com/n8n-io/nod) auf einem eigenen VPS mit Docker Compose zu betreiben. Der Stack folgt Nod `nod-v0.10.6` und dessen offizieller Self-Host-Architektur. Er ist für einen vorhandenen Cloudflare Tunnel und das externe Docker-Netzwerk `cloudflared-net` vorbereitet.

## Architektur

- `nod-server` ist die einzige Nod-Komponente im externen Netzwerk `cloudflared-net`. In Cloudflare Tunnel als Service-Ziel `http://nod-server:4310` verwenden.
- PostgreSQL, Workspace, Browser und der Runtime-Proxy sind nur in internen Projekt-Netzwerken erreichbar. Es werden keine Host-Ports veröffentlicht.
- Der Nod-Server führt keine Docker-Befehle direkt aus. Der Runtime-Proxy stellt eine gefilterte Docker-API bereit, die für Workspace- und Browser-Aufgaben benötigt wird.
- Die Daten liegen in Docker-Volumes. `NOD_VAULT_KEY` muss zusammen mit Datenbank-Backups sicher aufbewahrt werden.

## Voraussetzungen

- Linux-VPS mit Docker Engine und Docker Compose v2.
- Das externe Docker-Netzwerk `cloudflared-net` ist bereits vorhanden. Der laufende cloudflared-Container muss diesem Netzwerk ebenfalls angehören.
- DNS/Tunnel für `nod.rav-cloud.de` leitet auf `http://nod-server:4310`.
- Mindestens 2 CPU-Kerne und ausreichend Speicherplatz. Nod empfiehlt 8 GB RAM für den gesamten Stack; die unten gesetzten Limits sind ein sparsamer Kompromiss für einen VPS, auf dem diesem Stack etwa 6 GiB zur Verfügung stehen.
- Die GHCR-Pakete dieses Repositories sind öffentlich lesbar, oder der VPS ist für `ghcr.io` angemeldet.

## Bereitstellung

1. Im GitHub-Repository **Use this template** wählen, ein neues Repository erstellen, dort GitHub Actions aktivieren und das Repository klonen.
2. `example.env` nach `.env` kopieren. Image-Eigentümer und `latest`-Tag sind für dieses Repository direkt in `compose.yaml` festgelegt; für ein Template unter einem anderen GitHub-Eigentümer siehe den Hinweis unter „ServerKit“.
3. Die drei Secrets generieren und in `.env` eintragen:

   ```sh
   openssl rand -hex 32  # NOD_AUTH_TOKEN
   openssl rand -base64 32  # NOD_VAULT_KEY (genau 32 dekodierte Bytes)
   openssl rand -hex 32  # POSTGRES_PASSWORD
   ```

   Werte nicht committen oder in Logs/Chats teilen. Eine vorhandene Installation muss ihren bisherigen Vault-Schlüssel beibehalten.

4. Das gemeinsame Netzwerk und den cloudflared-Container prüfen:

   ```sh
   docker network inspect cloudflared-net
   docker network connect cloudflared-net <cloudflared-containername>
   ```

   Den zweiten Befehl nur ausführen, wenn cloudflared noch nicht mit dem Netzwerk verbunden ist. Falls das Netzwerk noch nicht existiert, zuerst `docker network create cloudflared-net` ausführen. Compose erstellt oder verändert das gemeinsam verwaltete externe Netzwerk absichtlich nicht.

5. Den gewünschten Nod-Release-Pin in `NOD_VERSION` eintragen. Das Image-Workflow-Dispatch oder einen Commit auf `main` ausführen und warten, bis die vier GHCR-Pakete gebaut und sowohl mit Versions-Tag als auch `latest` veröffentlicht wurden. Die Pakete unter **Packages** müssen öffentlich lesbar sein; alternativ auf dem VPS `docker login ghcr.io` mit einem Token mit `read:packages` ausführen.
6. Den Stack starten:

   ```sh
   docker compose pull
   docker compose up -d --wait
   docker compose ps
   docker compose logs -f server
   ```

7. `https://nod.rav-cloud.de` öffnen und `NOD_AUTH_TOKEN` aus `.env` eingeben.

## RAM-Limits

`compose.yaml` begrenzt Server auf 1536 MiB, Workspace auf 1024 MiB, Browser auf 2048 MiB und PostgreSQL auf 512 MiB. Runtime und Workspace-Firewall haben zusätzlich feste Limits von 128 MiB und 64 MiB. Die Summe der Obergrenzen liegt damit bei rund 5,2 GiB und lässt etwas Reserve bei etwa 6 GiB verfügbarer VPS-Kapazität. Die Standardwerte stehen direkt in Compose und sind dort bei Bedarf anzupassen. Das sind **Obergrenzen, keine reservierte RAM-Menge**. Wenn Browser- oder Workspace-Aufgaben regelmäßig an ein Container-Limit stoßen, die konkrete Container-Auslastung beobachten und nur bei vorhandenem Host-Puffer schrittweise erhöhen. Bei parallelen Browser-Aufgaben kann Nod mehr Speicher benötigen.

## ServerKit

Dieses Repository ist als GitHub-Template für einen VPS verwendbar. Für den verlässlichsten Betrieb den Stack aus dem geklonten Repository mit Docker Compose starten. Wenn ServerKit in deiner Installation Git-Repositories oder Compose-Anwendungen importieren kann, kann das geklonte Repository dort verbunden werden. Dabei sicherstellen, dass ServerKit die externe Netzdefinition, feste `container_name`-Werte, internen Netzwerke, Volumes und Umgebungsvariablen-Schlüssel unverändert erhält. Keine zusätzlichen öffentlichen Ports oder Proxy-VHosts für interne Dienste aktivieren.

**Wichtig bei ServerKit-Deployments:** `example.env` wird nicht automatisch geladen. Die Image-Namen (`ghcr.io/gianlucaravior/nod-vps-*:latest`) sind deshalb direkt in `compose.yaml` eingetragen. Geheimnisse stehen in Compose nur als Schlüssel ohne Wert. Trage sie in ServerKit als Variablen der jeweiligen Services ein: beim Server `NOD_AUTH_TOKEN`, `NOD_VAULT_KEY` und `DATABASE_URL`; bei PostgreSQL `POSTGRES_PASSWORD`. `DATABASE_URL` muss dasselbe Passwort enthalten, zum Beispiel `postgresql://nod:<POSTGRES_PASSWORD>@postgres:5432/nod`. Setze die Variablen vor dem Start, nicht erst nach dem Deployment. Für manuelles Compose `example.env` nach `.env` kopieren und die Werte dort eintragen.

Bei einem GitHub-Template, das unter einem **anderen** Eigentümer erstellt wird, müssen die `ghcr.io/gianlucaravior/...`-Image-Adressen geändert werden, weil die Actions des neuen Repositorys unter dessen eigenem Eigentümer veröffentlichen.

Die GHCR-Pakete dieses Forks können privat sein. Für einen privaten Fork braucht der VPS Registry-Zugang; alternativ Packages nach Prüfung öffentlich freigeben. Dieses Template setzt keinen automatisch installierbaren Eintrag im herstellereigenen ServerKit-Katalog voraus.

## Updates und Wiederherstellung

- Für ein Nod-Upgrade `NOD_VERSION` aktualisieren und den Workflow abwarten. Compose verwendet danach das neu veröffentlichte `latest`-Image; `docker compose pull && docker compose up -d --wait` aktualisiert den Stack. Geänderte Upstream-Konfigurationen und die Versionsprüfung in `test/deployment.test.mjs` vor dem Update kontrollieren.
- Vor Updates alle persistenten Volumes sichern. Insbesondere PostgreSQL und `/var/lib/nod` nicht löschen.
- Für Wiederherstellung Datenbank, Nod-Daten und den exakt zugehörigen `NOD_VAULT_KEY` zurückspielen. Ohne diesen Schlüssel sind gespeicherte Zugangsdaten nicht entschlüsselbar.
- Rollback: Die fünf `image:`-Einträge in `compose.yaml` vorübergehend von `latest` auf die vorherige Versionsnummer setzen (der Workspace verwendet denselben Image-Tag an zwei Stellen), dann `docker compose pull && docker compose up -d --wait` ausführen. Nach dem Rollback die Tags wieder auf `latest` stellen.

## Sicherheitshinweise

Der Image-Workflow baut die gepinnte Nod-Version mit Debian 13 (Trixie), installiert verfügbare Debian-Updates und aktualisiert die betroffenen Node- und Python-Abhängigkeiten vor dem Build. Trivy blockiert die Veröffentlichung bei kritischen Schwachstellen mit verfügbarem Fix; Befunde ohne Fix bleiben im Scanbericht sichtbar. Im Workspace ist der yt-dlp-Extractor für Shahid deaktiviert, weil Upstream dafür Zugangsdaten mitliefert. Andere yt-dlp-Quellen bleiben verfügbar.

Der Runtime-Container bindet `/var/run/docker.sock` ein. Der Proxy begrenzt die Docker-API auf die vom Nod-Server benötigten Operationen für Workspace und Browser; der Nod-Server selbst erhält den Socket nicht. Der Socket bleibt dennoch eine hochprivilegierte Host-Schnittstelle: Den Runtime-Dienst ausschließlich am internen `control`-Netz betreiben, seine Proxy-Regeln aktuell halten und keine untrusted Personen auf diese Installation zugreifen lassen. Der Nod-Zugangstoken gewährt vollen Zugriff auf die persönliche Assistenz.

Die `workspace-network`-Firewall aus Upstream blockiert private und reservierte IPv4-Ziele sowie externe IPv6-Ziele aus dem Workspace. Sie nicht entfernen oder durch eine normale direkte Workspace-Netzverbindung ersetzen.

## Tests

```sh
node --test test/*.test.mjs
```

Die Tests prüfen Deployment-Netze, Container-Namen, Image-Pins und den Ausschluss obsoleter Plattform-Artefakte. Zusätzlich lokal mit ausgefüllter `.env` `docker compose config` ausführen.
