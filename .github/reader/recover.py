"""Recover the previously published visitor files from the GitHub Pages artifact."""

import hashlib
import json
import re
import shutil
import sys
import tarfile
import zipfile
from pathlib import Path, PurePosixPath


ROOT_PAGES = {
    "/": "home",
    "/read": "reading",
    "/world": "world",
    "/world/map": "map",
    "/systems": "systems",
    "/characters": "characters",
    "/art": "media",
    "/music": "media",
    "/films": "media",
}
DETAIL_PAGES = {
    "/characters": ("character", "alice daniel eckart eveflora ginaldo heinrico lulu milana shirada"),
    "/art": ("mediaDetail", "scene-01 scene-02 scene-03"),
    "/music": ("mediaDetail", "cry-beyond-the-mirror may-observation-never-fade no-08 no-one-took-the-watch"),
    "/films": ("mediaDetail", "vol1-pv-no08"),
}
CHAPTERS = {f"/read/vol-1/ch-{number:02d}": "chapter" for number in range(26)}
ROUTES = ROOT_PAGES | CHAPTERS
for directory, (view, slugs) in DETAIL_PAGES.items():
    ROUTES.update({f"{directory}/{slug}": view for slug in slugs.split()})

EMBEDDED = re.compile(rb'<script type="application/json" id="moon-guest-page">(.*?)</script>', re.DOTALL)
PRIVATE_FIELDS = {"account", "authorStudioHref", "reviewFormToken", "readerKey",
                  "identity_key", "access_token", "refresh_token", "session", "ticket"}


def sha256(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def write_json(path, value, output):
    target = output / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    return {"file": path, "sha256": sha256(target)}


def check_visitor_data(value, used_files):
    if isinstance(value, dict):
        if PRIVATE_FIELDS.intersection(value):
            raise ValueError("Unexpected account or authorization data")
        for item in value.values():
            check_visitor_data(item, used_files)
    elif isinstance(value, list):
        for item in value:
            check_visitor_data(item, used_files)
    elif isinstance(value, str):
        if value.startswith("/works/"):
            used_files.add(value[1:])
        if re.match(r"(?i)^(?:https?:|//|javascript:)", value) or "?ticket=" in value:
            raise ValueError("Unexpected remote or signed URL in the visitor export")


def route_file(route, suffix):
    return f"{route.lstrip('/') + '/' if route != '/' else ''}index.{suffix}"


def stage(archive, registry, output):
    items = json.loads(registry.read_text(encoding="utf-8"))
    approved = {f"works/{item['file']}": item for item in items.values()}
    assert len(approved) == 48, "Expected all 48 public works"
    archive_pages = {route_file(route, "html"): route for route in ROUTES}
    processed = {}
    media = {}
    references = set()
    output.mkdir(exist_ok=False)
    with zipfile.ZipFile(archive) as zipped:
        assert zipped.namelist() == ["artifact.tar"], "Unexpected GitHub Pages archive layout"
        with zipped.open("artifact.tar") as stream, tarfile.open(fileobj=stream, mode="r|") as published:
            for member in published:
                key = str(PurePosixPath(member.name))
                if key not in archive_pages and key not in approved:
                    continue
                assert member.isfile() and member.size > 0, f"Expected a file at {key}"
                source = published.extractfile(member)
                if key in archive_pages:
                    assert member.size < 1_000_000, f"Oversized visitor page {key}"
                    route = archive_pages[key]
                    assert route not in processed, f"Duplicate page at {key}"
                    match = EMBEDDED.search(source.read())
                    assert match, f"No visitor data in {key}"
                    page = json.loads(match.group(1))
                    assert page["path"] == route and page["role"] == "guest" and page["hosted"] is False
                    content = page["content"]
                    assert content["view"] == ROUTES[route], f"Unexpected view at {key}"
                    check_visitor_data(page, references)
                    if route in CHAPTERS:
                        chapter = content["chapter"]
                        expected_audio = "/works/reading/" + route.rsplit("/", 1)[1] + ".mp3"
                        assert chapter["paragraphs"] and not chapter.get("position") and not content["canSave"]
                        assert content["narrationHref"] == expected_audio, f"Incorrect narration at {key}"
                    processed[route] = write_json("pages/" + route_file(route, "json"), content, output)
                else:
                    assert key not in media, f"Duplicate work at {key}"
                    destination = output / key
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    with destination.open("xb") as file:
                        shutil.copyfileobj(source, file, 1024 * 1024)
                    digest = sha256(destination)
                    if destination.suffix != ".webp":
                        item = approved[key]
                        assert item["bytes"] == member.size and item["sha256"] == digest, f"Changed work {key}"
                    else:
                        with destination.open("rb") as image:
                            header = image.read(12)
                        assert header[:4] == b"RIFF" and header[8:] == b"WEBP", f"Invalid image {key}"
                    media[key] = {"bytes": member.size, "sha256": digest}
    assert set(processed) == set(ROUTES), "Incomplete collection of visitor pages"
    assert set(media) == set(approved) == references, "Incomplete or unexpected collection of works"
    write_json("manifest.json", {"format": 1, "pages": processed, "works": media}, output)
    print(f"Recovered {len(processed)} visitor pages and {len(media)} works from the GitHub Pages archive.")


if __name__ == "__main__":
    stage(*(Path(arg) for arg in sys.argv[1:]))
