#!/usr/bin/env python3
"""Export WHO guidance and the seven national schedules as UTF-8 CSV."""
import csv
import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data" / "vaccination"


def load(name):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def write(name, header, rows):
    with (DATA / f"{name}.csv").open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(header)
        writer.writerows(rows)


def main():
    who = load("who-recommendations")
    url = who["source"]["url"]
    core = [("정기 권고 요약", *row, who["version"], url) for row in who["recommendations"]]
    conditional = [
        ("조건부 권고", name, "", "", explanation, who["version"], url)
        for name, explanation in who["conditional"]
    ]
    write("who-recommendations", ("구분", "백신·감염병", "시작", "기초 접종",
                                  "추가 접종·조건", "자료 판본", "출처 URL"), core + conditional)
    national = load("country-schedules")
    rows = [
        (country["id"], country["name"], key, label, country["comparison"].get(key, ""),
         country["version"], national["checked"], country["source"]["url"])
        for country in national["countries"] for key, label in national["vaccines"]
    ]
    write("country-schedules", ("국가 코드", "국가", "백신 코드", "백신·감염병", "접종 시기",
                                "자료 판본", "확인일", "출처 URL"), rows)


if __name__ == "__main__":
    main()
