# Autokeuze

Deze app helpt een particuliere koper aanschaf, maanduitgaven, risico en trekvermogen vergelijken bij circa 25.000 km per jaar. De total-loss Ford Focus is de historische referentie op basis van de oorspronkelijke aankoop. De persoonlijke afwegingen en opdrachten staan in de naastgelegen vertegenwoordigersmap me.

## Werken aan gegevens

- Lees README.md en docs/ADD-CARS.md. De app leest JSON en gebruikt voor de landelijke vergelijking de MySQL-database uit de project-.env. Herbouw die via scripts/build-comparison-db.py na handmatige bronwijzigingen. De RDW-catalogus beschrijft geregistreerde uitvoeringen. Een advertentie beschrijft één aangeboden auto.
- Houd tmp/autovergelijker_nederland.json en public_html/data/cars.json gelijk. Bewaar eigen invoer bij migraties van browseropslag.
- Leg bij een marktprijs de bron, datum en overeenkomst in uitvoering, bouwjaar en kilometerstand vast. Onderscheid vraagprijs, uiteindelijke verkoopprijs en geschatte restwaarde. Laat onbekende informatie herkenbaar.
- Gebruik voor advertentievoorbeelden een individuele advertentie-URL, geobserveerde prijs en peildatum. Een fout bij een bron zegt niets over de verkoopstatus van een auto. Bewaar toegangssleutels en privétransacties buiten public_html.
- Laat voertuigfoto’s bij voorkeur op de bronserver staan. Bewaar een benodigde lokale kopie als WebP, met behoud van de beeldverhouding, maximaal 500 pixels aan de langste zijde en maximaal 64 KiB per foto.

## Controleren

Controleer gewijzigde berekeningen met node --test tests/*.test.mjs en test de betreffende pagina via een HTTP-server. Kijk ook naar bestaande browseropslag en het resultaat met ontbrekende gegevens. Test bij gewijzigde financiering zowel volledig eigen geld als een lening. Houd de kasuitgaven, aflossing en economische gebruikskosten uit elkaar.
