"""LinkedIn job search through JobSpy (https://github.com/speedyapply/JobSpy, MIT).

Called by src/server/integrations/adapters/linkedin.ts: one JSON object on stdin, one on stdout.
Only the public pages LinkedIn shows without signing in are read; no account, cookies or proxies.

JobSpy's own description fetching has no pause between offers and keeps going after a block, so
the search runs without descriptions and this script opens the new offers itself: with a pause
before each request, and stopping at the first sign of a block.
"""

from __future__ import annotations

import json
import re
import sys
import time

from jobspy.linkedin import LinkedIn
from jobspy.model import DescriptionFormat, ScraperInput

BLOCK = re.compile(r"status code (403|429|999)|authwall|checkpoint|/login|/uas/|blocked", re.I)


def main() -> None:
    request = json.load(sys.stdin)
    interval = max(0.0, float(request["minIntervalSeconds"]))
    known = set(request["knownIds"])
    found: dict[str, object] = {}
    warnings: list[str] = []
    error: str | None = None
    skipped_known = 0
    scraper = LinkedIn()
    scraper.delay = (interval, interval * 1.4)  # between result pages

    for index, search in enumerate(request["searches"]):
        if index:
            time.sleep(interval)
        scraper.error = None
        posts = scraper.scrape(
            ScraperInput(
                site_name="linkedin",
                search_term=search["query"],
                location=search.get("location"),
                distance=search.get("distance"),
                hours_old=request["hoursOld"],
                results_wanted=request["resultsPerSearch"],
                description_format=DescriptionFormat.HTML,
                verbose=0,
            )
        )
        for post in posts:
            job_id = (post.id or "").removeprefix("li-")
            if job_id in known:
                skipped_known += 1
            elif job_id and job_id not in found:
                found[job_id] = post
        if scraper.error:
            error = scraper.error
            break

    jobs = []
    # After a failed search nothing more is requested; the offers wait for the next run.
    pending = [] if error else list(found.items())[: request["maxDetails"]]
    for job_id, post in pending:
        time.sleep(interval)
        scraper.warnings.clear()
        details = scraper._fetch_details(job_id)
        if scraper.warnings:
            message = scraper.warnings[0]
            if BLOCK.search(message):
                error = message
                break
            if "redirected to" not in message:  # a closed offer redirects to the search page
                warnings.append(message)
        if not details.get("description"):
            continue
        jobs.append({**post.model_copy(update=details).model_dump(mode="json"), "id": job_id})

    if error:
        error = error.replace(" (blocked: use a proxy)", "")
    json.dump(
        {
            "jobs": jobs,
            "found": len(found),
            "skippedKnown": skipped_known,
            "error": error,
            "blocked": bool(error and BLOCK.search(error)),
            "warnings": warnings,
        },
        sys.stdout,
    )


if __name__ == "__main__":
    main()
