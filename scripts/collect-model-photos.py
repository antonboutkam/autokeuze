#!/usr/bin/env python3
"""Build a licensed, locally cached model-family photo catalogue from Wikimedia."""

import fcntl
import hashlib
import io
import json
import re
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import NamedTemporaryFile

import requests
from bs4 import BeautifulSoup
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "public_html/data"
ASSETS = ROOT / "public_html/assets/cars/models"
CACHE = ROOT / "tmp/model-photo-cache"
HEADERS = {"User-Agent": "Autokeuze/1.0 (personal car comparison)"}
BRANDS = {
    "BMW I": "BMW",
    "TESLA MOTORS": "Tesla",
    "VW": "Volkswagen",
    "MERCEDES-BENZ": "Mercedes-Benz",
    "MERCEDES-AMG": "Mercedes-AMG",
    "SKODA": "Škoda",
    "CITROEN": "Citroën",
    "MINI": "Mini",
    "SEAT": "SEAT",
    "DS": "DS",
    "MG": "MG",
    "BMW": "BMW",
    "BYD": "BYD",
    "NIO": "Nio",
    "KG MOBILITY": "SsangYong",
    "JAGUAR CARS": "Jaguar",
    "JAGUAR LAND ROVER": "Land Rover",
    "CUPRA": "Cupra",
    "XPENG": "XPeng",
    "LYNK&CO": "Lynk & Co",
    "FORD-CNG-TECHNIK": "Ford",
    "ADRIA MOBIL": "Adria",
    "VINFAST": "VinFast",
    "SSANGYONG": "SsangYong",
    "AUTOMOBILI LAMBORGHINI S.": "Lamborghini",
    "DFSK": "DFSK",
    "BUERSTNER": "Bürstner",
}
# These examples have a known generation and body. Different trims may share a photo.
SPECIFIC = {
    "toyota_aygo_2010_10_comfort": "2010 Toyota Aygo Blue 1.0 Front.jpg",
    "toyota_corolla_ts_2020_18": "2021 Toyota Corolla Touring Sports TREK Hybrid 1.8 Front.jpg",
    "mazda6_sportbreak_2018_145": "Mazda6 GL FL 2.5 Sports Wagon Machine Gray 01.jpg",
    "dacia_jogger_2022_ecog": "2023 Dacia Jogger DSC 7288.jpg",
    "volvo_245_1983_lpg": "Volvo 245 MY 1981 LYF 796.jpg",
    "vw_id4_2021_pro_performance_import": "2021 Volkswagen ID.4 City Rear.jpg",
}


def norm(s):
    return " ".join(
        re.findall(
            r"[A-Z0-9]+",
            unicodedata.normalize("NFKD", s.upper()).encode("ascii", "ignore").decode(),
        )
    )


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
    tmp = Path(f.name)
    tmp.chmod(0o644)
    tmp.replace(path)


def api(host, params):
    query = {"format": "json", "action": "query", **params}
    key = hashlib.sha256(json.dumps([host, query], sort_keys=True).encode()).hexdigest()
    cached = CACHE / (key + ".json")
    if cached.exists() and time.time() - cached.stat().st_mtime < 30 * 86400:
        return json.loads(cached.read_bytes())
    for attempt in range(7):
        response = requests.get(
            f"https://{host}/w/api.php", params=query, headers=HEADERS, timeout=25
        )
        if response.status_code in (429, 503) and attempt < 6:
            time.sleep(max(5, int(response.headers.get("Retry-After", "15"))) + 1)
            continue
        response.raise_for_status()
        data = response.json()
        if "error" in data:
            raise ValueError(str(data["error"]))
        write(cached, response.content)
        return data


def names_for_model(model):
    names = {model}
    clean = re.split(
        r"\s+(?=(?:[0-9]+\s*KW|[0-9]+[.,][0-9]|E-TECH|NEO|GTX|GTI|GTE|GT|E-HYBRID|PRO|COMBI|SW|WAGON|TOURING|SPORTSWAGON|SPORTS TOURER|HATCHBACK|SEDAN|STATION WAGON|ECOBOOST|DIESEL|AWD|FWD|RWD|PHEV|PHV|EV|VVT|TSI|TDI|DYNAMIC|STANDARD|LONG RANGE|PERFORMANCE|PLUS|BUSINESS|RECHARGE)\b)",
        model,
        maxsplit=1,
    )[0].strip(" (,")
    names.add(clean)
    return {t for n in names for t in (n.title(), n) if n}


def series_title(make, model):
    name = norm(model)
    if make == "BMW":
        m = re.match(r"([1-8])(?:[0-9]{2}(?:[A-Z]*)(?: |$)|ER REIHE| SERIES)", name)
        if m:
            if "ACTIVE TOURER" in name:
                return "BMW 2 Series Active Tourer"
            if "GRAN TOURER" in name:
                return "BMW 2 Series Gran Tourer"
            return "BMW " + m[1] + " Series"
    if make in ("MERCEDES-BENZ", "MERCEDES-AMG"):
        m = re.match(
            r"(?:AMG )?(A|B|C|E|S|V|G|M|R|GLA|GLB|GLC|GLE|GLK|GLS|GL|CLA|CLS|CLK|CL|SLK|SL|SLC)(?: |(?=[0-9]))",
            name,
        )
        if m:
            return "Mercedes-Benz " + m[1] + "-Class"
    return None


def shared_title(make, model):
    # RDW trade names often include a motor spec. Restrict base names to known model families.
    patterns = {
        "AUDI": (r"^((?:A|S|RS|Q|SQ)[1-8]|TT)\b", "Audi"),
        "VOLVO": (r"^(EX[0-9]+|EC[0-9]+|XC[0-9]+|[SCV][0-9]+)\b", "Volvo"),
        "BMW": (r"^(IX[0-9]?|I[0-9]|X[1-7]|Z[1-8])\b", "BMW"),
        "MERCEDES-BENZ": (r"^(EQ[A-Z])\b", "Mercedes-Benz"),
        "TESLA": (r"^(MODEL [3SXY])\b", "Tesla"),
        "SKODA": (r"^(ENYAQ|ELROQ|OCTAVIA|KODIAQ|FABIA|SUPERB|KAROQ)\b", "Škoda"),
        "RENAULT": (r"^(CAPTUR|CLIO|KANGOO|TWINGO|SCENIC|MEGANE)\b", "Renault"),
        "VOLKSWAGEN": (
            r"^(ID\.[347]|ID\. BUZZ|TIGUAN|PASSAT|POLO|TOURAN|CADDY|UP)\b",
            "Volkswagen",
        ),
        "LAND ROVER": (
            r"^(RANGE ROVER(?: EVOQUE| SPORT| VELAR)?|DISCOVERY SPORT|DEFENDER|DISCOVERY|FREELANDER)\b",
            "Land Rover",
        ),
        "MINI": (r"^(COUNTRYMAN|CLUBMAN|ACEMAN)\b", "Mini"),
        "DS": (r"^(?:DS ?)?([3479])\b", "DS"),
        "OPEL": (r"^(ASTRA|CORSA|INSIGNIA|ZAFIRA|MERIVA|MOKKA)\b", "Opel"),
        "PEUGEOT": (r"^(107|108|208|2008|308|3008|5008)\b", "Peugeot"),
        "PORSCHE": (r"^(MACAN|CAYENNE|PANAMERA|TAYCAN|911)\b", "Porsche"),
        "HYUNDAI": (r"^(IONIQ [569]|KONA|TUCSON|I10|I20|I30)\b", "Hyundai"),
        "KIA": (r"^(CEED|NIRO|PICANTO|RIO|SPORTAGE|EV[369])\b", "Kia"),
        "MITSUBISHI": (r"^(OUTLANDER|ECLIPSE CROSS|ASX|SPACE STAR)\b", "Mitsubishi"),
        "TOYOTA": (r"^(COROLLA|YARIS|AYGO|PRIUS|RAV4|C-HR|AURIS)\b", "Toyota"),
        "NISSAN": (r"^(LEAF|QASHQAI|JUKE|MICRA|X-TRAIL)\b", "Nissan"),
        "FORD": (r"^(FOCUS|FIESTA|KUGA|MONDEO|PUMA)\b", "Ford"),
    }
    # Avoid a shorter article when the longer trade name identifies a separate vehicle.
    if any(
        n in model
        for n in (
            "CROSS COUNTRY",
            "COROLLA VERSO",
            "YARIS CROSS",
            "AYGO X",
            "GOLF PLUS",
            "GOLF SPORTSVAN",
            "FOCUS C-MAX",
            "ASTRA GTC",
            "PRIUS WAGON",
            "PRIUS PLUS",
            "PRIUS +",
        )
    ):
        return None
    if make.startswith("TESLA"):
        make = "TESLA"
    if make == "BMW I":
        make = "BMW"
    if make == "VW":
        make = "VOLKSWAGEN"
    if make not in patterns:
        return None
    pattern, brand = patterns[make]
    found = re.match(pattern, model)
    if not found:
        return None
    suffix = found[1]
    if brand == "Audi" and suffix == "Q4":
        return "Audi Q4 e-tron"
    if brand == "Land Rover" and suffix.startswith("RANGE ROVER"):
        return suffix.title()
    if brand == "BMW" and suffix.startswith("I"):
        return brand + " " + suffix.replace("I", "i", 1)
    if brand == "Hyundai" and re.fullmatch("I[0-9]+", suffix):
        return brand + " " + suffix.lower()
    case = {
        "MEGANE": "Mégane",
        "SCENIC": "Scénic",
        "ID. BUZZ": "ID. Buzz",
        "RAV4": "RAV4",
        "ASX": "ASX",
        "C-HR": "C-HR",
        "X-TRAIL": "X-Trail",
    }
    label = case.get(
        suffix,
        (
            suffix
            if re.search(r"[0-9]", suffix) or brand == "Mercedes-Benz" or suffix == "TT"
            else suffix.title()
        ),
    )
    return brand + " " + label


# Spelling used by RDW can differ from the European model article or be shared with a sister model.
def alternative_title(make, model):
    exact = {
        ("FORD", "ECOSPORT"): "Ford EcoSport",
        ("FORD", "FUSION"): "Ford Fusion (Europe)",
        ("FORD", "FOCUS C-MAX"): "Ford C-Max",
        ("LYNK&CO", "LYNK & CO 01"): "Lynk & Co 01",
        ("VOLVO", "V40"): "Volvo V40 (2012–2019)",
        ("VOLVO", "EX40"): "Volvo XC40",
        ("HYUNDAI", "IX20"): "Hyundai ix20",
        ("HYUNDAI", "IX35"): "Hyundai ix35 (LM)",
        ("HYUNDAI", "ATOS-PRIME"): "Hyundai Atos",
        ("OPEL", "CROSSLAND X"): "Opel Crossland",
        ("OPEL", "GRANDLAND X"): "Opel Grandland",
        ("SEAT", "IBIZA ST"): "SEAT Ibiza",
        ("SEAT", "LEON ST"): "SEAT León",
        ("SEAT", "ALTEA XL"): "SEAT Altea",
        ("MAZDA", "5"): "Mazda Premacy",
        ("CITROEN", "E-C4"): "Citroën C4",
        ("CITROEN", "E-C3"): "Citroën C3",
        ("MG", "MG4 ELECTRIC"): "MG4 EV",
        ("MG", "ZS EV"): "MG ZS (crossover)",
        ("KIA", "XCEED"): "Kia XCeed",
        ("CUPRA", "BORN"): "Cupra Born",
        ("TOYOTA", "BZ4X"): "Toyota bZ4X",
        ("LEXUS", "CT200H"): "Lexus CT",
        ("PEUGEOT", "206+"): "Peugeot 206",
        ("ALFA ROMEO", "ALFA GIULIETTA"): "Alfa Romeo Giulietta (2010)",
        ("ALFA ROMEO", "ALFA MITO"): "Alfa Romeo MiTo",
        ("MINI", "MINI"): "Mini Hatch",
        ("MINI", "ONE"): "Mini Hatch",
        ("MINI", "COOPER S"): "Mini Hatch",
        ("MINI", "COOPER SE"): "Mini Electric",
        ("BYD", "SEAL U DM-I"): "BYD Seal U",
        ("SKODA", "RAPID"): "Škoda Rapid (2012)",
        ("CITROEN", "DS3"): "DS 3",
        ("CHEVROLET", "MATIZ"): "Chevrolet Spark",
    }
    if (make, model) in exact:
        return exact[make, model]
    if make == "HYUNDAI":
        m = re.match(r"(?:I ?(10|20|30|40)|IONIQ ?([569]))(?:CW|$| )", model)
        if m:
            return "Hyundai " + ("i" + m[1] if m[1] else "Ioniq " + m[2])
    if make == "MERCEDES-BENZ":
        m = re.match(r"(CLA|GLA|GLB|GLC|GLE|GLS)\b", model)
        if m:
            return "Mercedes-Benz " + m[1]
    if make == "BMW" and re.match(r"IX[123]\b", model):
        return "BMW X" + model[2]
    if make == "CUPRA" and model.startswith("FORMENTOR"):
        return "Cupra Formentor"
    if make == "HONDA" and model.startswith("CIVIC "):
        return "Honda Civic"
    return None


FAMILY_FILES = {
    "OPEL|KARL": "Opel Karl 1.0 ecoFLEX Exklusiv – Frontansicht, 28. Oktober 2015, Düsseldorf.jpg",
    "OPEL|KARL / VIVA": "Opel Karl 1.0 ecoFLEX Exklusiv – Frontansicht, 28. Oktober 2015, Düsseldorf.jpg",
    "OPEL|KARL ROCKS / VIVA ROCKS": "Opel Karl 1.0 ecoFLEX Exklusiv – Frontansicht, 28. Oktober 2015, Düsseldorf.jpg",
    "SEAT|MII": "Seat Mii 1.0 Style – Frontansicht, 15. September 2012, Düsseldorf.jpg",
    "SKODA|CITIGO": "2018 Skoda Citigo SE MPi 1.0 Front.jpg",
    "VOLVO|V40 CROSS COUNTRY": "2017 Volvo V40 Cross Country 2.0 Front.jpg",
}


def thumbnail(meta):
    file, info = meta
    tag = hashlib.sha256(file.encode()).hexdigest()[:20]
    path = ASSETS / (tag + ".webp")
    ext = {
        k: BeautifulSoup(v["value"], "html.parser").get_text(" ", strip=True)
        for k, v in info.get("extmetadata", {}).items()
    }
    license = ext.get("LicenseShortName", "")
    if not (
        re.fullmatch(
            r"CC BY(?:-SA)? [1-4]\.0(?: [\w-]+)?|CC0(?: 1.0)?|Public domain", license, re.I
        )
    ):
        return None
    if not ext.get("Artist") and license not in ("Public domain", "CC0"):
        return None
    if "/wikipedia/commons/" not in info.get("thumburl", ""):
        return None
    license_url = ext.get("LicenseUrl") or (
        "https://creativecommons.org/publicdomain/mark/1.0/" if license == "Public domain" else ""
    )
    if not license_url.startswith(
        ("http://creativecommons.org/", "https://creativecommons.org/", "//creativecommons.org/")
    ):
        return None
    try:
        if not path.exists():
            r = requests.get(info["thumburl"], headers=HEADERS, timeout=18)
            if r.status_code in (429, 503):
                time.sleep(max(5, int(r.headers.get("Retry-After", "12"))) + 1)
                r = requests.get(info["thumburl"], headers=HEADERS, timeout=18)
            r.raise_for_status()
            with Image.open(io.BytesIO(r.content)) as original:
                image = ImageOps.exif_transpose(original).convert("RGB")
                image.thumbnail((600, 500))
                if min(image.size) < 90:
                    return None
                out = io.BytesIO()
                image.save(out, format="WEBP", quality=78)
                write(path, out.getvalue())
        with Image.open(path) as image:
            width, height = image.size
    except (requests.RequestException, OSError):
        return None
    return file, dict(
        asset="models/" + tag,
        description=file.rsplit(".", 1)[0].replace("_", " "),
        author=ext.get("Artist", ""),
        title=file,
        source=info["descriptionurl"],
        license=license,
        licenseUrl="https://" + license_url.split("//", 1)[1],
        width=width,
        height=height,
    )


def batches(seq, n):
    seq = list(seq)
    return (seq[i : i + n] for i in range(0, len(seq), n))


def load_files(groups, photos):
    for batch in (batch for group in groups for batch in batches(group, 30)):
        result = api(
            "commons.wikimedia.org",
            {
                "titles": "|".join("File:" + f for f in batch),
                "prop": "imageinfo",
                "iiprop": "url|extmetadata",
                "iiurlwidth": 500,
                "iiextmetadatafilter": "Artist|LicenseShortName|LicenseUrl",
            },
        )
        args = [
            (p["title"][5:], p["imageinfo"][0])
            for p in result["query"]["pages"].values()
            if p.get("imageinfo")
        ]
        with ThreadPoolExecutor(3) as pool:
            photos.update(row for row in pool.map(thumbnail, args) if row)
        print(f"{len(photos)} lokale foto’s beschikbaar", flush=True)


def collect():
    motors = json.loads((DATA / "comparison.json").read_bytes())["motors"]
    examples = json.loads((DATA / "cars.json").read_bytes())["vehicle_examples"]
    pairs = {(r[1], r[2]) for r in motors}
    pairs.update(
        (r["identification"]["make"].upper(), r["identification"]["model"].upper())
        for r in examples
    )
    brands = {make: BRANDS.get(make, make.title()) for make, _ in pairs}
    named = {
        "SKODA": {"OCTAVIA COMBI": "Octavia"},
        "KIA": {"CEE'D": "Ceed", "CEE D": "Ceed", "CEED SPORTSWAGON": "Ceed"},
        "TOYOTA": {
            "AYGO X": "Aygo X",
            "AURIS TOURING SPORTS": "Auris",
            "COROLLA TOURING SPORTS": "Corolla",
            "PRIUS WAGON": "Prius V",
        },
        "VOLVO": {"245": "200 Series"},
        "FORD": {"FOCUS WAGON": "Focus", "KA+": "Ka"},
        "RENAULT": {"MEGANE": "Mégane", "SCENIC": "Scénic"},
        "MAZDA": {"MAZDA6 SPORTBREAK": "6"},
        "TESLA": {},
        "SEAT": {"LEON": "León"},
        "HYUNDAI": {"KONA ELECTRIC": "Kona"},
    }
    candidates = {}
    for m, n in sorted(pairs):
        brand = brands[m]
        name = named.get(m, {}).get(n, n)
        labels = names_for_model(name)
        titles = set()
        for label in labels:
            if m == "MAZDA" and re.fullmatch(r"(?:MAZDA)?[236]", label, re.I):
                titles.add("Mazda" + label[-1])
            titles.add(brand + " " + label)
            if m == "HYUNDAI" and re.fullmatch(r"I[0-9]+", label, re.I):
                titles.add("Hyundai " + label.lower())
        special = series_title(m, n) if m in ("BMW", "MERCEDES-BENZ", "MERCEDES-AMG") else None
        if special:
            titles = {special}
        candidates[m + "|" + n] = sorted(
            titles, key=lambda t: (-len(t), not any(x.islower() for x in t), t)
        )
    requested = sorted({t for titles in candidates.values() for t in titles})
    primary = set(requested)
    for m, n in pairs:
        key = m + "|" + n
        t = shared_title(m, n)
        if t and t not in candidates[key]:
            candidates[key].append(t)
    extra = sorted({t for values in candidates.values() for t in values} - primary)
    pages = {}
    print(f"{len(requested)} mogelijke artikeltitels in batches controleren", flush=True)
    for titles in [*batches(requested, 50), *batches(extra, 50)]:
        result = api(
            "en.wikipedia.org",
            {
                "titles": "|".join(titles),
                "prop": "pageimages|pageprops",
                "pilicense": "free",
                "piprop": "name",
                "ppprop": "disambiguation",
            },
        )
        for page in result["query"]["pages"].values():
            f = page.get("pageimage", "").replace("_", " ")
            if (
                not f.lower().endswith((".jpg", ".jpeg", ".png", ".webp"))
                or "disambiguation" in page.get("pageprops", {})
                or re.search(
                    r"logo|emblem|interior|dashboard|steering wheel|cutaway|engine bay|instrument cluster",
                    f,
                    re.I,
                )
            ):
                continue
            pages[page["title"]] = f
    files = sorted(set(pages.values()) | set(SPECIFIC.values()))
    alternatives = {key: alternative_title(*key.split("|", 1)) for key in candidates}
    more_titles = sorted({t for t in alternatives.values() if t and t not in pages})
    for batch in batches(more_titles, 50):
        result = api(
            "en.wikipedia.org",
            {
                "titles": "|".join(batch),
                "prop": "pageimages|pageprops",
                "pilicense": "free",
                "piprop": "name",
                "ppprop": "disambiguation",
            },
        )
        for page in result["query"]["pages"].values():
            f = page.get("pageimage", "").replace("_", " ")
            if f.lower().endswith(
                (".jpg", ".jpeg", ".png", ".webp")
            ) and "disambiguation" not in page.get("pageprops", {}):
                pages[page["title"]] = f
    for key, t in alternatives.items():
        if t:
            candidates[key].append(t)
    family = {
        key: next(t for t in titles if t in pages)
        for key, titles in candidates.items()
        if any(t in pages for t in titles)
    }
    from model_generations import generation_photos

    generations = generation_photos(ROOT / "tmp/model-articles", HEADERS)
    extra_files = sorted({f for ranges in generations.values() for _, _, f in ranges} - set(files))
    extra_models = sorted(
        (set(pages.values()) | set(FAMILY_FILES.values())) - set(files) - set(extra_files)
    )
    from model_galleries import gallery_files

    gallery = gallery_files(pairs, api)
    supplemental = sorted(set(gallery.values()) - set(files) - set(extra_files) - set(extra_models))
    groups = [files, extra_files, extra_models, supplemental]
    print(f"{sum(len(group) for group in groups)} beeldbestanden controleren", flush=True)
    photos = {}
    load_files(groups, photos)
    unresolved = {}
    for key, names in candidates.items():
        filenames = [pages.get(family.get(key)), gallery.get(key), FAMILY_FILES.get(key)]
        if not any(f in photos for f in filenames):
            unresolved[key] = list(dict.fromkeys(names))
    from model_galleries import category_files

    categories = category_files(unresolved, api)
    print(f"{len(categories)} aanvullende modelkoppelingen in Commons-categorieën", flush=True)
    load_files([sorted(set(categories.values()) - set(photos))], photos)
    keys = {f: i for i, f in enumerate(sorted(photos))}
    mapped = {k: keys[pages[t]] for k, t in family.items() if pages.get(t) in keys}
    for extra in (gallery, categories):
        for key, f in extra.items():
            if f in keys:
                mapped.setdefault(key, keys[f])
    # Some articles share a lead image with a rebadged sister car. Use the actual marque.
    for key in ("CHEVROLET|MATIZ", "OPEL|KARL"):
        f = gallery.get(key) or FAMILY_FILES.get(key)
        if f in keys:
            mapped[key] = keys[f]
        elif key in mapped:
            del mapped[key]
    for key, f in FAMILY_FILES.items():
        if f in keys:
            mapped[key] = keys[f]
    examples_out = {}
    for car in examples:
        ident = car["identification"]
        f = SPECIFIC.get(car["id"])
        if f in keys:
            examples_out[car["id"]] = {
                "key": ident["make"].upper() + "|" + ident["model"].upper(),
                "year": ident["model_year"],
                "photo": keys[f],
            }
    variants = {}
    for make, model, body, first, last, example in (
        ("TOYOTA", "AYGO", "hatchback", 2009, 2011, "toyota_aygo_2010_10_comfort"),
        ("TOYOTA", "COROLLA", "stationwagen", 2019, 2022, "toyota_corolla_ts_2020_18"),
        ("MAZDA", "6", "stationwagen", 2018, 2020, "mazda6_sportbreak_2018_145"),
        ("DACIA", "JOGGER", "mpv", 2022, 2024, "dacia_jogger_2022_ecog"),
        ("VOLKSWAGEN", "ID.4", "stationwagen", 2021, 2022, "vw_id4_2021_pro_performance_import"),
    ):
        if example in examples_out:
            variants.setdefault(make + "|" + model, []).append(
                {"from": first, "to": last, "body": body, "photo": examples_out[example]["photo"]}
            )
    by_generation = {}
    for key, title in family.items():
        ranges = [
            {"from": first, "to": last, "photo": keys[f]}
            for first, last, f in generations.get(title, [])
            if f in keys
        ]
        if ranges:
            by_generation[key] = ranges
    result = dict(
        generations=by_generation,
        photos=[photos[f] for f in sorted(photos)],
        families=mapped,
        examples=examples_out,
        variants=variants,
    )
    write(
        DATA / "model-photos.json",
        json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode(),
    )
    print(
        f"{len(photos)} foto’s; {len(mapped)} merk/modelnamen; {len(examples_out)} gerichte voorbeeldfoto’s."
    )


if __name__ == "__main__":
    with open(__file__, "rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        collect()
