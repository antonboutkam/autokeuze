Werk de gegevens van mijn autokeuze-tool bij.

Project:
~/Documents/sites/autokeuze

Website:
http://autokeuze.nuidev.nl

Mijn opdracht voor deze update:
[OMSCHRIJF HIER WAT JE ZOEKT OF PLAK HIER ADVERTENTIELINKS]

Voorbeelden:
- Zoek vijf elektrische occasions onder de € 18.000 die minimaal
  750 kg geremd mogen trekken.
- Voeg deze drie AutoScout24-advertenties toe: [links].
- Controleer of de huidige vraagprijzen en advertenties nog actueel zijn.
- Voeg een Toyota Corolla Touring Sports Hybrid uit 2021 toe en vergelijk
  die met de auto's die al in mijn bestand staan.

Werkwijze:

1. Lees eerst de bestaande projectinstructies, het JSON-schema en de
   huidige dataset. Behoud de bestaande structuur en gegevens, tenzij een
   wijziging noodzakelijk is en je die duidelijk kunt onderbouwen.

2. Verzamel en controleer actuele gegevens uit beschikbare bronnen.
   Gebruik waar mogelijk de advertentie zelf, fabrikantgegevens en
   officiële Nederlandse bronnen voor bijvoorbeeld belastingen en
   voertuigspecificaties.

3. Als je een opgegeven advertentie niet kunt openen, achterhaal dan
   niet zelf een kenteken of verzin geen advertentiegegevens. Leg uit
   welke gegevens ontbreken en vraag mij indien nodig om de advertentietekst
   of een screenshot. Voeg eventueel wel een apart gemarkeerd hypothetisch
   modelvoorbeeld toe als dat zinvol is.

4. Voeg voor iedere nieuwe auto, voor zover bekend, toe:
   - merk, model, specifieke uitvoering, bouwjaar, brandstof en transmissie;
   - vraagprijs, kilometerstand, locatie, advertentie-URL en controledatum;
   - relevante technische gegevens en verbruik;
   - maximaal geremd en ongeremd trekgewicht;
   - aanwezigheid van een trekhaak, als dit expliciet bekend is;
   - aandachtspunten voor onderhoud, betrouwbaarheid en eventuele accu;
   - drie scenario's voor relevante kosten, restwaarde en andere
     onzekere gegevens;
   - bronnen, peildata, aannames en een indicatie van de betrouwbaarheid.

5. Maak onderscheid tussen:
   - feiten uit de specifieke advertentie;
   - algemene gegevens van een vergelijkbaar model;
   - eigen schattingen;
   - onbekende of nog te controleren informatie.

   Presenteer gegevens van een vergelijkbare uitvoering niet als bewezen
   gegevens van de geadverteerde auto.

6. Werk prijzen, belastingtarieven en andere tijdgevoelige aannames bij
   als dat nodig is voor deze opdracht. Behoud de mogelijkheid om te zien
   wanneer gegevens zijn gecontroleerd. Verander geen persoonlijke
   instellingen zonder duidelijke reden.

7. Voeg auto's toe zonder bestaande auto's ongemerkt te verwijderen of
   te dupliceren. Controleer of het JSON-bestand geldig blijft en of de
   applicatie de bijgewerkte gegevens kan lezen.

8. Controleer na afloop de relevante weergave en berekeningen. Geef mij
   een korte samenvatting van:
   - welke auto's zijn toegevoegd of bijgewerkt;
   - de belangrijkste verschillen en aandachtspunten;
   - welke gegevens nog gecontroleerd moeten worden;
   - welke advertenties of bronnen niet toegankelijk waren.

Voer de wijziging daadwerkelijk door in de dataset van de tool.

### Vraagprijzen ophalen voor een model

Vanuit de projectmap controleert dit commando maximaal drie openbare AutoTrack-advertenties per model. De volgorde komt van de aanbieder.

```bash
python3 scripts/collect-motor-prices.py --model skoda/fabia --model suzuki/swift --per-model 3
```

Je kunt ook herhaaldelijk `--url` meegeven voor specifieke AutoTrack-advertenties of bestaande Autocoach-kentekens als losse argumenten. De collector accepteert een AutoTrack-occasion met voorraadstatus, eurovraagprijs, kilometerstand en kenteken. Hij controleert het merk en het jaar van eerste toelating, haalt motor en trekgewichten bij de RDW op en bewaart de bron en waarnemingsdatum. De vergelijker koppelt de occasion aan dezelfde geregistreerde motor, carrosserie en hetzelfde jaar. Een prijs blijft een waarneming van één exemplaar. Een controle op een nieuwe datum voegt historie toe. Met `--output /pad/naar/proef.json` kun je een proef draaien zonder de vergelijking te publiceren.

### Dekking van het trekgewicht

De reguliere RDW-import telt per technische uitvoering hoeveel registraties een geremd en ongeremd trekgewicht hebben. Voor de bestaande snapshot met de bijbehorende lokale bronbestanden kun je die telling alsnog toevoegen:

```bash
.venv/bin/python scripts/enrich-rdw-towing.py --downloads tmp/rdw-shards
```

De lokale projectomgeving bevat DuckDB 1.5.6. Het script controleert het aantal kentekenregistraties per technische groep voordat het de index publiceert. De standaardrun bouwt daarna MySQL en de browserexport opnieuw op. Gebruik voor een losse controle `--output /pad/naar/proefcatalogus`. Als het gewicht bij een deel van een profiel ontbreekt, toont het formulier voor dat remtype ‘Onbekend’. Een geregistreerde nul telt als bekend.

### Advertentiefoto’s

De twee prijscollectors zoeken na een reguliere import ook de ontbrekende foto’s op. Om alle hoofdfoto’s te hercontroleren, voer je vanuit de projectmap `python3 scripts/listing-photos.py` uit (Python met requests, BeautifulSoup en Pillow). Het script controleert de identiteit van de detailpagina en leest de afmetingen van de afbeelding bij de aanbieder. De foto-index bevat alleen koppelingen per advertentie-URL. De browser laadt de afbeelding bij de bron. Bij ontbrekend advertentiebeeld kan het overzicht een bestaande Wikimedia-modelfoto gebruiken wanneer model en bouwjaar overeenkomen. Die foto draagt het label ‘Modelfoto’.

### Foto’s voor de landelijke modelvergelijking

Met `python3 scripts/collect-model-photos.py` werk je de fotocatalogus bij vanuit de projectmap. Het script gebruikt requests, BeautifulSoup en Pillow. Het leest de modellen uit de actuele vergelijkingsdatabase-export en vraagt de afbeeldingen en licentiegegevens op bij Wikipedia en Wikimedia Commons. Gedownloade WebP-bestanden staan in `public_html/assets/cars/models`. De koppelingen en naamsvermelding staan in `public_html/data/model-photos.json`. Bronantwoorden worden tijdelijk bewaard in `tmp`.

De vergelijker geeft voorrang aan een gecontroleerde voorbeeldfoto voor de uitvoering of carrosserie. Bij een eenduidige productieperiode kan hij een foto van de generatie tonen. In overige gevallen draagt de foto het bijschrift ‘Voorbeeld van de modelreeks’. Daarbij kunnen bouwjaar, carrosserie en uitvoering afwijken. De echte foto bij een individuele advertentie behoudt voorrang.
