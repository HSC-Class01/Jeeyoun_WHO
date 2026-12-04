#!/usr/bin/env python3
"""Build the published mortality files from UNICEF SDMX and UN WPP."""
import argparse
import csv
import gzip
import io
import json
from collections import defaultdict
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data" / "mortality"
API = "https://sdmx.data.unicef.org/ws/public/sdmxapi/rest/data/UNICEF,CME_DF_2021_WQ,1.0"
WPP = "https://population.un.org/wpp/assets/Excel%20Files/1_Indicator%20(Standard)"
WPP_BULK = WPP + "/CSV_FILES/WPP2024_Demographic_Indicators_Medium.csv.gz"
WPP_UPDATE = WPP + "/WPP2024_CSV_files_update.zip"
UPDATE_CSV = "WPP2024_Demographic_Indicators_Medium_Update.csv"
INDICATORS = {"u5": "MRY0T4", "imr": "MRY0", "nmr": "MRM0"}
REGIONS = {
    "africa": "아프리카", "asia": "아시아", "europe": "유럽",
    "north-america": "북아메리카", "south-america": "남아메리카", "oceania": "오세아니아",
}
CSV_FIELDS = ("geo_type", "geo_code", "geo_name", "continent", "year",
              "u5_per_1000", "infant_per_1000", "neonatal_per_1000")


def get_file(cache, name, url):
    path = cache / name
    if not path.exists():
        request = Request(url, headers={"User-Agent": "Jeeyoun-WHO/1.0"})
        with urlopen(request, timeout=120) as response:
            path.write_bytes(response.read())
    return path


def continent(row):
    region = row["m49_region"]
    if region == "Americas":
        return "south-america" if row["m49_intermediate"] == "South America" else "north-america"
    return region.lower()


def read_geography():
    with (OUTPUT / "geography-m49.csv").open(encoding="utf-8", newline="") as file:
        rows = {row["iso3"]: row for row in csv.DictReader(file)}
    # The SDMX and WPP source codes for Kosovo differ. WPP lists it in Southern Europe.
    rows["RKS"] = {"iso2": "XK", "name": "Kosovo (UNSCR 1244)", "m49_region": "Europe"}
    return rows


def load_rates(cache, years, release, use_local_names):
    rates = defaultdict(lambda: defaultdict(dict))
    for metric, code in INDICATORS.items():
        query = f"format=sdmx-csv&dimensionAtObservation=AllDimensions&startPeriod={years[0]}&endPeriod={years[-1]}"
        url = f"{API}/.{code}._T._T.../?{query}"
        local = cache / f"igme-{code}.csv"
        path = local if use_local_names and local.exists() else get_file(
            cache, f"igme-{code}-{years[0]}-{years[-1]}-{release}.csv", url
        )
        with path.open(encoding="utf-8-sig", newline="") as source:
            for row in csv.DictReader(source):
                if row["SERIES_NAME"] != "UN_IGME" or row["OBS_STATUS"] != "A":
                    continue
                if row["SEX"] != "_T" or row["WEALTH_QUINTILE"] != "_T":
                    continue
                if row["UNIT_MEASURE"] != "D_PER_1000_B" or row["INDICATOR"] != code:
                    continue
                year = int(row["TIME_PERIOD"][:4])
                if year not in years:
                    continue
                index = rates[row["REF_AREA"]][metric]
                if year in index:
                    raise ValueError(f"Duplicate UN IGME estimate: {row['REF_AREA']} {code} {year}")
                index[year] = float(row["OBS_VALUE"])
    if any(set(rates["WORLD"][metric]) != set(years) for metric in INDICATORS):
        raise ValueError("The official WORLD series must cover the requested years for all three indicators.")
    return rates


def load_births(cache, years):
    births = {}
    file = get_file(cache, "wpp.csv.gz", WPP_BULK)
    update = get_file(cache, "wpp-update.zip", WPP_UPDATE)

    def add_rows(source):
        for row in csv.DictReader(source):
            code = row["ISO3_code"]
            year = int(row["Time"])
            if code and year in years and row["Births"] and row["Variant"] in ("Estimates", "Medium"):
                births[("RKS" if code == "XKX" else code, year)] = float(row["Births"])

    with gzip.open(file, "rt", encoding="utf-8-sig", newline="") as source:
        add_rows(source)
    with ZipFile(update) as archive, archive.open(UPDATE_CSV) as zipped:
        add_rows(io.TextIOWrapper(zipped, encoding="utf-8-sig", newline=""))
    return births


def rounded(value):
    return round(value, 3) if value is not None else None


def series_for(rates, years):
    return {metric: [rounded(rates.get(metric, {}).get(year)) for year in years] for metric in INDICATORS}


def continent_series(codes, denominator_codes, rates, births, years):
    values = {metric: [] for metric in INDICATORS}
    coverage = {metric: [] for metric in INDICATORS}
    for year in years:
        total = sum(births.get((code, year), 0) for code in denominator_codes)
        for metric in INDICATORS:
            weighted = [(births.get((code, year), 0), rates[code].get(metric, {}).get(year)) for code in codes]
            eligible = [(births_w, rate) for births_w, rate in weighted if births_w > 0 and rate is not None]
            included = sum(births_w for births_w, _ in eligible)
            value = sum(births_w * rate for births_w, rate in eligible) / included if included else None
            values[metric].append(rounded(value))
            coverage[metric].append(round(included / total * 100, 2) if total else None)
    return values, coverage


def write_json(path, content):
    # One row per location makes successive data releases easy to review in Git.
    with path.open("w", encoding="utf-8") as file:
        if isinstance(content, list):
            file.write("[\n")
            for i, item in enumerate(content):
                file.write(json.dumps(item, ensure_ascii=False, separators=(",", ":")))
                file.write(",\n" if i + 1 < len(content) else "\n")
            file.write("]\n")
        else:
            json.dump(content, file, ensure_ascii=False, separators=(",", ":"))
            file.write("\n")


def write_csv(path, locations, years):
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(CSV_FIELDS)
        for kind, code, name, region, values in locations:
            for i, year in enumerate(years):
                writer.writerow([kind, code, name, region, year] + [values[metric][i] for metric in INDICATORS])


def build(cache, years, release, use_local_names=False):
    geography = read_geography()
    rates = load_rates(cache, years, release, use_local_names)
    births = load_births(cache, years)
    world = series_for(rates["WORLD"], years)
    continents = []
    totals = [("world", "WORLD", "World", "", world)]
    unmatched = sorted(code for code in rates if code.isalpha() and len(code) == 3 and code not in geography)
    if unmatched:
        raise ValueError(f"Missing geography for UN IGME country or area codes: {', '.join(unmatched)}")
    for key, label in REGIONS.items():
        area_codes = sorted(code for code, row in geography.items() if continent(row) == key)
        codes = [code for code in area_codes if code in rates]
        values, coverage = continent_series(codes, area_codes, rates, births, years)
        continents.append({"id": key, "name": label, "count": len(codes), "values": values, "coverage": coverage})
        totals.append(("continent", key, label, key, values))
        countries = [
            {"code": code, "iso2": geography[code]["iso2"], "name": geography[code]["name"],
             "values": series_for(rates[code], years)}
            for code in codes
        ]
        write_json(OUTPUT / f"{key}.json", countries)
        write_csv(OUTPUT / f"{key}.csv",
                  [("country", c["code"], c["name"], key, c["values"]) for c in countries], years)
    write_csv(OUTPUT / "summary.csv", totals, years)
    write_json(OUTPUT / "summary.json", {
        "release": release, "years": years, "world": world, "continents": continents
    })
    print(f"UN IGME {release}, {years[0]}–{years[-1]}: {sum(r['count'] for r in continents)} countries/areas")
    print("Latest official world rates", {key: series[-1] for key, series in world.items()})
    for r in continents:
        print(r["name"], r["count"], {k: v[-1] for k, v in r["values"].items()},
              "birth coverage (%)", r["coverage"]["u5"][-1])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path)
    parser.add_argument("--from-year", type=int, default=1990)
    parser.add_argument("--through-year", type=int, default=2024)
    parser.add_argument("--release", type=int, default=2025)
    args = parser.parse_args()
    cache = args.source_dir if args.source_dir is not None else ROOT / ".cache" / "mortality"
    cache.mkdir(parents=True, exist_ok=True)
    years = list(range(args.from_year, args.through_year + 1))
    if not years:
        parser.error("The end year must be greater than or equal to the start year.")
    build(cache, years, str(args.release), args.source_dir is not None)


if __name__ == "__main__":
    main()
