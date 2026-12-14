"""Find specifically named cars in galleries, including cars sharing a Wikipedia article."""

import re
import unicodedata


def plain(value):
    return "".join(
        c for c in unicodedata.normalize("NFKD", value.casefold()) if c.isascii() and c.isalnum()
    )


# RDW make, registered model stem, article, required visible marque/model in filename
GUIDES = [
    ("OPEL", "MERIVA", "Opel Meriva", "Opel Meriva"),
    ("HYUNDAI", "IX35", "Hyundai Tucson", "Hyundai ix35"),
    ("DAIHATSU", "CUORE", "Daihatsu Mira", "Daihatsu Cuore"),
    ("NISSAN", "PIXO", "Suzuki Alto", "Nissan Pixo"),
    ("TOYOTA", "COROLLA VERSO", "Toyota Corolla Verso", "Toyota Corolla Verso"),
    ("TOYOTA", "VERSO-S", "Toyota Ractis", "Toyota Verso-S"),
    ("TOYOTA", "VERSO", "Toyota Verso", "Toyota Verso"),
    ("VOLVO", "C30", "Volvo C30", "Volvo C30"),
    ("BYD", "SEAL U", "BYD Song Plus", "BYD Seal U"),
    ("MINI", "CLUBMAN", "Mini Clubman (2007)", "Mini Clubman"),
    ("MINI", "COOPER CLUBMAN", "Mini Clubman (2007)", "Mini Clubman"),
    ("MINI", "COUNTRYMAN", "Mini Countryman", "Mini Countryman"),
    ("SKODA", "RAPID", "Škoda Rapid (2012)", "Skoda Rapid"),
    ("MAZDA", "MAZDA2 HYBRID", "Mazda2", "Mazda2 Hybrid"),
    ("KIA", "XCEED", "Kia Ceed", "Kia XCeed"),
    ("KIA", "PROCEED", "Kia Ceed", "Kia ProCeed"),
    ("BMW", "I5", "BMW 5 Series (G60)", "BMW i5"),
    ("BMW", "I3S", "BMW i3", "BMW i3s"),
    ("BMW", "218I GRAN TOURER", "BMW 2 Series Active Tourer", "BMW 2 Series Gran Tourer"),
    ("PEUGEOT", "PARTNER", "Citroën Berlingo", "Peugeot Partner"),
    ("HYUNDAI", "MATRIX", "Hyundai Matrix", "Hyundai Matrix"),
    ("VOLVO", "XC70", "Volvo V70", "Volvo XC70"),
    ("VOLVO", "C40", "Volvo C40", "Volvo C40"),
    ("TOYOTA", "IQ", "Toyota iQ", "Toyota iQ"),
    ("SEAT", "LEON", "SEAT León", "Seat Leon"),
    ("HONDA", "JAZZ", "Honda Fit", "Honda Jazz"),
    ("VOLKSWAGEN", "MULTIVAN", "Volkswagen Multivan (T7)", "Volkswagen Multivan"),
    ("CHEVROLET", "KALOS", "Chevrolet Aveo (T200)", "Chevrolet Kalos"),
    ("SMART", "FORTWO", "Smart Fortwo", "Smart Fortwo"),
    ("OPEL", "AMPERA-E", "Chevrolet Bolt", "Opel Ampera-e"),
    ("SUZUKI", "SX4", "Suzuki SX4", "Suzuki SX4"),
    ("SUZUKI", "SWIFT", "Suzuki Swift", "Suzuki Swift"),
    ("AUDI", "E-TRON", "Audi e-tron (2018)", "Audi e-tron"),
    ("LEXUS", "UX", "Lexus UX", "Lexus UX"),
    ("LEXUS", "NX", "Lexus NX", "Lexus NX"),
    ("LEXUS", "IS", "Lexus IS", "Lexus IS"),
    ("SUZUKI", "GRAND VITARA", "Suzuki Vitara", "Suzuki Grand Vitara"),
    ("MG", "MG3", "MG3 (automobile)", "MG3"),
    ("MG", "MG5", "MG5 (automobile)", "MG5"),
    ("FIAT", "DOBLO", "Fiat Doblò", "Fiat Doblo"),
    ("VOLKSWAGEN", "ID.5", "Volkswagen ID.4", "Volkswagen ID.5"),
    ("MERCEDES-BENZ", "VITO", "Mercedes-Benz Vito", "Mercedes-Benz Vito"),
    ("MERCEDES-BENZ", "EVITO", "Mercedes-Benz Vito", "Mercedes-Benz eVito"),
    ("AUDI", "SQ5", "Audi Q5", "Audi SQ5"),
    ("AUDI", "RS 3", "Audi A3", "Audi RS3"),
    ("SUBARU", "XV", "Subaru Crosstrek", "Subaru XV"),
    ("FORD", "GRAND C-MAX", "Ford C-Max", "Ford Grand C-Max"),
    ("CUPRA", "LEON", "SEAT León", "Cupra Leon"),
    ("OPEL", "ASTRA GTC", "Opel Astra", "Opel Astra GTC"),
    ("MINI", "ACEMAN", "Mini Aceman", "Mini Aceman"),
    ("MERCEDES-BENZ", "EQV", "Mercedes-Benz Vito", "Mercedes-Benz EQV"),
    ("SUZUKI", "E VITARA", "Suzuki e Vitara", "Suzuki e Vitara"),
    ("BMW", "Z4", "BMW Z4 (G29)", "BMW Z4"),
    ("MERCEDES-BENZ", "ML", "Mercedes-Benz M-Class", "Mercedes-Benz ML"),
    ("LYNK&CO", "LYNK & CO 08", "Lynk & Co 08", "Lynk & Co 08"),
    ("OPEL", "ANTARA", "Opel Antara", "Opel Antara"),
    ("CHEVROLET", "MATIZ", "Chevrolet Spark", "Chevrolet Matiz"),
    ("FORD", "ECOSPORT", "Ford EcoSport", "Ford EcoSport"),
]


def gallery_files(pairs, api):
    articles = sorted({title for _, _, title, _ in GUIDES})
    images = {}
    for start in range(0, len(articles), 10):
        params = {
            "prop": "images",
            "titles": "|".join(articles[start : start + 10]),
            "imlimit": 500,
        }
        while True:
            result = api("en.wikipedia.org", params)
            for page in result["query"]["pages"].values():
                images.setdefault(page["title"], []).extend(
                    item["title"][5:] for item in page.get("images", [])
                )
            if "continue" not in result:
                break
            params.update(result["continue"])
    files = {}
    for make, stem, title, match in sorted(GUIDES, key=lambda row: -len(row[1])):
        options = [
            f
            for f in images.get(title, [])
            if f.lower().endswith((".jpg", ".jpeg"))
            and plain(match) in plain(f)
            and not re.search(
                r"interior|cockpit|dashboard|innen|badge|concept|police|engine|pedal|screen|headlight|taillight|faceli[f]?t comparison",
                f,
                re.I,
            )
        ]
        if not options:
            continue
        best = min(
            options,
            key=lambda f: (
                "front" not in f.lower() and "frontansicht" not in f.lower(),
                "rear" in f.lower(),
                len(f),
                f,
            ),
        )
        for m, n in pairs:
            if m != make or not re.match(re.escape(stem) + r"(?=$|[^A-Z]|[0-9])", n):
                continue
            if (stem == "VERSO" and n.startswith("VERSO-S")) or (stem == "E-TRON" and "GT" in n):
                continue
            files.setdefault(m + "|" + n, best)
    return files


def category_files(candidates, api):
    """Commons category infoboxes embed representative photographs, including low-volume models."""
    names = sorted({n for names in candidates.values() for n in names})
    category_images = {}
    for start in range(0, len(names), 50):
        params = {
            "prop": "images",
            "titles": "|".join("Category:" + n for n in names[start : start + 50]),
            "imlimit": 500,
        }
        while True:
            result = api("commons.wikimedia.org", params)
            for page in result["query"]["pages"].values():
                name = page["title"].removeprefix("Category:")
                if "missing" in page:
                    continue
                for item in page.get("images", []):
                    file = item["title"].removeprefix("File:")
                    if (
                        not file.lower().endswith((".jpg", ".jpeg", ".png", ".webp"))
                        or plain(name) not in plain(file)
                        or re.search(
                            r"logo|badge|concept|interior|inside|cockpit|dashboard|innen|\bpolice\b|\bengine\b|miniature|diecast|brochure|wheel|cutaway",
                            file,
                            re.I,
                        )
                    ):
                        continue
                    category_images.setdefault(name, []).append(file)
            if "continue" not in result:
                break
            params.update(result["continue"])
    chosen = {}
    for key, names in candidates.items():
        for name in names:
            files = category_images.get(name)
            if files:
                chosen[key] = min(
                    files, key=lambda f: ("front" not in f.lower(), "rear" in f.lower(), len(f), f)
                )
                break
    return chosen
