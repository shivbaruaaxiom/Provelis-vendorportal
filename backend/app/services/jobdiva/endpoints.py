"""JobDiva API endpoint paths, centralised.

Keeping every path in one place makes it easy to see what we integrate with and
to add new endpoints as sourcing workflows grow. Paths are relative to the
region base URL (JOB_DIVA_BASE).
"""

from __future__ import annotations

from urllib.parse import urlencode

# Auth
AUTHENTICATE = "/authenticate"

# Jobs / requisitions
OPEN_JOBS_LIST = "/bi/OpenJobsList"


def job_detail(job_id: str) -> str:
    """Full detail (description, skills, submittal instructions) for one job."""
    return f"/bi/JobDetail?{urlencode({'jobId': job_id})}"


def new_updated_job_records(from_date: str, to_date: str) -> str:
    """Incremental job changes within a date window (delta sync)."""
    return f"/bi/NewUpdatedJobRecords?{urlencode({'fromDate': from_date, 'toDate': to_date})}"


# Pipeline activity (submittal / interview / hire) — the "are candidates
# actually progressing?" signal.
def submittal_interview_hire_activity(from_date: str, to_date: str) -> str:
    return (
        "/bi/NewUpdatedSubmittalInterviewHireActivityRecords?"
        + urlencode({"fromDate": from_date, "toDate": to_date})
    )


# Candidate / resume (Tier 2 — only used if we later add supply-gap search)
def candidate_detail(candidate_id: str) -> str:
    return f"/bi/CandidateDetail?{urlencode({'candidateId': candidate_id})}"


def candidate_resumes_detail(candidate_id: str) -> str:
    return f"/bi/CandidateResumesDetail?{urlencode({'candidateId': candidate_id})}"


def resume_detail(resume_id: str) -> str:
    return f"/bi/ResumeDetail?{urlencode({'resumeId': resume_id})}"


TALENT_SEARCH = "/jobdiva/TalentSearch"


# --- Write operations (manual push to JobDiva) --------------------------
# Relative to JOB_DIVA_BASE (which already includes /apiv2).
CANDIDATE_CREATE = "/candidates"
CREATE_SUBMITTAL = "/jobdiva/createSubmittal"


def jobs_detail(job_id: str) -> str:
    """Batch job detail — used to read CUSTOMERID for a submittal."""
    return f"/bi/JobsDetail?{urlencode({'jobIds': job_id})}"

