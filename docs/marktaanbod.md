# Advertenties zoeken en controleren

Draai de opdrachten vanuit de projectmap met Python 3, requests en beautifulsoup4. Het script koppelt een aanbod aan de stabiele id in `vehicle_examples`. Per advertentie bewaart het de prijs in euro, de tellerstand, het bouwjaar, de bron, de link en de controledatum in `public_html/data/market-listings.json`. De detailpagina gebruikt deze momentopname. Een prijs of een aangeboden uitvoering kan na controle veranderen.

## Actuele voorbeelden hercontroleren

```bash
python3 scripts/market-listings.py --refresh
```

Een verlopen advertentie of doorverwijzing naar een overzicht verdwijnt uit de actuele selectie. Bij een netwerkfout behoudt een bestaande rij haar laatste prijs en controledatum en krijgt ze de status `unconfirmed`. Het script meldt deze gevallen en eindigt dan met exitcode 1. Bij een mislukte zoekopdracht blijft de vorige momentopname behouden. De uitgave wordt atomair vervangen. Een exclusieve vergrendeling op de uitvoermap voorkomt dat twee gelijktijdige runs elkaars resultaten overschrijven.

## Een persoonlijke zoekopdracht zonder sleutel

```bash
python3 scripts/market-listings.py --public-search --provider mp --vehicle toyota_aygo_2010_10_comfort
python3 scripts/market-listings.py --public-search --provider as24 --vehicle ford_focus_wagon_2010_18
```

Per opdracht zoekt het script eenmaal voor één uitvoering. Het controleert maximaal tien individuele advertenties. Marktplaats geeft de zoekresultaten van de website terug via de openbare JSON-zoekfunctie. Voor AutoScout24 leest het script de Nederlandse resultatenpagina voor het model en het bouwjaar. Een gerichte zoekopdracht kan ook nul vergelijkbare auto's opleveren. De actie volgt geen volgende pagina en vraagt geen account of laadtegoed. Fouten en bereikbaarheidsbeperkingen worden zichtbaar gemeld.

## Zoeken met een API-account

De zoekfunctie vraagt per opdracht één resultatenpagina voor het gekozen voertuig op. Er vindt geen automatische periodieke zoekopdracht plaats. Elk resultaat wordt op de individuele advertentiepagina nagegaan. Bouwjaar, merk, relevante model-, motor- en carrosseriekenmerken en eventueel transmissie moeten overeenkomen. Waar uitrusting of tellerstand afwijkt, dient het resultaat als vergelijkingsmateriaal. Onderhoudsstaat en trekgewicht moeten bij een concreet koopbesluit apart worden vastgesteld.

```bash
python3 scripts/market-listings.py --search --provider mp --vehicle toyota_aygo_2010_10_comfort
python3 scripts/market-listings.py --search --provider as24 --vehicle toyota_corolla_ts_2020_18
```

- **Marktplaats (`mp`).** Stel de omgevingsvariabele `MARKTPLAATS_ACCESS_TOKEN` in met een OAuth-token dat zoekrechten heeft. Het script gebruikt de officiële v2-zoekfunctie. De publiek zichtbare zoekfunctie van de website heeft een afzonderlijk intern endpoint. Voor herhaalde API-import gebruikt het script de gedocumenteerde partnerroute. [Marktplaats zoek-API](https://api.marktplaats.nl/docs/v2/search-advertisements.html) · [Authenticatie](https://api.marktplaats.nl/docs/v2/authentication.html)
- **AutoScout24 (`as24`).** De adapter gebruikt de externe zoekdienst SearchApi met `country=nl` en een eigen `SEARCHAPI_API_KEY`. Een succesvolle zoekopdracht kan op het account credits verbruiken. Locaties buiten Nederland worden overgeslagen. AutoScout24 biedt daarnaast zijn eigen zakelijke GraphQL SEARCH API via aanvraag. Om die rechtstreeks te integreren zijn de toegangsgegevens en het contract van die dienst nodig. [SearchApi voor AutoScout24](https://www.searchapi.io/autoscout24-api) · [AutoScout24 SEARCH API](https://www.autoscout24.de/haendlerportal/schnittstelle-search-api/)

De eerste momentopname is op 14 december 2026 gemaakt door bestaande voorbeeldlinks en individueel geselecteerde openbare advertenties opnieuw te controleren. De persoonlijke zoekroutes zijn vervolgens live op beide platforms gecontroleerd. De twee adapters voor een API-account gaven zonder sleutel HTTP 401 terug. De publieke AutoScout24 MCP-server leverde op 14 december 2026 een sessie, maar antwoordde met HTTP 404 op de initialisatie van die sessie. De persoonlijke AutoScout24-zoekroute gebruikt daarom de resultatenpagina.

## Eén advertentie toevoegen

Gebruik `--url` voor een individueel gevonden advertentieadres, samen met `--provider` en `--vehicle`. Herhalen werkt de bestaande rij bij. Met `--legacy` controleer je de platformlinks uit `market-examples.json`. Als je een nieuwe uitvoering toevoegt aan de catalogus, vul je de herkenningskenmerken in `PROFILES` in het script aan. Gebruik `--output /pad/naar/test.json` om een aparte momentopname te maken.

## Complete voorraden

```bash
./scripts/zoek-voertuigen --alles
node scripts/compare-inventory.mjs
```

De tweede opdracht vergelijkt de laatst gepubliceerde voorraad zonder netwerkverzoeken. Beide opdrachten gebruiken de rekenkern van de website. Voor de eerste opdracht zijn de gebruikelijke lokale RDW-import en MySQL-configuratie nodig.

De [voorraad-API van Auto Duo](https://www.autoduo.nl/api/voorraad) levert één JSON-object met `dealer.name`, `dealer.url`, `count` en de volledige array `vehicles`. Een extra feed moet dezelfde structuur gebruiken. Per beschikbaar voertuig zijn `url` (HTTPS-advertentie bij de dealer), `status` (beschikbaar), `price` (hele euro’s), `priceCurrency` (EUR), `year`, `mileageKm`, `brand`, `model`, `fuel` en `title` nodig. Optioneel zijn `trim`, `powerKw`, `bodyType` en `images` met externe HTTPS-afbeeldingen. Prijs op aanvraag telt apart. De import herkent de statussen verkocht en gereserveerd.

De vraagprijs hoort bij het aangeboden exemplaar. Alleen een eenduidige overeenkomst in merk, model, jaar, aandrijving, carrosserie en vermogen in de RDW-selectie levert een kostenreferentie op. Bij een hybride is het geadverteerde systeemvermogen onvoldoende voor die koppeling. Het trekgewicht van een exemplaar blijft open tot het afzonderlijk is bevestigd.

## Zoekronde per RDW-uitvoering

```bash
python3 scripts/zoek-uitvoeringen.py
python3 scripts/zoek-uitvoeringen.py --alleen-marktplaats
python3 scripts/zoek-uitvoeringen.py --limiet 5 --pauze 1
python3 scripts/zoek-uitvoeringen.py --status
python3 scripts/zoek-uitvoeringen.py --nieuwe-ronde --paginas 2
```

De lijst komt uit de actuele vergelijkingsdatabase-export. Iedere uitvoering heeft een eigen RDW-motor-ID. De wachtrij behandelt de meest geregistreerde personenauto’s eerst en de kampeerwagens daarna. Voor kampeerwagens telt ook de Marktplaats-categorie Campers mee. Het script zoekt een foto in de gelicentieerde modelfotocatalogus en probeert voor ontbrekende foto’s Wikipedia en Wikimedia Commons. Op de detailpagina staat de fotograaf en licentie. De foto blijft op de bronserver.

Bij een Marktplaats-kandidaat bewaart het script de bronlink naar de hoofdfoto. Die verschijnt op de detailpagina bij de bijbehorende advertentie. In een lopende ronde controleert het script ook oudere zoekresultaten met kandidaten nog één keer op foto's. Het koppelt een nieuwe fotolink als dezelfde advertentie op de gecontroleerde zoekpagina’s terugkomt. De oorspronkelijke prijs en datum blijven bewaard.

Daarna zoekt het script rechtstreeks op de openbare zoekpagina van Marktplaats en via Wield bij AutoScout24 Nederland. Met `--alleen-marktplaats` sla je de foto en AutoScout24 over. Dit gebruikt dezelfde ronde en voortgang. De directe zoekroute heeft een eigen wachttijd bij HTTP 429 of 403. Het script stopt dan en vermeldt wanneer je kunt hervatten. Een sleutel is niet nodig. De standaard is één resultaatpagina per bron en één seconde pauze tussen stappen. Gelijke zoekopdrachten worden binnen de ronde hergebruikt. Bij een doorverwijzing of een ontbrekende AutoScout24-modelpagina probeert het script het merk en filtert het de resultaten op het model. Zoekfouten blijven zichtbaar en kunnen bij een volgende run opnieuw worden geprobeerd. Het script respecteert de limiet van 60 Wield-aanvragen per uur voor AutoScout24 en een eventueel langere wachttijd van de bron. Reken voor duizenden uitvoeringen op meerdere dagen.

De voortgang staat in `data/uitvoeringen.sqlite3`. Op iedere doorzochte RDW-motordetailpagina verschijnen de individuele advertentielinks met vraagprijs, controledatum en waar bekend jaar en tellerstand. Een gevonden advertentie kan bij een andere motor of carrosserie horen. Als een zoekresultaat expliciet een Nederlands kenteken en tellerstand bevat, controleert het script merk, model, motor, carrosserie en jaar bij de RDW. Alleen bevestigde prijswaarnemingen gaan bij afronding van de aanroep naar de gewone vergelijkingsdatabase. De zoekronde en gevonden kandidaten zijn lokale gegevens.
