# Autokeuze

Start de vergelijker vanuit een nieuwe checkout met de meegeleverde voorbeelddataset.

```bash
cp -n public_html/data/cars.example.json public_html/data/cars.json
python3 -m http.server 8080 --bind 127.0.0.1 --directory public_html
```

Open http://127.0.0.1:8080/. De demo bevat modelvoorbeelden en een landelijke vergelijkingsselectie. Eigen voertuigen, kostenhistorie en persoonlijke keuzes worden lokaal beheerd. De volledige technische RDW-catalogus kun je apart opbouwen met de instructies hieronder.

## Alle RDW-uitvoeringen nalopen

```bash
python3 scripts/zoek-uitvoeringen.py
```

Per motoruitvoering zoekt het script eerst een modelfoto, dan op Marktplaats en dan op AutoScout24. Het bewaart de resultaten na iedere stap. Met Ctrl-C onderbreek je de ronde. Hetzelfde commando gaat verder. Bekijk de [instellingen, voortgang en bronlimieten](docs/marktaanbod.md#zoekronde-per-rdw-uitvoering).

## Voertuigen zoeken en foto’s toevoegen

Voer deze commando’s uit in de projectmap met Python 3, requests, beautifulsoup4 en Pillow. Installeer ontbrekende pakketten indien nodig via `python3 -m pip install requests beautifulsoup4 Pillow` in een virtuele omgeving.

```bash
./scripts/zoek-voertuigen --alles
./scripts/zoek-voertuigen
./scripts/zoek-voertuigen toyota_aygo_2010_10_comfort
./scripts/zoek-voertuigen toyota_aygo_2010_10_comfort --provider mp
python3 scripts/collect-motor-prices.py --model skoda/fabia --per-model 3
python3 scripts/listing-photos.py --missing
python3 scripts/collect-model-photos.py
```

Met `./scripts/zoek-voertuigen --alles` haal je per aangesloten voorraadbron alle modellen in één keer op. De eerste bron is de openbare Auto Duo-voorraad in De Kwakel. De import controleert het brontotaal, werkt de lokale MySQL-database en browserexport bij en toont de vijf goedkoopste doorrekenbare advertenties op basis van de datasetinstellingen. De site gebruikt ook je eigen browserinstellingen. Open `index.html?aanbod=advertenties` voor het hele advertentieoverzicht. Eerder waargenomen platformadvertenties tellen mee met hun eigen controledatum. De openbare zoekpagina’s van Marktplaats, AutoScout24 en AutoTrack leveren hier geen integrale landelijke voorraad.

Een actuele voorraad vervangt de vorige voor dezelfde aanbieder. Daardoor verdwijnen verkochte en verwijderde auto’s uit het actieve aanbod en blijven eerdere prijswaarnemingen in MySQL staan. Als een aangevraagde feed onbereikbaar of onvolledig is, stopt de import vóór publicatie. Voor een extra voorraad in hetzelfde JSON-formaat gebruik je `--alles --feed /pad/naar/voorraad.json` of een HTTPS-feed. Geef deze optie eenmaal per extra bron op. Volgende bulkimports verversen alle lokaal opgeslagen bronadressen. Het formaat en de verplichte velden staan in [de bronbeschrijving](docs/marktaanbod.md#complete-voorraden).

Zonder argumenten toont het zoekscript de ondersteunde profielen. Met een profiel doorzoekt het de openbare zoek-API van Marktplaats en de openbare zoekpagina van AutoScout24. Met `--provider mp` of `--provider as24` kies je één bron. Het controleert de detailpagina’s en koppelt de passende advertenties aan het model. Een volledige run ververst ook de fotokoppelingen. Met een lokale databaseconfiguratie en RDW-import wordt ook de landelijke vergelijking herbouwd. Voor een afzonderlijke zoekproef gebruik je `--output /tmp/zoekproef.json`.

De AutoTrack-collector zoekt ook op merk/model buiten de vaste zoekprofielen. De reguliere import hiervan vereist de lokale RDW- en database-inrichting. Bij `listing-photos.py` hercontroleer je alle advertentiefoto’s door `--missing` weg te laten. De detailpagina gebruikt de afbeelding bij de aanbieder, of een herkenbaar gelabelde modelfoto wanneer die beschikbaar is. Bij verdwenen bronbeelden kan een volgende controle een nieuwe URL vinden.

## Gebruik

- Stel de kilometers, gebruiksperiode en eigen inleg in en open **Alle instellingen** voor budgetten, rente, looptijd, laadprijzen en vaste lasten. Een leeg prijs- of renteveld gebruikt de waarde uit het gekozen scenario.
- Kies per auto **Vergelijk**. De tabel kan alle drie scenario’s naast elkaar tonen. **Details** opent de eigen pagina van de auto met de kostenopbouw, bronnen, aanpasbare cijfers en begroting per jaar.
- Open **Begroting** voor de kosten van alle auto’s per jaar of cumulatief. De berekening verdeelt de afschrijving over de gekozen periode en neemt rente mee in het jaar waarin je die betaalt. Klik op een auto voor de kasuitgaven per jaar en de afrekening bij verkoop.
- Kies bij **Mijn Knaus 8203** een rekengewicht tussen 641 kg leeg en 900 kg maximaal beladen. De standaard is 900 kg. Je kunt ook zelf een ander gewicht invoeren. Kies geremd, ongeremd of onbekend en vink **Moet mijn Knaus kunnen trekken** aan om het overzicht te filteren. Het scenarioformulier neemt de instelling over en laat je een ander gewicht doorrekenen. Controleer bij aankoop het specifieke kenteken, de trekhaak en de caravan.
- Bewerk of importeer de dataset via **Dataset beheren**. Na validatie toont de app hoeveel records zijn toegevoegd, gewijzigd of verwijderd. Pas na **Dataset vervangen** wordt de import actief. De vorige versie blijft als herstelkopie in dezelfde browser. Exporteer actuele gegevens om ze mee te nemen naar een andere browser.

Import, persoonlijke instellingen en aanpassingen per auto blijven in de browser. Een datasetexport bevat de oorspronkelijke JSON-gegevens van de actieve dataset. Persoonlijke rekeninstellingen en wijzigingen per auto staan daar los van.

## RDW-catalogus

Vanuit het auto-overzicht opent **Zoek motoruitvoeringen in de RDW-catalogus** een selectie van maximaal 3.000 motoruitvoeringen. Een selectie combineert merk en RDW-modelnaam met aandrijving, carrosserie, cilinderinhoud en afzonderlijke motorvermogens (gemiddelde per technische RDW-groep, afgerond op hele kW). Jaren worden samengevoegd. Per merk/modelnaam met een combinatie van minstens 100 registraties krijgt eerst de meest geregistreerde combinatie een plek. Overige plekken gaan naar de meest geregistreerde alternatieven. De selectie omvat ondersteunde aandrijvingen met bekende cilinderinhoud of volledig elektrische aandrijving. Zeldzame combinaties blijven in de technische catalogus beschikbaar. Het geselecteerde jaar staat aanvankelijk op het jaar met de meeste registraties voor die uitvoering.

De zoekpagina opent de bijbehorende technische groepen en de kostenraming voor het gekozen jaar. Je kunt een groepsbegroting bewaren of bij de RDW-uitvoeringen een specifieke variant toevoegen. De detailpagina bewaart dan de motorinformatie en de RDW-codes. Een commerciële uitvoering zoals Comfortline kun je aanvullen uit de advertentie. Een RDW-catalogusprijs is de oorspronkelijke nieuwprijs. De koopprijs voor een begroting komt uit je eigen invoer of een concrete occasion.

Met `python3 scripts/import-rdw.py --index-models` herbouw je de selectie uit de bestaande lokale blokken zonder nieuwe RDW-download. Een volledige import bouwt de selectie automatisch.

Via de **volledige technische catalogus** kun je personenauto’s met eerste toelating tussen 2005 en 2026 op merk, jaar en model zoeken. De catalogus bewaart de RDW-uitvoeringen met hun technische codes. Het overzicht groepeert ze per merk en jaar op model, carrosserie, aandrijving, MRB-gewichtsklasse, bandbreedte van het testverbruik en geschiktheid voor je trekgrens. Klap een groep uit voor de uitvoeringscodes en om een uitvoering toe te voegen. Het overzicht toont per groep het bereik van bekende catalogusprijzen en testverbruik per meetmethode. Per RDW-uitvoering is de catalogusprijs de mediaan van de ingevulde bedragen. Catalogusprijzen zijn oorspronkelijke nieuwprijzen. Voor de begroting kun je bij het toevoegen van een uitvoering zelf een aankoopprijs invullen. De overige kosten vul je in de autodetails in. Alleen uitvoeringen die je selecteert komen in de vergelijkingslijst van je browser.

Gebruik een gelijke rekenprijs om groepen te vergelijken. De maximale vraagprijs houdt rekening met je aankoopgrens, eigen inleg, leenlimiet, de eventuele grens voor maanduitgaven en het gemiddelde maandbedrag inclusief afschrijving. De links op AutoScout24 en Marktplaats gebruiken het berekende maximum. Marktplaats rondt omlaag op een beschikbare prijsstap.

Voor RDW-groepsbegrotingen rekent het realistische scenario met de bovengrens van het geregistreerde testverbruik plus 12%, een verzekeringsraming van € 70 per maand en een onderhoudsreserve op basis van leeftijd, aandrijving en jaarkilometers. Restwaarde is een geschat percentage van de aankoopprijs op basis van leeftijd, gebruiksduur en afstand. De automatische MRB gebruikt de [Noord-Hollandse gewichtstabel 2026](https://www.autoplaat.nl/wegenbelasting/noord-holland), met het gewone LPG-tarief en zonder diesel-fijnstoftoeslag. Voor andere provincies vul je zelf een MRB-bedrag in. Bij ontbrekende verbruiks- of MRB-gegevens blijft het bijbehorende totaal open totdat je die kosten kunt invullen.

De twee openbare RDW-bronnen zijn [Gekentekende voertuigen](https://opendata.rdw.nl/Voertuigen/Open-Data-RDW-Gekentekende_voertuigen/m9d7-ebf2) en [Gekentekende voertuigen — brandstof](https://opendata.rdw.nl/Voertuigen/Open-Data-RDW-Gekentekende_voertuigen_brandstof/8ys7-d773), beide CC0. De import koppelt de bronbestanden op kenteken. De gepubliceerde catalogus bevat uitsluitend gegevens per uitvoeringsgroep. De browser haalt de kleine index pas op bij het openen van de catalogus en leest vervolgens alleen bestanden voor het gekozen merk en jaar.

Voor een nieuwe peildatum, installeer Python DuckDB en draai vanuit de projectmap

```bash
python3 scripts/import-rdw.py --downloads tmp/rdw-download-2026-12-12 --date 2026-12-12
```

Gebruik een nieuwe downloadmap om de bronnen opnieuw op te halen. Met dezelfde downloadmap worden voltooide CSV-bestanden hergebruikt. Tijdelijke bronbestanden en de bouwdatabase staan buiten `public_html`. Het script schrijft de bestanden in `public_html/data/rdw` en publiceert de nieuwe index als laatste. Bestaande bestanden kunnen nog door eerder geopende cataloguspagina’s worden gebruikt.

## Werkelijke autokosten

De kaart **Mijn auto** staat in het overzicht en heeft een eigen detailpagina. Het bronbestand bevat de Focus in `owned_vehicles`, gekoppeld aan het modelvoorbeeld via `base_vehicle_id`. De laatst geregistreerde kilometerstand en het trekgewicht staan in hetzelfde bronbestand.

De dataset bevat voor de Focus opgetelde werkelijke uitgaven in `owned_vehicles[].actual_costs`. Kies bij je Focus en bij een kandidaat **Vergelijk** om de historische kosten en toekomstbegrotingen naast elkaar te zetten. Een recenter kostenbestand kun je op de detailpagina importeren. Die import blijft in de browser.

De meerjarenbegroting voor de Focus rekent alsof je hem opnieuw koopt voor de oorspronkelijke aanschafprijs en bij de oorspronkelijke kilometerstand. Ze gebruikt de geregistreerde onderhoudskosten en verzekeringspremie, met circa 9 l/100 km. De standaardbrandstofprijs per liter is afgeleid uit de geregistreerde kosten per kilometer. Een ingevulde benzineprijs geldt ook voor de Focus. Voor wegenbelasting en restwaarde gebruikt de begroting schattingen. Schade, parkeren en boetes zijn zichtbaar in de historie.

Een kostenbestand heeft `schemaVersion: 1` en een lijst `cars`. Elke auto heeft een unieke `id`, `name`, de eerste en laatste datum (`from` en `through` als JJJJ-MM-DD) en een lijst `notes` voor bron en dekking. Geef de bedragen in euro's op, met `null` voor onbekende bedragen en negatieve bedragen voor netto vergoedingen. `purchase` en `sale` zijn afzonderlijke bedragen. `costs` bevat `energy`, `tax`, `insurance`, `maintenance`, `damage`, `parking`, `roadside`, `fines` en `other`. Geef eventuele betalingen buiten de getoonde periode per kostenpost op in `outsidePeriod`. Ze tellen mee in de historische totalen en blijven buiten de maandgemiddelden.

Voor kilometerkosten kan `distanceKm` de volledige getoonde periode dekken. Met `mileage` kan een auto een kortere periode met tellerstanden gebruiken. Vermeld dan `from`, `through`, `km`, `energy` en `running`. Gebruik voor de laatste twee velden de bedragen binnen die meetperiode. Gebruik `null` wanneer het bedrag ontbreekt.

De detailpagina koppelt gevonden occasions in `public_html/data/market-listings.json` via `vehicle_id` aan een model. Open een advertentie of reken in Autokeuze met de werkelijke vraagprijs en tellerstand. Controleer het specifieke trekgewicht en de restwaarde opnieuw. Het archief in `market-examples.json` bevat eerdere prijscontroles. De scripts en hun toegangsvereisten staan in docs/marktaanbod.md.


## Bronbestand en advertentiegegevens

`public_html/data/cars.json` is een ongewijzigde kopie van `tmp/autovergelijker_nederland.json`. De app ondersteunt `schema_version` 1.x.x. Extra velden blijven bij import en export behouden. De omzetting van brongegevens voor de berekening staat in `public_html/assets/dataset.mjs`.

De kaarten, autodetails, begroting en RDW-modelzoeker tonen beschikbare foto’s. Bij een advertentie krijgt de foto van de aanbieder voorrang. Voorbeeldauto’s en RDW-profielen laden de modelfoto bij Wikimedia. Het bijschrift vermeldt wanneer alleen de modelreeks als geheel is afgebeeld. De bron, fotograaf en licentie staan bij de foto. Zie [foto’s voor de landelijke modelvergelijking](docs/ADD-CARS.md#fotos-voor-de-landelijke-modelvergelijking) voor de import.

Gebruik voor een advertentie `listing_template` als voorbeeld en plaats de nieuwe record in `listings`. Verwijs met `base_vehicle_id` naar de bestaande `id` in `vehicle_examples`. Gebruik een unieke advertentie-ID, `record_type: "verified_listing"` en een HTTP(S)-link in `url`. Bewaar de vraagprijs onder `asking_price_eur`, de kilometerstand onder `odometer_km` en een geldige controledatum onder `checked_on`. Laat onbekende gegevens leeg of gebruik `null`.

Een gecontroleerd trekgewicht van de specifieke auto geef je op in `overrides.towing`, met `verified: true`, `braked_kg`, eventueel `unbraked_kg` en `source_ids` die naar het algemene bronnenregister verwijzen. Trekhaakstatus gebruikt `present`, `absent` of `unknown` in `towbar_presence`. Een onbekend advertentiegewicht blijft onbekend. Bij een hypothetisch voorbeeld wordt de modelwaarde gebruikt met een zichtbaar voorbehoud.

Aanvullende aankoopkosten kunnen in `purchase_costs`, met een lijst van objecten met `label` en `amount_eur`. Kosten per advertentie kunnen in `overrides.costs` met de eenheden en scenariostructuur uit de modelrecords. Opgegeven advertentieprijzen gelden standaard in alle scenario’s. Bij een plug-inhybride zijn `petrol_consumption` en `electricity_consumption` in respectievelijk `L/100_km` en `kWh/100_km` aparte schattingen voor dezelfde gecombineerde afstand. Een controleerbare risicoband kan in `aging_risk.higher_cost_odometer_band_km` met twee kilometerstanden, als lijst of als object met `from` en `to`.

Bij LPG gebruikt de dataset `powertrain: "lpg"`. Vul het LPG-verbruik in bij `consumption` en het optionele benzineverbruik voor koude starts bij `petrol_consumption`, beide in l/100 km. De literprijzen staan in `general_settings.fuel_prices`. De LPG-prijs is ook aanpasbaar via **Alle instellingen**. Een landelijke MRB-vrijstelling krijgt `motor_vehicle_tax.status: "exempt"` en € 0 in ieder toepasselijk scenario.

## Rekenkeuzes

De onderhoudsraming per jaar en de motorrijtuigenbelasting blijven over de gebruiksperiode constant. Voor een andere provincie geeft de app aan welke provincie bij de gebruikte belastingraming hoort. De laadraming combineert thuis, op het werk, publiek AC en snelladen, inclusief het scenarioverlies. Een afwijkend gebruik markeert de referentierestwaarde als voorlopig. In **Details** kun je deze raming voor de gekozen periode bijstellen.

## Controle

Voer vanuit de projectmap `node --test tests/*.test.mjs` uit met Node.js. Die afhankelijkheid is alleen nodig voor de rekentests. Zonder de bestaande vhost kan een lokale server worden gestart met `python3 -m http.server 8090 --directory public_html`. Open daarvoor <http://127.0.0.1:8090/>.


## Keuzes doorrekenen

Open `scenario.html` vanuit het overzicht of vanaf een model of advertentie. Kies direct kopen, een tijdelijke auto, repareren of oprijden. Aankoopprijs en financiering komen uit dezelfde rekenkern als de begroting. Het scenario toont een onvolledig totaal als de restwaarde voor een andere gebruiksperiode geldt. Vul dan een eigen opbrengst bij de verwachte eindstand in.

Bij een tijdelijke auto telt de verkoopopbrengst na aflossing mee in het geld voor de opvolger. De vergelijking gebruikt voor beide routes dezelfde start- en eindmaand. Voor repareren is de verkoopwaarde in de huidige staat de waarde die je opgeeft om verder te kunnen rijden. De grens voor de reparatieofferte geldt voor de gekozen horizon. Bij oprijden vul je zelf een verwachte eindstand en netto eindwaarde in.

Opgeslagen proefconfiguraties in `public_html/data/keuzes.json` openen via `scenario.html?config=ID`.

Met **Kopieer deze configuratie als link** neem je de gekozen auto's, invoer, financiële uitgangspunten en relevante eigen aanpassingen mee. De waarden staan achter het hekje in de link. Iemand met die link kan ze lezen. Gedeelde scenario’s met zelf geïmporteerde auto's vereisen diezelfde dataset. De gekoppelde advertenties worden als momentopname bewaard in de configuratie. Als ze bij een latere controle verdwijnen, blijft hun rekenvoorbeeld beschikbaar met de oorspronkelijke prijs en tellerstand.

## Vergelijkingsdatabase

Het auto-overzicht bevat de modelvoorbeelden, de gecontroleerde advertenties en de landelijke RDW-motorselectie. De historische Focus blijft de referentie. Bij een exact gecontroleerde occasion kan ook een motor buiten de landelijke selectie instromen. Per motor verschijnt aanvankelijk het eerste jaar volgens de gekozen sortering en filters. Met **Toon elk toelatingsjaar** kun je alle jaren bekijken. Vanuit elk resultaat kun je vergelijken, een begroting bekijken of een scenario openen.

Voor een RDW-profiel zijn massa en testverbruik afkomstig uit de meest geregistreerde technische variant binnen dat jaar. Voor trekgewicht gebruikt het systeem de onder- en bovengrens over de technische varianten. Verschillende uitkomsten rond de gekozen grens geven ‘Onbekend’. Een geslaagde kentekencontrole bij een advertentie levert het trekgewicht van dat exemplaar. Het werkelijke beladen caravangewicht blijft een persoonlijke invoer.

Een lege aanschafprijs blijft onbekend. Sorteer op **Rijden en bezit excl. aanschaf en financiering** om zulke profielen op lopende kosten te vergelijken. De optionele proefprijs geldt voor RDW-profielen zonder eigen aankoopprijs. Advertenties en modelvoorbeelden behouden hun eigen prijs. Voor een profiel met lopende kosten en zonder koopprijs kan een kaart ook tonen tot welke vraagprijs het profiel de voordeligste doorgerekende optie met een eigen prijs evenaart, binnen je ingestelde budgetgrenzen.

De landelijke vergelijking gebruikt MySQL. Het CLI-importscript leest `DB_HOST`, `DB_DATABASE`, `DB_USERNAME` en `DB_PASSWORD` uit `.env` in de projectmap. PHP CLI heeft de extensie `pdo_mysql` nodig. De tabellen `motor`, `motor_year`, `example` en `price_observation` bewaren respectievelijk motoren, jaarspecificaties, samengestelde voorbeeldauto’s en gedateerde marktwaarnemingen. De import leest de gepubliceerde selectie inclusief haar peildatum na de transactie terug uit MySQL. De site leest een compacte, atomair gepubliceerde export in `public_html/data/comparison.json`. Daardoor werkt hij ook via een gewone statische webserver. Persoonlijke invoer blijft in de browser.

```bash
python3 scripts/build-comparison-db.py
```

Dit commando herbouwt de technische selectie en importeert marktwaarnemingen. Herhalen van dezelfde controle geeft één prijs per advertentie-URL en dag. Bestaande prijswaarnemingen blijven in MySQL staan. Gebruik `python3 scripts/build-comparison-db.py --export-only` om het leesbestand rechtstreeks uit de database te herstellen. Gebruik bij de eerste overstap `--migrate-sqlite data/autokeuze.sqlite3` om ook oudere prijswaarnemingen te bewaren. Een reguliere RDW-import en een update van de standaard advertentiefeed starten de opbouw automatisch. Met `python3 scripts/collect-motor-prices.py KENTEKEN` kun je een openbare Autocoach-aanbieding controleren. Het script accepteert een herkenbare vraagprijs en tellerstand en koppelt de motor via de voertuigen- en brandstofregisters van de RDW. Ook deze import vernieuwt het overzicht. De bron en peildatum staan op de detailpagina.

De modelgestuurde prijsimport en de aanvulling van ontbrekende RDW-dekking staan in [de handleiding voor autogegevens](docs/ADD-CARS.md). De detailpagina toont de bron van gekoppelde occasions en het aantal registraties met ingevuld trekgewicht.
