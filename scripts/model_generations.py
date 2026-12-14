"""Select exterior photographs from European-market model generation infoboxes."""

import re
import time
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import unquote, urlsplit

from bs4 import BeautifulSoup
import requests


def generation_photos(cache, user_agent):
    titles = (
        "Toyota Aygo",
        "Toyota Yaris",
        "Toyota Auris",
        "Kia Picanto",
        "Kia Ceed",
        "Hyundai i10",
        "Hyundai i20",
        "Renault Clio",
        "Renault Twingo",
        "Dacia Sandero",
        "Fiat Panda",
        "Citroën C1",
        "Peugeot 208",
        "Škoda Fabia",
        "Opel Corsa",
        "Ford Fiesta",
        "Volkswagen Polo",
        "Volkswagen Golf",
        "Volkswagen Passat",
        "Ford Focus",
        "Nissan Leaf",
        "Hyundai Kona",
        "Kia Niro",
        "Renault Captur",
    )
    results = {}
    for title in titles:
        path = Path(cache) / (title + ".html")
        if not path.exists() or time.time() - path.stat().st_mtime > 30 * 86400:
            response = requests.get(
                "https://en.wikipedia.org/wiki/" + title.replace(" ", "_"),
                headers=user_agent,
                timeout=20,
            )
            if response.status_code == 429:
                time.sleep(int(response.headers.get("Retry-After", "60")) + 1)
                response = requests.get(response.url, headers=user_agent, timeout=20)
            response.raise_for_status()
            path.parent.mkdir(parents=True, exist_ok=True)
            with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
                tmp.write(response.content)
            Path(tmp.name).replace(path)
            time.sleep(0.5)
        soup = BeautifulSoup(path.read_bytes(), "html.parser")
        for box in soup.select("table.infobox"):
            caption = box.select_one("caption") or box.select_one("th.infobox-above")
            if not caption or not re.search(r"generation", caption.get_text(" ", strip=True), re.I):
                continue
            image = box.select_one("td.infobox-image a img")
            if not image:
                continue
            pieces = unquote(urlsplit(image.get("src", "")).path).split("/")
            if "commons" not in pieces or len(pieces) < 3:
                continue
            file = pieces[-2].replace("_", " ")
            if not file.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
                continue
            if title.split(" ")[-1].casefold() not in file.casefold():
                continue
            for row in box.select("tr"):
                head = row.find("th", recursive=False)
                cell = row.find("td", recursive=False)
                if not cell or not head or head.get_text(" ", strip=True) != "Production":
                    continue
                dates = re.match(
                    r"(?:[A-Za-z]+\s+)?((?:19|20)\d\d)\s*[–−—-]\s*(?:[A-Za-z]+\s+)?((?:19|20)\d\d|present)",
                    cell.get_text(" ", strip=True),
                    re.I,
                )
                if not dates:
                    continue
                first = int(dates[1]) + 1
                last = int(dates[2]) - 1 if dates[2].isdigit() else time.localtime().tm_year
                if last >= first and last >= 2005:
                    results.setdefault(title, []).append((first, last, file))
                break
    return results
